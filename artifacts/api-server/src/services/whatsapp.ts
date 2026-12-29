import { env } from "../lib/env";
import { logger } from "../lib/logger";
import { hasHiddenPhone, parseZapsterInbound } from "./zapsterWebhook";
import { sendAlertWith, type AlertFacts, type AlertOutcome } from "./alertTemplate";

export interface SendResult {
  ok: boolean;
  providerMessageId?: string;
  error?: string;
}

export interface InboundMedia {
  mimeType: string;
  fileName?: string;
  caption?: string;
  /** Base64 content when the provider embeds it in the webhook payload. */
  base64?: string;
  /** Meta Cloud media id, downloaded through the Graph API. */
  cloudMediaId?: string;
  /** Evolution message key, used to ask the instance for the base64 content. */
  evolutionMessageKey?: Record<string, unknown>;
  /** Zapster hands the file over as a download link (data.content.media.url). */
  url?: string;
}

export interface InboundMessage {
  phone: string;
  text: string;
  displayName?: string;
  providerMessageId?: string;
  media?: InboundMedia;
  /**
   * True when the message was sent by the PYX number itself (typed on the
   * phone or in WhatsApp Web), so it is mirrored as outbound, not answered.
   */
  fromMe: boolean;
}

async function sendViaEvolution(phone: string, text: string): Promise<SendResult> {
  if (!env.evolutionBaseUrl || !env.evolutionApiKey || !env.evolutionInstance) {
    return { ok: false, error: "Evolution API não configurada" };
  }
  const url = `${env.evolutionBaseUrl.replace(/\/$/, "")}/message/sendText/${env.evolutionInstance}`;
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", apikey: env.evolutionApiKey },
    body: JSON.stringify({ number: phone, text }),
  });
  if (!response.ok) {
    return { ok: false, error: `Evolution API ${response.status}: ${await response.text()}` };
  }
  const payload = (await response.json()) as { key?: { id?: string } };
  return { ok: true, providerMessageId: payload.key?.id };
}

async function sendViaCloud(phone: string, text: string): Promise<SendResult> {
  if (!env.cloudPhoneNumberId || !env.cloudAccessToken) {
    return { ok: false, error: "WhatsApp Cloud API não configurada" };
  }
  const url = `https://graph.facebook.com/v21.0/${env.cloudPhoneNumberId}/messages`;
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${env.cloudAccessToken}`,
    },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      to: phone,
      type: "text",
      text: { body: text },
    }),
  });
  if (!response.ok) {
    return { ok: false, error: `Cloud API ${response.status}: ${await response.text()}` };
  }
  const payload = (await response.json()) as { messages?: Array<{ id?: string }> };
  return { ok: true, providerMessageId: payload.messages?.[0]?.id };
}

const ZAPSTER_API_URL = "https://api.zapsterapi.com/v1";

/**
 * Zapster: POST /wa/messages with a Bearer token; the instance goes in the
 * body. Contract: https://developer.zapsterapi.com/pt-BR/v1/api-reference/messages/sending
 */
async function postZapsterMessage(body: Record<string, unknown>): Promise<SendResult> {
  if (!env.zapsterToken || !env.zapsterInstanceId) {
    return { ok: false, error: "Zapster API não configurada" };
  }
  const response = await fetch(`${ZAPSTER_API_URL}/wa/messages`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${env.zapsterToken}`,
    },
    body: JSON.stringify({ ...body, instance_id: env.zapsterInstanceId }),
  });
  if (!response.ok) {
    return { ok: false, error: `Zapster API ${response.status}: ${await response.text()}` };
  }
  const payload = (await response.json()) as { message_id?: string };
  return { ok: true, providerMessageId: payload.message_id };
}

/**
 * The provider is swappable because Evolution (unofficial) is cheap for warm
 * conversations while the Meta Cloud API is the safe path for cold outreach.
 */
