// Pure parsing of the Zapster webhook, with no imports so it runs under the
// plain Node test runner.

export interface ZapsterInbound {
  phone: string;
  text: string;
  displayName?: string;
  providerMessageId?: string;
  media?: { mimeType: string; caption?: string; url: string };
  fromMe: false;
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
}

function readString(source: Record<string, unknown>, key: string): string | undefined {
  const value = source[key];
  return typeof value === "string" ? value : undefined;
}

/**
 * The Zapster webhook does not say what kind of file a media link holds, so
 * the type is read from the first bytes of the file itself.
 */
export function sniffMimeType(content: Buffer): string | null {
  if (content.length >= 3 && content[0] === 0xff && content[1] === 0xd8 && content[2] === 0xff) {
    return "image/jpeg";
  }
  if (content.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return "image/png";
  }
  if (content.subarray(0, 5).toString("latin1") === "%PDF-") return "application/pdf";
  if (
    content.subarray(0, 4).toString("latin1") === "RIFF" &&
    content.subarray(8, 12).toString("latin1") === "WEBP"
  ) {
    return "image/webp";
  }
  return null;
}

/**
 * On an official (Meta) number the customer can hide the phone. sender.id is
 * then a BSUID such as "BR.1349..." instead of a phone, and its digits must
 * never be taken for one, or the reply could reach a stranger.
 * Contract: https://developer.zapsterapi.com/pt-BR/v1/guides/send-to-bsuid
 */
export function hasHiddenPhone(payload: Record<string, unknown>): boolean {
  const id = readString(asRecord(asRecord(payload["data"])["sender"]), "id");
  return id !== undefined && /^[A-Z]{2}\./i.test(id);
}

/**
 * Zapster event envelope: { id, type, created_at, data }. Only message.received
 * is handled; data.id is the WhatsApp message id (the event id changes on every
 * redelivery, so it is useless for deduplication).
 * Contract: https://developer.zapsterapi.com/pt-BR/v1/webhooks/available-events
 */
export function parseZapsterInbound(payload: Record<string, unknown>): ZapsterInbound | null {
  const data = asRecord(payload["data"]);
  const sender = asRecord(data["sender"]);
  const recipient = asRecord(data["recipient"]);
  if (readString(recipient, "type") === "group") return null;
  const phone = readString(sender, "id");
  if (!phone || hasHiddenPhone(payload)) return null;
  const content = asRecord(data["content"]);
  const text = readString(content, "text");
  const mediaUrl = readString(asRecord(content["media"]), "url");
  const displayName = readString(sender, "name");
  const providerMessageId = readString(data, "id");
  if (mediaUrl) {
    return {
      phone,
      text: text || "[arquivo]",
      ...(displayName ? { displayName } : {}),
      ...(providerMessageId ? { providerMessageId } : {}),
      media: {
        mimeType: "application/octet-stream",
        ...(text ? { caption: text } : {}),
        url: mediaUrl,
      },
      fromMe: false,
    };
  }
  if (!text) return null;
  return {
    phone,
    text,
    ...(displayName ? { displayName } : {}),
    ...(providerMessageId ? { providerMessageId } : {}),
    fromMe: false,
  };
}
