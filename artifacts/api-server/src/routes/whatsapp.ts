import { Router, type IRouter } from "express";
import { WhatsappWebhookResponse } from "@workspace/api-zod";
import { env } from "../lib/env";
import { logger } from "../lib/logger";
import {
  handleInbound,
  isInboundAlreadyRecorded,
  recordOutboundEcho,
} from "../services/conversations";
import { notifyGarimpa } from "../services/garimpa";
import { normalizePhone } from "../services/phone";
import { downloadInboundMedia, parseInbound } from "../services/whatsapp";
import { sniffMimeType } from "../services/zapsterWebhook";

const router: IRouter = Router();

/**
 * Vercel keeps a function alive after the response only for work handed to
 * waitUntil, which it exposes on this request context (the same one
 * @vercel/functions reads). Outside Vercel there is no such context.
 */
function vercelWaitUntil(): ((work: Promise<unknown>) => void) | null {
  const store = (globalThis as Record<symbol, unknown>)[Symbol.for("@vercel/request-context")] as
    | { get?: () => { waitUntil?: (work: Promise<unknown>) => void } | undefined }
    | undefined;
  const waitUntil = store?.get?.()?.waitUntil;
  return typeof waitUntil === "function" ? waitUntil : null;
}

// Meta verifies the webhook with a GET before sending any message: it expects
// the hub.challenge back when hub.verify_token matches WHATSAPP_WEBHOOK_TOKEN.
router.get("/webhooks/whatsapp", (req, res): void => {
  const mode = req.query["hub.mode"];
  const token = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];
  if (
    mode === "subscribe" &&
    env.webhookToken &&
    token === env.webhookToken &&
    typeof challenge === "string"
  ) {
    res.type("text/plain").send(challenge);
    return;
  }
  res.status(403).json({ error: "Verificação do webhook recusada" });
});

router.post("/webhooks/whatsapp", async (req, res): Promise<void> => {
  if (!env.webhookToken) {
    // Without the token the endpoint is open to forged media and messages, so
    // it only stays open for local development.
    if (process.env.NODE_ENV === "production") {
      res.status(503).json({ error: "Webhook sem token configurado" });
      return;
    }
  } else if (req.query["token"] !== env.webhookToken) {
    res.status(401).json({ error: "Token de webhook inválido" });
    return;
  }
  const acknowledge = () => {
    if (!res.headersSent) res.json(WhatsappWebhookResponse.parse({ received: true }));
  };

  // A Zapster webhook shared by several instances says which one sent the
  // event; anything from an instance this app is not configured for is dropped.
  const instanceHeader = req.get("x-instance-id");
  if (
    env.whatsappProvider === "zapster" &&
    env.zapsterInstanceId &&
    instanceHeader &&
    instanceHeader !== env.zapsterInstanceId
  ) {
    acknowledge();
    return;
  }

  const inbound = parseInbound((req.body ?? {}) as Record<string, unknown>);
  if (!inbound) {
    acknowledge();
    return;
  }
  const phone = normalizePhone(inbound.phone);
  if (!phone) {
    logger.warn({ phone: inbound.phone }, "Webhook com telefone inválido");
    acknowledge();
    return;
  }

  const processMessage = async (): Promise<void> => {
    try {
      if (inbound.fromMe) {
        await recordOutboundEcho({
          phone,
          text: inbound.text,
          ...(inbound.providerMessageId ? { providerMessageId: inbound.providerMessageId } : {}),
        });
        return;
      }
      if (inbound.providerMessageId && (await isInboundAlreadyRecorded(inbound.providerMessageId))) {
        return;
      }
      const mediaContent = inbound.media ? await downloadInboundMedia(inbound.media) : null;
      // A media that arrives as a bare link carries no type; read it from the file.
      const mimeType =
        inbound.media?.url && mediaContent
          ? (sniffMimeType(mediaContent) ?? inbound.media.mimeType)
          : inbound.media?.mimeType;
      const result = await handleInbound({
        channel: "whatsapp",
        contactKey: phone,
        phone,
        text: inbound.text,
        ...(inbound.displayName ? { displayName: inbound.displayName } : {}),
        ...(inbound.providerMessageId ? { providerMessageId: inbound.providerMessageId } : {}),
        ...(inbound.media && mimeType
          ? {
              media: {
                mimeType,
                ...(inbound.media.fileName ? { fileName: inbound.media.fileName } : {}),
                ...(inbound.media.caption ? { caption: inbound.media.caption } : {}),
                content: mediaContent,
              },
            }
          : {}),
      });
      await notifyGarimpa(result.optedOut ? "sair" : "respondeu", phone);
    } catch (error) {
      logger.error({ err: error }, "Falha ao processar mensagem do WhatsApp");
    }
  };

  // The provider wants a fast 2xx and retries when it does not get one, so the
  // answer goes out first and the message is processed after it. The exception
  // is a serverless host with no waitUntil: there the function is frozen as
  // soon as the response leaves, so the message has to be processed first.
  // Errors still answer 200; a repeated delivery is dropped by its message id.
  const waitUntil = vercelWaitUntil();
  if (waitUntil) {
    acknowledge();
    waitUntil(processMessage());
  } else if (process.env.VERCEL) {
    await processMessage();
    acknowledge();
  } else {
    acknowledge();
    await processMessage();
  }
});

export default router;
