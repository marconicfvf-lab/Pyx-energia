import { Router, type IRouter } from "express";
import { and, asc, desc, eq, type SQL } from "drizzle-orm";
import { conversationsTable, messagesTable } from "@workspace/db";
import {
  GetConversationParams,
  GetConversationResponse,
  ListConversationsQueryParams,
  ListConversationsResponse,
  SendConversationMessageBody,
  SendConversationMessageParams,
  SendConversationMessageResponse,
  UpdateConversationBody,
  UpdateConversationParams,
  UpdateConversationResponse,
} from "@workspace/api-zod";
import { acessoDe, responderErro } from "../middlewares/contexto";
import { empresaTemCanal } from "../services/empresaDoCanal";
import { recordMessage } from "../services/conversations";
import { sendWhatsApp } from "../services/whatsapp";

/** Leitura: administrador e vendedor (o banco limita o vendedor às conversas da carteira dele). */
export const conversasDaCarteira: IRouter = Router();
/** Alterar a conversa e responder pelo WhatsApp: só o administrador. */
export const conversasDoAdministrador: IRouter = Router();

conversasDaCarteira.get("/conversations", async (req, res): Promise<void> => {
  const query = ListConversationsQueryParams.safeParse(req.query);
  if (!query.success) {
    responderErro(res, 400, "corpo_invalido");
    return;
  }
  const filters: SQL[] = [];
  if (query.data.channel) filters.push(eq(conversationsTable.channel, query.data.channel));
  if (query.data.status) filters.push(eq(conversationsTable.status, query.data.status));
  const conversations = await acessoDe(req).run((tx) =>
    tx
      .select()
      .from(conversationsTable)
      .where(filters.length ? and(...filters) : undefined)
      .orderBy(desc(conversationsTable.updatedAt)),
  );
  res.json(ListConversationsResponse.parse(conversations));
});

conversasDaCarteira.get("/conversations/:id", async (req, res): Promise<void> => {
  const params = GetConversationParams.safeParse(req.params);
  if (!params.success) {
    responderErro(res, 400, "corpo_invalido");
    return;
  }
  const detalhe = await acessoDe(req).run(async (tx) => {
    const [conversation] = await tx
      .select()
      .from(conversationsTable)
      .where(eq(conversationsTable.id, params.data.id));
    if (!conversation) return null;
    const messages = await tx
      .select()
      .from(messagesTable)
      .where(eq(messagesTable.conversationId, conversation.id))
      .orderBy(asc(messagesTable.createdAt));
    return { ...conversation, messages };
  });
  if (!detalhe) {
    responderErro(res, 404, "nao_encontrado");
    return;
  }
  res.json(GetConversationResponse.parse(detalhe));
});

conversasDoAdministrador.patch("/conversations/:id", async (req, res): Promise<void> => {
  const params = UpdateConversationParams.safeParse(req.params);
  const parsed = UpdateConversationBody.safeParse(req.body);
  if (!params.success || !parsed.success) {
    responderErro(res, 400, "corpo_invalido");
    return;
  }
  const [conversation] = await acessoDe(req).run((tx) =>
    tx
      .update(conversationsTable)
      .set(parsed.data)
      .where(eq(conversationsTable.id, params.data.id))
      .returning(),
  );
  if (!conversation) {
    responderErro(res, 404, "nao_encontrado");
    return;
  }
  res.json(UpdateConversationResponse.parse(conversation));
});

conversasDoAdministrador.post("/conversations/:id/messages", async (req, res): Promise<void> => {
  const params = SendConversationMessageParams.safeParse(req.params);
  const parsed = SendConversationMessageBody.safeParse(req.body);
  if (!params.success || !parsed.success) {
    responderErro(res, 400, "corpo_invalido");
    return;
  }
  const acesso = acessoDe(req);
  const [conversation] = await acesso.run((tx) =>
    tx
      .select()
      .from(conversationsTable)
      .where(eq(conversationsTable.id, params.data.id)),
  );
  if (!conversation) {
    responderErro(res, 404, "nao_encontrado");
    return;
  }
  if (!(await empresaTemCanal(acesso, conversation.channel))) {
    responderErro(res, 409, "canal_nao_configurado");
    return;
  }
  // O envio pelo WhatsApp fica entre duas transações: nenhuma conexão fica presa à rede.
  let providerMessageId: string | undefined;
  if (conversation.channel === "whatsapp") {
    const sent = await sendWhatsApp(conversation.contactKey, parsed.data.body);
    if (!sent.ok) {
      res.status(502).json({ error: sent.error ?? "Falha ao enviar mensagem" });
      return;
    }
    providerMessageId = sent.providerMessageId;
  }
  const message = await recordMessage(acesso, conversation.id, "saida", parsed.data.body, {
    ...(providerMessageId ? { providerMessageId } : {}),
  });
  res.status(201).json(SendConversationMessageResponse.parse(message));
});

