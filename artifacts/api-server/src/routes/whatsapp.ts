import { Router, type IRouter } from "express";
import { WhatsappWebhookResponse } from "@workspace/api-zod";
import { env } from "../lib/env";
import { acessoSistema, type Acesso } from "@workspace/db";
import { logger, resumoDoErro } from "../lib/logger";
import { empresaDoCanal } from "../services/empresaDoCanal";
import { handleInbound, recordOutboundEcho } from "../services/conversations";
import { normalizePhone } from "../services/phone";
import { downloadInboundMedia, parseInbound } from "../services/whatsapp";

const router: IRouter = Router();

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
  // On Vercel the function is frozen as soon as the response goes out, so the
  // message is processed first. With a valid token every failure (database
  // down, channel company undefined, processing error) still answers 200 and
  // is only logged: on 5xx the provider retries for days and, without
  // deduplication by provider id, the bot would answer old messages again.
  const acknowledge = () => {
    if (!res.headersSent) res.json(WhatsappWebhookResponse.parse({ received: true }));
  };

  const inbound = parseInbound((req.body ?? {}) as Record<string, unknown>);
  if (!inbound) {
    acknowledge();
    return;
  }
  const phone = normalizePhone(inbound.phone);
  if (!phone) {
    logger.warn("Webhook com telefone inválido");
    acknowledge();
    return;
  }
  let acesso: Acesso;
  try {
    acesso = acessoSistema(await empresaDoCanal("whatsapp"));
  } catch (error) {
    logger.error(resumoDoErro(error), "Webhook sem empresa do canal: mensagem não processada");
    acknowledge();
    return;
  }
  try {
    if (inbound.fromMe) {
      await recordOutboundEcho(acesso, {
        phone,
        text: inbound.text,
        ...(inbound.providerMessageId ? { providerMessageId: inbound.providerMessageId } : {}),
      });
      acknowledge();
      return;
    }
    const mediaContent = inbound.media ? await downloadInboundMedia(inbound.media) : null;
    await handleInbound(acesso, {
      channel: "whatsapp",
      contactKey: phone,
      phone,
      text: inbound.text,
      ...(inbound.displayName ? { displayName: inbound.displayName } : {}),
      ...(inbound.providerMessageId ? { providerMessageId: inbound.providerMessageId } : {}),
      ...(inbound.media
        ? {
            media: {
              mimeType: inbound.media.mimeType,
              ...(inbound.media.fileName ? { fileName: inbound.media.fileName } : {}),
              ...(inbound.media.caption ? { caption: inbound.media.caption } : {}),
              content: mediaContent,
            },
          }
        : {}),
    });
  } catch (error) {
    logger.error(resumoDoErro(error), "Falha ao processar mensagem do WhatsApp");
  }
  acknowledge();
});

export default router;