export async function sendWhatsApp(phone: string, text: string): Promise<SendResult> {
  try {
    switch (env.whatsappProvider) {
      case "evolution":
        return await sendViaEvolution(phone, text);
      case "cloud":
        return await sendViaCloud(phone, text);
      case "zapster":
        return await postZapsterMessage({ recipient: phone, text });
      default:
        logger.info({ phone, text }, "WhatsApp em modo log: mensagem não enviada");
        return { ok: true, providerMessageId: `log-${Date.now()}` };
    }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * Approved Meta template, for when the 24-hour window is closed. Zapster passes
 * `components` to the Cloud API unchanged (guides/send-waba-messages).
 */
export async function sendWhatsAppTemplate(
  phone: string,
  template: Record<string, unknown>,
): Promise<SendResult> {
  try {
    switch (env.whatsappProvider) {
      case "zapster":
        return await postZapsterMessage({ recipient: phone, template });
      case "log":
        logger.info({ phone, template }, "WhatsApp em modo log: modelo não enviado");
        return { ok: true, providerMessageId: `log-${Date.now()}` };
      default:
        return { ok: false, error: `Modelo não suportado no provedor ${env.whatsappProvider}` };
    }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * Internal alert to the PYX alert number: free text first (works inside the
 * 24-hour window, as before); the approved template only when the window is
 * closed and PYX_ALERT_TEMPLATE is set.
 */
export async function sendAlert(facts: AlertFacts): Promise<AlertOutcome> {
  const outcome = await sendAlertWith(
    {
      sendText: (text) => sendWhatsApp(env.alertWhatsapp, text),
      sendTemplate: (template) => sendWhatsAppTemplate(env.alertWhatsapp, template),
    },
    facts,
    env.alertTemplate ? { name: env.alertTemplate, language: env.alertTemplateLanguage } : null,
  );
  if (outcome.via === "template") logger.info({ kind: facts.kind }, "Aviso enviado pelo modelo (janela fechada)");
  return outcome;
}

/**
 * Resolves the actual bytes of an inbound media. Evolution only embeds base64
 * in the webhook when the instance is configured to, so the fallback is the
 * instance API; the Cloud API always requires the two-step Graph download.
 */
export async function downloadInboundMedia(media: InboundMedia): Promise<Buffer | null> {
  try {
    if (media.base64) {
      return Buffer.from(media.base64, "base64");
    }
    if (media.url) {
      if (!media.url.startsWith("https://")) return null;
      const fileResponse = await fetch(media.url);
      if (!fileResponse.ok) return null;
      return Buffer.from(await fileResponse.arrayBuffer());
    }
    if (media.cloudMediaId) {
      if (!env.cloudAccessToken) return null;
      const metaResponse = await fetch(
        `https://graph.facebook.com/v21.0/${media.cloudMediaId}`,
        { headers: { authorization: `Bearer ${env.cloudAccessToken}` } },
      );
      if (!metaResponse.ok) return null;
      const meta = (await metaResponse.json()) as { url?: string };
      if (!meta.url) return null;
      const fileResponse = await fetch(meta.url, {
        headers: { authorization: `Bearer ${env.cloudAccessToken}` },
      });
      if (!fileResponse.ok) return null;
      return Buffer.from(await fileResponse.arrayBuffer());
    }
    if (media.evolutionMessageKey) {
      if (!env.evolutionBaseUrl || !env.evolutionApiKey || !env.evolutionInstance) return null;
      const url = `${env.evolutionBaseUrl.replace(/\/$/, "")}/chat/getBase64FromMediaMessage/${env.evolutionInstance}`;
      const response = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json", apikey: env.evolutionApiKey },
        body: JSON.stringify({ message: { key: media.evolutionMessageKey }, convertToMp4: false }),
      });
      if (!response.ok) return null;
      const payload = (await response.json()) as { base64?: string };
      if (!payload.base64) return null;
      return Buffer.from(payload.base64, "base64");
    }
    return null;
  } catch (error) {
    logger.error({ err: error }, "Falha ao baixar mídia do WhatsApp");
    return null;
  }
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
}

function readString(source: Record<string, unknown>, key: string): string | undefined {
  const value = source[key];
  return typeof value === "string" ? value : undefined;
}

/** Normalizes the Evolution, Meta Cloud and Zapster webhook payloads into one shape. */
export function parseInbound(payload: Record<string, unknown>): InboundMessage | null {
  // Evolution also sends a "data" object, but keyed by data.key and with no
  // top-level "type"; Meta sends "object"/"entry".
  const zapsterEvent = readString(payload, "type");
  if (zapsterEvent && !asRecord(payload["data"])["key"]) {
    if (zapsterEvent === "message.received" && hasHiddenPhone(payload)) {
      logger.warn("Mensagem da Zapster sem telefone (cliente ocultou o número): não respondida");
    }
    return parseZapsterInbound(payload);
  }
  const evolutionData = asRecord(payload["data"]);
  const evolutionKey = asRecord(evolutionData["key"]);
  const remoteJid = readString(evolutionKey, "remoteJid");
  if (remoteJid) {
    if (remoteJid.includes("@g.us")) return null;
    const message = asRecord(evolutionData["message"]);
    const extended = asRecord(message["extendedTextMessage"]);
    const text = readString(message, "conversation") ?? readString(extended, "text");
    const fromMe = evolutionKey["fromMe"] === true;
    // Photos and PDFs arrive as imageMessage/documentMessage. The base64 only
    // comes along when the instance is configured to embed it; otherwise the
    // message key is enough to ask the instance for the content later.
    const mediaMessage = asRecord(message["imageMessage"]).mimetype
      ? asRecord(message["imageMessage"])
      : asRecord(message["documentMessage"]).mimetype
        ? asRecord(message["documentMessage"])
        : undefined;
    if (mediaMessage) {
      return {
        phone: remoteJid.split("@")[0],
        text: readString(mediaMessage, "caption") ?? "[arquivo]",
        ...(fromMe ? {} : { displayName: readString(evolutionData, "pushName") }),
        providerMessageId: readString(evolutionKey, "id"),
        media: {
          mimeType: readString(mediaMessage, "mimetype") ?? "application/octet-stream",
          ...(readString(mediaMessage, "fileName") ? { fileName: readString(mediaMessage, "fileName") } : {}),
          ...(readString(mediaMessage, "caption") ? { caption: readString(mediaMessage, "caption") } : {}),
          ...(readString(evolutionData, "base64") ?? readString(message, "base64")
            ? { base64: (readString(evolutionData, "base64") ?? readString(message, "base64")) as string }
            : { evolutionMessageKey: evolutionKey }),
        },
        fromMe,
      };
    }
    if (!text) return null;
    return {
      phone: remoteJid.split("@")[0],
      text,
      // On outbound messages pushName is the PYX account, not the contact.
      ...(fromMe ? {} : { displayName: readString(evolutionData, "pushName") }),
      providerMessageId: readString(evolutionKey, "id"),
      fromMe,
    };
  }

  const entry = Array.isArray(payload["entry"]) ? payload["entry"] : [];
  for (const rawEntry of entry) {
    const changes = Array.isArray(asRecord(rawEntry)["changes"]) ? asRecord(rawEntry)["changes"] : [];
    for (const rawChange of changes as unknown[]) {
      const value = asRecord(asRecord(rawChange)["value"]);
      const messages = Array.isArray(value["messages"]) ? value["messages"] : [];
      const contacts = Array.isArray(value["contacts"]) ? value["contacts"] : [];
      const message = asRecord(messages[0]);
      const body = readString(asRecord(message["text"]), "body");
      const from = readString(message, "from");
      if (body && from) {
        const profile = asRecord(asRecord(contacts[0])["profile"]);
        return {
          phone: from,
          text: body,
          displayName: readString(profile, "name"),
          providerMessageId: readString(message, "id"),
          fromMe: false,
        };
      }
      // Media messages carry the content as a Graph API media id instead of text.
      const mediaKind = readString(message, "type");
      const mediaPayload =
        mediaKind === "image" || mediaKind === "document" ? asRecord(message[mediaKind]) : undefined;
      if (mediaPayload && from) {
        const profile = asRecord(asRecord(contacts[0])["profile"]);
        const mediaId = readString(mediaPayload, "id");
        return {
          phone: from,
          text: readString(mediaPayload, "caption") ?? "[arquivo]",
          displayName: readString(profile, "name"),
          providerMessageId: readString(message, "id"),
          media: {
            mimeType: readString(mediaPayload, "mime_type") ?? "application/octet-stream",
            ...(readString(mediaPayload, "filename") ? { fileName: readString(mediaPayload, "filename") } : {}),
            ...(readString(mediaPayload, "caption") ? { caption: readString(mediaPayload, "caption") } : {}),
            ...(mediaId ? { cloudMediaId: mediaId } : {}),
          },
          fromMe: false,
        };
      }
      // Coexistence mode: what is typed in the WhatsApp Business app arrives
      // as an echo addressed to the contact.
      const echoes = Array.isArray(value["message_echoes"]) ? value["message_echoes"] : [];
      const echo = asRecord(echoes[0]);
      const echoBody = readString(asRecord(echo["text"]), "body");
      const to = readString(echo, "to");
      if (echoBody && to) {
        return {
          phone: to,
          text: echoBody,
          providerMessageId: readString(echo, "id"),
          fromMe: true,
        };
      }
    }
  }
  return null;
}

export interface OutboundDocument {
  content: Buffer;
  mimeType: string;
  fileName: string;
  caption?: string;
}

async function sendDocumentViaEvolution(phone: string, doc: OutboundDocument): Promise<SendResult> {
  if (!env.evolutionBaseUrl || !env.evolutionApiKey || !env.evolutionInstance) {
    return { ok: false, error: "Evolution API não configurada" };
  }
  const url = env.evolutionBaseUrl.replace(/\/$/, "") + "/message/sendMedia/" + env.evolutionInstance;
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", apikey: env.evolutionApiKey },
    body: JSON.stringify({
      number: phone,
      mediatype: "document",
      mimetype: doc.mimeType,
      fileName: doc.fileName,
      caption: doc.caption ?? "",
      media: doc.content.toString("base64"),
    }),
  });
  if (!response.ok) {
    return { ok: false, error: "Evolution API " + response.status + ": " + (await response.text()) };
  }
  const payload = (await response.json()) as { key?: { id?: string } };
  return { ok: true, providerMessageId: payload.key?.id };
}

async function sendDocumentViaCloud(phone: string, doc: OutboundDocument): Promise<SendResult> {
  if (!env.cloudPhoneNumberId || !env.cloudAccessToken) {
    return { ok: false, error: "WhatsApp Cloud API não configurada" };
  }
  // Documents go in two steps: upload the bytes to the media store, then send
  // the message referencing the uploaded media id.
  const uploadUrl = "https://graph.facebook.com/v21.0/" + env.cloudPhoneNumberId + "/media";
  const form = new FormData();
  form.append("messaging_product", "whatsapp");
  form.append("type", doc.mimeType);
  form.append("file", new Blob([new Uint8Array(doc.content)], { type: doc.mimeType }), doc.fileName);
  const uploadResponse = await fetch(uploadUrl, {
    method: "POST",
    headers: { authorization: "Bearer " + env.cloudAccessToken },
    body: form,
  });
  if (!uploadResponse.ok) {
    return { ok: false, error: "Cloud upload " + uploadResponse.status + ": " + (await uploadResponse.text()) };
  }
  const uploaded = (await uploadResponse.json()) as { id?: string };
  if (!uploaded.id) return { ok: false, error: "Cloud upload sem id de mídia" };

  const url = "https://graph.facebook.com/v21.0/" + env.cloudPhoneNumberId + "/messages";
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: "Bearer " + env.cloudAccessToken,
    },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      to: phone,
      type: "document",
      document: {
        id: uploaded.id,
        filename: doc.fileName,
        ...(doc.caption ? { caption: doc.caption } : {}),
      },
    }),
  });
  if (!response.ok) {
    return { ok: false, error: "Cloud API " + response.status + ": " + (await response.text()) };
  }
  const payload = (await response.json()) as { messages?: Array<{ id?: string }> };
  return { ok: true, providerMessageId: payload.messages?.[0]?.id };
}

/** Sends a PDF/image document to a WhatsApp contact through the configured
 * provider; in log mode it records the intent without sending anything. */
export async function sendWhatsAppDocument(phone: string, doc: OutboundDocument): Promise<SendResult> {
  try {
    switch (env.whatsappProvider) {
      case "evolution":
        return await sendDocumentViaEvolution(phone, doc);
      case "cloud":
        return await sendDocumentViaCloud(phone, doc);
      case "zapster":
        return await postZapsterMessage({
          recipient: phone,
          media: {
            base64: doc.content.toString("base64"),
            fileName: doc.fileName,
            ...(doc.caption ? { caption: doc.caption } : {}),
          },
        });
      default:
        logger.info(
          { phone, fileName: doc.fileName, bytes: doc.content.length },
          "WhatsApp em modo log: documento não enviado",
        );
        return { ok: true, providerMessageId: "log-" + Date.now() };
    }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}
