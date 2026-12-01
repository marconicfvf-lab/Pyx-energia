import { and, desc, eq, gte } from "drizzle-orm";
import {
  activitiesTable,
  contactsTable,
  conversationsTable,
  followUpTasksTable,
  leadDocumentsTable,
  leadsTable,
  messagesTable,
  optOutsTable,
  type Acesso,
  type Conversation,
  type Lead,
  type Message,
  type Tx,
} from "@workspace/db";
import { extractCity, extractName, runAgent, type AgentTurn } from "./agent";
import { empresaEstaAtiva } from "./empresaDoCanal";
import { flagHighValueLead } from "./highValue";
import { extractPhone, stripPhones } from "./phone";
import { estimateSavings } from "./pricing";
import { sendWhatsApp, sendWhatsAppDocument } from "./whatsapp";
import { buildSimulationPdf, simulationReference } from "./simulationPdf";
import { buildContractPdf, buildTermoPdf } from "./contractPdf";
import { matchPartnerChoice, partnerOfferSummary, partnersForState } from "./partners";
import { env } from "../lib/env";
import { logger } from "../lib/logger";

// Stop-words need a word boundary ("parece" is not "pare"). "Não quero" only
// counts when it is the whole message or the objection is about RECEIVING or
// BEING contacted — "não quero continuar recebendo" and "não quero que me
// chamem" are opt-outs, while "não quero enviar meu RG por mensagem" is the
// customer talking about what they send, not about stopping contact.
const OPT_OUT_PATTERN =
  /^\s*(?:(?:sair|parar|pare|stop|descadastrar)\b|n[ãa]o quero(?:(?:\s+mais)?\s*[!.]*$|\b[\s\S]{0,80}(?:receb(?:er|endo|a)|me (?:cham|mand|lig|envi|incomod|contat|procur|importun|perturb)\w*|(?:mais|nenhuma|nem)\s+mensag|mensag\w*\s+de\s+(?:voc|vcs)|contato|propaganda)))/i;

// Regex only settles the clear-cut cases. Messages starting with a negation
// that the pattern does not settle are classified by Gemini, because opt-out
// intent is a language problem, not a pattern problem; when Gemini is
// unavailable the safe default is to keep the conversation open.
const OPT_OUT_MAYBE = /^\s*(n[ãa]o\b|me (tira|exclu|remov|apag)|chega\b)/i;

async function isOptOutMessage(text: string): Promise<boolean> {
  if (OPT_OUT_PATTERN.test(text)) return true;
  if (!OPT_OUT_MAYBE.test(text) || !env.geminiApiKey) return false;
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${env.geminiModel}:generateContent`;
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": env.geminiApiKey },
      body: JSON.stringify({
        contents: [
          {
            role: "user",
            parts: [
              {
                text:
                  "Um cliente de energia solar mandou a mensagem abaixo no WhatsApp da empresa. " +
                  "Responda apenas SIM se ele está pedindo para a empresa parar de mandar mensagens " +
                  "ou de entrar em contato com ele (descadastro), e NÃO para qualquer outro caso: " +
                  "recusa de enviar documentos, de pagar taxa, comentário sobre algo que recebeu, etc. " +
                  "Mensagem: " + JSON.stringify(text),
              },
            ],
          },
        ],
        generationConfig: { temperature: 0, maxOutputTokens: 8 },
      }),
      signal: AbortSignal.timeout(6000),
    });
    if (!response.ok) return false;
    const payload = (await response.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const answer = payload.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
    return /^\s*sim\b/i.test(answer);
  } catch (error) {
    logger.warn({ err: error }, "Classificação de descadastro indisponível");
    return false;
  }
}

const HISTORY_LIMIT = 20;
const FOLLOW_UP_HOURS = 24;
const ECHO_SETTLE_MS = 3000;
const ECHO_WINDOW_MS = 2 * 60 * 1000;

/** Site visitors are tracked before they share a number, so the lead still lands in the CRM. */
const pendingPhone = (conversationId: number) => `site:${conversationId}`;
const isPendingPhone = (phone: string) => phone.startsWith("site:");

export interface InboundResult {
  conversation: Conversation;
  reply: string | null;
  handoff: boolean;
  leadId: number | null;
}

async function obterOuCriarConversa(
  tx: Tx,
  channel: "whatsapp" | "site",
  contactKey: string,
  displayName?: string,
): Promise<Conversation> {
  const [existing] = await tx
    .select()
    .from(conversationsTable)
    .where(
      and(eq(conversationsTable.channel, channel), eq(conversationsTable.contactKey, contactKey)),
    )
    .limit(1);
  if (existing) {
    if (displayName && !existing.displayName) {
      const [updated] = await tx
        .update(conversationsTable)
        .set({ displayName })
        .where(eq(conversationsTable.id, existing.id))
        .returning();
      return updated ?? existing;
    }
    return existing;
  }
  const [created] = await tx
    .insert(conversationsTable)
    .values({ channel, contactKey, ...(displayName ? { displayName } : {}) })
    .returning();
  if (!created) throw new Error("Não foi possível criar a conversa");
  return created;
}

export function getOrCreateConversation(
  acesso: Acesso,
  channel: "whatsapp" | "site",
  contactKey: string,
  displayName?: string,
): Promise<Conversation> {
  return acesso.run((tx) => obterOuCriarConversa(tx, channel, contactKey, displayName));
}

type OpcoesDeMensagem = { fromAgent?: boolean; providerMessageId?: string };

async function gravarMensagem(
  tx: Tx,
  conversationId: number,
  direction: "entrada" | "saida",
  body: string,
  options: OpcoesDeMensagem = {},
): Promise<Message> {
  const [message] = await tx
    .insert(messagesTable)
    .values({
      conversationId,
      direction,
      body,
      fromAgent: options.fromAgent ?? false,
      ...(options.providerMessageId ? { providerMessageId: options.providerMessageId } : {}),
    })
    .returning();
  await tx
    .update(conversationsTable)
    .set(
      direction === "entrada"
        ? { lastInboundAt: new Date() }
        : { lastOutboundAt: new Date() },
    )
    .where(eq(conversationsTable.id, conversationId));
  if (!message) throw new Error("Não foi possível registrar a mensagem");
  return message;
}

export function recordMessage(
  acesso: Acesso,
  conversationId: number,
  direction: "entrada" | "saida",
  body: string,
  options: OpcoesDeMensagem = {},
): Promise<Message> {
  return acesso.run((tx) => gravarMensagem(tx, conversationId, direction, body, options));
}

export async function isOptedOut(acesso: Acesso, phone: string): Promise<boolean> {
  const [row] = await acesso.run((tx) =>
    tx
      .select({ id: optOutsTable.id })
      .from(optOutsTable)
      .where(eq(optOutsTable.phone, phone))
      .limit(1),
  );
  return Boolean(row);
}

async function registerOptOut(tx: Tx, phone: string): Promise<void> {
  await tx.insert(optOutsTable).values({ phone, reason: "Solicitado pelo contato" }).onConflictDoNothing();
  await tx
    .update(contactsTable)
    .set({ status: "optout" })
    .where(eq(contactsTable.phone, phone));
}

async function ensureLead(
  tx: Tx,
  conversation: Conversation,
  fallbackName: string,
  phone: string,
  source: string,
): Promise<Lead | null> {
  if (conversation.leadId) {
    const [lead] = await tx.select().from(leadsTable).where(eq(leadsTable.id, conversation.leadId));
    if (lead) return lead;
  }
  if (!phone) return null;
  const [existing] = await tx.select().from(leadsTable).where(eq(leadsTable.phone, phone)).limit(1);
  const lead =
    existing ??
    (
      await tx
        .insert(leadsTable)
        .values({ name: fallbackName, phone, source })
        .onConflictDoNothing()
        .returning()
    )[0];
  if (!lead) return null;
  await tx
    .update(conversationsTable)
    .set({ leadId: lead.id })
    .where(eq(conversationsTable.id, conversation.id));
  return lead;
}

async function loadHistory(tx: Tx, conversationId: number): Promise<AgentTurn[]> {
  const rows = await tx
    .select()
    .from(messagesTable)
    .where(eq(messagesTable.conversationId, conversationId))
    .orderBy(desc(messagesTable.createdAt))
    .limit(HISTORY_LIMIT);
  return rows
    .reverse()
    .map((row) => ({ role: row.direction === "entrada" ? "lead" : "agente", text: row.body }));
}

async function scheduleFollowUp(tx: Tx, leadId: number, title: string, hours: number): Promise<void> {
  const [pending] = await tx
    .select({ id: followUpTasksTable.id })
    .from(followUpTasksTable)
    .where(and(eq(followUpTasksTable.leadId, leadId), eq(followUpTasksTable.completed, false)))
    .limit(1);
  if (pending) return;
  const dueAt = new Date(Date.now() + hours * 60 * 60 * 1000);
  await tx.insert(followUpTasksTable).values({ leadId, title, dueAt });
  await tx.update(leadsTable).set({ nextFollowUpAt: dueAt }).where(eq(leadsTable.id, leadId));
}

async function advanceStage(tx: Tx, lead: Lead, stage: Lead["stage"]): Promise<void> {
  const order = [
    "novo",
    "qualificacao",
    "fatura",
    "proposta",
    "documentos",
    "assinatura",
    "ativacao",
  ];
  const current = order.indexOf(lead.stage);
  const next = order.indexOf(stage);
  if (current < 0 || next <= current) return;
  await tx.update(leadsTable).set({ stage }).where(eq(leadsTable.id, lead.id));
  await tx.insert(activitiesTable).values({
    leadId: lead.id,
    type: "mudanca_etapa",
    content: `Etapa alterada de ${lead.stage} para ${stage} pelo robô.`,
  });
}

export interface InboundMediaInput {
  mimeType: string;
  fileName?: string;
  caption?: string;
  /** Null when the provider download failed; the lead is asked to resend. */
  content: Buffer | null;
}

function guessDocumentKind(media: InboundMediaInput): "fatura" | "documento" | "outro" {
  const hint = `${media.fileName ?? ""} ${media.caption ?? ""}`.toLowerCase();
  if (/(\brg\b|\bcnh\b|documento|cpf|cnpj|contrato social)/i.test(hint)) return "documento";
  if (/(fatura|conta)/i.test(hint)) return "fatura";
  // In this funnel an uncaptioned photo or PDF is almost always the bill.
  if (/^(image\/|application\/pdf)/.test(media.mimeType)) return "fatura";
  return "outro";
}

export async function handleInbound(acesso: Acesso, input: {
  channel: "whatsapp" | "site";
  contactKey: string;
  text: string;
  displayName?: string;
  phone?: string;
  providerMessageId?: string;
  media?: InboundMediaInput;
}): Promise<InboundResult> {
  const phone =
    input.phone ??
    (input.channel === "whatsapp" ? input.contactKey : (extractPhone(input.text) ?? ""));

  const conversation = await acesso.run(async (tx) => {
    const atual = await obterOuCriarConversa(tx, input.channel, input.contactKey, input.displayName);
    await gravarMensagem(tx, atual.id, "entrada", input.text, {
      ...(input.providerMessageId ? { providerMessageId: input.providerMessageId } : {}),
    });
    if (phone) {
      await tx
        .update(contactsTable)
        .set({ status: "respondeu", repliedAt: new Date() })
        .where(and(eq(contactsTable.phone, phone), eq(contactsTable.status, "enviado")));
    }
    return atual;
  });

  // Empresa suspensa: a mensagem fica registrada e o descadastro vale, mas o robô não responde.
  const ativa = await empresaEstaAtiva(acesso.empresaId);

  if (phone && (await isOptOutMessage(input.text))) {
    const reply = "Tudo bem, não vamos mais te enviar mensagens. Obrigado!";
    await acesso.run(async (tx) => {
      await registerOptOut(tx, phone);
      await tx
        .update(conversationsTable)
        .set({ botEnabled: false, status: "encerrada" })
        .where(eq(conversationsTable.id, conversation.id));
      if (ativa) await gravarMensagem(tx, conversation.id, "saida", reply, { fromAgent: true });
    });
    if (!ativa) return { conversation, reply: null, handoff: false, leadId: conversation.leadId };
    if (input.channel === "whatsapp") await sendWhatsApp(phone, reply);
    return { conversation, reply, handoff: false, leadId: conversation.leadId };
  }

  if (!ativa) return { conversation, reply: null, handoff: false, leadId: conversation.leadId };

  const { lead, historyForContext } = await acesso.run(async (tx) => ({
    lead: await ensureLead(
      tx,
      conversation,
      input.displayName?.trim() || "Contato sem nome",
      phone || pendingPhone(conversation.id),
      input.channel === "whatsapp" ? "whatsapp" : "chat-site",
    ),
    historyForContext: await loadHistory(tx, conversation.id),
  }));

  // Referral and representative intake: when the last thing the bot did was
  // ask for those contact details, a phone in the answer belongs to the
  // referred person (or confirms the candidate), never to the sender's lead.
  const lastAgentText =
    [...historyForContext].reverse().find((turn) => turn.role === "agente")?.text ?? "";
  // The Gemini phrasing varies, so the intake triggers on any agent message
  // that speaks of referrals/representatives while asking for contact data,
  // not only on the exact scripted sentences.
  const asksContactData =
    /(me (passa|manda|envia)|pode me (passar|mandar|enviar)|compartilha|whatsapp com ddd)/i.test(
      lastAgentText,
    ) && /(nome|telefone|whatsapp|contato|número|numero)/i.test(lastAgentText);
  const referralIntake =
    /indicação registrada/.test(lastAgentText) || (/indic/i.test(lastAgentText) && asksContactData);
  const representativeIntake =
    /cadastro de representantes/.test(lastAgentText) ||
    (!referralIntake && /representante|revendedor/i.test(lastAgentText) && asksContactData);
  const phoneInMessage = extractPhone(input.text);

  if (
    phoneInMessage &&
    (referralIntake || representativeIntake) &&
    lead &&
    conversation.botEnabled &&
    conversation.status !== "humano"
  ) {
    const reply = await acesso.run(async (tx): Promise<string> => {
      if (referralIntake) {
        const referredName = extractName(stripPhones(input.text)) ?? `Indicação de ${lead.name}`;
        const inserted = await tx
          .insert(leadsTable)
          .values({ name: referredName, phone: phoneInMessage, source: "indicacao" })
          .onConflictDoNothing()
          .returning();
        const referredId =
          inserted[0]?.id ??
          (await tx.select().from(leadsTable).where(eq(leadsTable.phone, phoneInMessage)).limit(1))[0]?.id;
        if (referredId) {
          await tx.insert(followUpTasksTable).values({
            leadId: referredId,
            title: `Contatar indicação de ${lead.name}`,
            dueAt: new Date(Date.now() + 4 * 60 * 60 * 1000),
          });
        }
        await tx.insert(activitiesTable).values({
          leadId: lead.id,
          type: "whatsapp",
          content: `Indicação registrada: ${referredName} (${phoneInMessage}).`,
        });
        return `Indicação registrada! A PYX entra em contato com ${referredName.split(" ")[0]} para apresentar as condições. Quando fechar o contrato, sua comissão é garantida.`;
      } else {
        const repUpdates: Partial<typeof leadsTable.$inferInsert> = {};
        const candidateName = extractName(stripPhones(input.text));
        const candidateCity = extractCity(input.text, true);
        if (candidateName && lead.name === "Contato sem nome") repUpdates.name = candidateName;
        if (candidateCity && !lead.city) repUpdates.city = candidateCity;
        if (Object.keys(repUpdates).length > 0) {
          await tx.update(leadsTable).set(repUpdates).where(eq(leadsTable.id, lead.id));
        }
        await tx.insert(activitiesTable).values({
          leadId: lead.id,
          type: "whatsapp",
          content: "Cadastro de representante registrado pelo robô.",
        });
        await tx.insert(followUpTasksTable).values({
          leadId: lead.id,
          title: "Concluir cadastro de representante",
          dueAt: new Date(Date.now() + 4 * 60 * 60 * 1000),
        });
        return "Cadastro registrado! Você entra na seleção de representantes e eu te chamo aqui mesmo com as condições e o material de vendas. Enquanto isso, se quiser economizar na sua própria conta de luz, é só me dizer o valor médio dela.";
      }
    });
    let intakeProviderMessageId: string | undefined;
    if (input.channel === "whatsapp" && phone) {
      const sent = await sendWhatsApp(phone, reply);
      if (!sent.ok) logger.error({ phone, error: sent.error }, "Falha ao enviar resposta no WhatsApp");
      intakeProviderMessageId = sent.providerMessageId;
    }
    await recordMessage(acesso, conversation.id, "saida", reply, {
      fromAgent: true,
      ...(intakeProviderMessageId ? { providerMessageId: intakeProviderMessageId } : {}),
    });
    return { conversation, reply, handoff: false, leadId: lead.id };
  }

  let phoneAttached = false;
  if (lead && phone && isPendingPhone(lead.phone) && !referralIntake && !representativeIntake) {
    phoneAttached = await acesso.run(async (tx) => {
      const [conflict] = await tx
        .select({ id: leadsTable.id })
        .from(leadsTable)
        .where(eq(leadsTable.phone, phone))
        .limit(1);
      if (conflict) return false;
      await tx.update(leadsTable).set({ phone }).where(eq(leadsTable.id, lead.id));
      return true;
    });
    if (phoneAttached) lead.phone = phone;
  }

  if (input.media && lead) {
    let pdfSent = false;
    const media = input.media;
    const kind = guessDocumentKind(media);
    let stored = false;
    if (media.content) {
      const content = media.content;
      await acesso.run(async (tx) => {
        await tx.insert(leadDocumentsTable).values({
          leadId: lead.id,
          kind,
          mimeType: media.mimeType,
          ...(media.fileName ? { fileName: media.fileName } : {}),
          ...(media.caption ? { caption: media.caption } : {}),
          content,
          ...(input.providerMessageId ? { providerMessageId: input.providerMessageId } : {}),
        });
        const sizeKb = Math.max(1, Math.round(content.length / 1024));
        await tx.insert(activitiesTable).values({
          leadId: lead.id,
          type: "whatsapp",
          content: `${kind === "fatura" ? "Fatura recebida" : kind === "documento" ? "Documento recebido" : "Arquivo recebido"} pelo WhatsApp (${media.mimeType}, ${sizeKb} KB).`,
        });
        if (kind === "fatura") await advanceStage(tx, lead, "fatura");
      });
      stored = true;
      if (kind === "fatura") {
        // With the fatura in hand the client gets the small simulation PDF:
        // approving it is the green light for the contract and the term.
        if (input.channel === "whatsapp" && phone && lead.averageBill) {
          try {
            const pdf = await buildSimulationPdf({
              leadId: lead.id,
              name: lead.name,
              city: lead.city,
              averageBill: lead.averageBill,
              customerType: lead.customerType,
              contractYears: lead.contractYears,
              state: lead.state,
            });
            const reference = simulationReference(lead.id);
            const docSent = await sendWhatsAppDocument(phone, {
              content: pdf,
              mimeType: "application/pdf",
              fileName: "simulacao-" + reference + ".pdf",
              caption: "Sua simulação de economia · ref. " + reference,
            });
            if (!docSent.ok) logger.error({ phone, error: docSent.error }, "Falha ao enviar PDF da simulação");
            pdfSent = docSent.ok;
            if (docSent.ok) {
              // Record the bot's document so the provider echo is recognized as
              // an agent message instead of a human one (which would mute Sofia).
              await recordMessage(acesso, conversation.id, "saida", "[PDF] Simulação de economia · ref. " + reference, {
                fromAgent: true,
                ...(docSent.providerMessageId ? { providerMessageId: docSent.providerMessageId } : {}),
              });
            }
          } catch (error) {
            logger.error({ err: error }, "Falha ao gerar PDF da simulação");
          }
        }
      }
      // The team needs to know a file arrived: the fatura analysis and the
      // contract are human work in the current operation.
      if (env.alertWhatsapp) {
        await sendWhatsApp(
          env.alertWhatsapp,
          `${kind === "fatura" ? "Fatura" : "Documento"} novo de ${lead.name} (${lead.phone}). Abrir no painel da PYX.`,
        );
      }
    }
    if (!conversation.botEnabled || conversation.status === "humano") {
      return { conversation, reply: null, handoff: true, leadId: lead.id };
    }
    const reply = !stored
      ? "Recebi seu arquivo, mas não consegui abrir o conteúdo. Pode enviar de novo como foto ou PDF?"
      : kind === "fatura"
        ? pdfSent
          ? "Fatura recebida! Acabei de te mandar um PDF com a simulação da sua economia — dá uma olhada e me diz se aprova. Aprovando, você recebe o contrato e o termo de adesão para assinar. Se ainda não enviou, me manda também os documentos: CNH (pessoa física) ou contrato social, cartão CNPJ e CNH do sócio administrador (empresa)."
          : "Fatura recebida, obrigado! Para eu montar a simulação certinha, me confirma o valor médio da sua conta de luz. E se ainda não enviou, me manda também os documentos: CNH (pessoa física) ou contrato social, cartão CNPJ e CNH do sócio administrador (empresa)."
        : "Documento recebido, obrigado! Se ainda não mandou, me envia também a foto da última fatura de energia para eu montar a simulação real da sua conta.";
    let mediaProviderMessageId: string | undefined;
    if (input.channel === "whatsapp" && phone) {
      const sent = await sendWhatsApp(phone, reply);
      if (!sent.ok) logger.error({ phone, error: sent.error }, "Falha ao enviar resposta no WhatsApp");
      mediaProviderMessageId = sent.providerMessageId;
    }
    await acesso.run(async (tx) => {
      await gravarMensagem(tx, conversation.id, "saida", reply, {
        fromAgent: true,
        ...(mediaProviderMessageId ? { providerMessageId: mediaProviderMessageId } : {}),
      });
      await scheduleFollowUp(tx, lead.id, "Analisar documentos recebidos", 4);
    });
    return { conversation, reply, handoff: false, leadId: lead.id };
  }

  if (!conversation.botEnabled || conversation.status === "humano") {
    return { conversation, reply: null, handoff: true, leadId: lead?.id ?? null };
  }

  const history = await acesso.run((tx) => loadHistory(tx, conversation.id));
  history.pop();

async function sendContractAndTermo(params: {
  lead: Lead;
  phone: string;
  conversationId: number;
  generatorName: string | null;
}): Promise<{ sent: number; reference: string }> {
  const reference = simulationReference(params.lead.id);
  const contractData = {
    leadId: params.lead.id,
    name: params.lead.name,
    cpfCnpj: params.lead.cpfCnpj,
    customerType: params.lead.customerType,
    city: params.lead.city,
    state: params.lead.state,
    averageBill: params.lead.averageBill ?? 0,
    contractYears: params.lead.contractYears,
    generatorName: params.generatorName,
  };
  const contractPdf = await buildContractPdf(contractData);
  const termoPdf = await buildTermoPdf(contractData);
  let sent = 0;
  for (const doc of [
    { pdf: contractPdf, fileName: "contrato-" + reference + ".pdf", caption: "Seu contrato de adesão · ref. " + reference },
    { pdf: termoPdf, fileName: "termo-adesao-" + reference + ".pdf", caption: "Termo de adesão · ref. " + reference },
  ]) {
    const r = await sendWhatsAppDocument(params.phone, {
      content: doc.pdf,
      mimeType: "application/pdf",
      fileName: doc.fileName,
      caption: doc.caption,
    });
    if (r.ok) {
      sent++;
      await recordMessage(acesso, params.conversationId, "saida", "[PDF] " + doc.caption, {
        fromAgent: true,
        ...(r.providerMessageId ? { providerMessageId: r.providerMessageId } : {}),
      });
    } else {
      logger.error({ phone: params.phone, error: r.error }, "Falha ao enviar documento do contrato");
    }
  }
  return { sent, reference };
}

  // Escolha da usina parceira: se o estado tem mais de uma opção, a resposta
  // com o nome da usina dispara o contrato. Plano de fidelidade só é gravado
  // quando a frase é inequívoca — qualquer ambiguidade vira pergunta de
  // confirmação, porque contrato com o plano errado é o erro mais caro do funil.
  if (
    lead &&
    phone &&
    input.channel === "whatsapp" &&
    lead.averageBill &&
    history.some((m) => m.role === "agente" && (m.text.includes("[ESCOLHA-USINA]") || m.text.includes("[CONFIRMA-PLANO]"))) &&
    !history.some((m) => m.role === "agente" && m.text.includes("[PDF] Seu contrato"))
  ) {
    if (/\?\s*$/.test(input.text.trim())) {
      // Pergunta não é escolha ("qual é a multa do plano com fidelidade?") —
      // segue o fluxo normal e a Sofia responde sem emitir contrato.
    } else {
    const confirmPendente = history.some((m) => m.role === "agente" && m.text.includes("[CONFIRMA-PLANO]"));
    const choice = matchPartnerChoice(input.text, partnersForState(lead.state));
    const generator = choice ?? lead.generatorName ?? null;
    if (generator) {
      try {
        const hasSem = /sem fidelidade/i.test(input.text);
        const hasCom = /com fidelidade/i.test(input.text);
        const temNao = /\bn[ãa]o\b/i.test(input.text);
        const aceiteIdiomatico = /n[ãa]o\s+(tenho|vejo|sinto|temos)\s+(nenhum\w*\s+)?(problema|obje[çc][ãa]o|empecilho)/i.test(input.text);
        const mencionaFidelidade = hasSem || hasCom;
        // Inequívoco: elogio direto a um plano sem "não" na mensagem (ou com o
        // idiomatismo de aceite). Todo o resto — negações, os dois planos,
        // correções — é ambíguo demais para contrato.
        let plano: number | null = null;
        if (hasSem && !hasCom && !temNao) plano = 0;
        else if (hasCom && !hasSem && (!temNao || aceiteIdiomatico)) plano = 1;
        // Na Altis o plano é por tempo de contrato, não com/sem fidelidade.
        if (plano == null && generator === "Altis Energia") {
          const pctPlano: Record<string, number> = { "25": 1, "30": 2, "35": 3, "40": 4, "20": 0 };
          const pctMencionado = /(?:^|[^\d])(40|35|30|25|20)\s*%/.exec(input.text);
          if (plano == null && pctMencionado && !temNao) plano = pctPlano[pctMencionado[1]];
          const temMaisDe3 = /mais de 3 anos|acima de 3 anos/i.test(input.text);
          const anosMatch = /(\d)\s*anos?\b/i.exec(input.text.replace(/mais de 3 anos|acima de 3 anos/i, ""));
          const temDigitos = Boolean(anosMatch);
          if (temMaisDe3 && temDigitos) plano = null; // duas faixas citadas (correção) — ambíguo, pergunta
          else if (temMaisDe3 && !temNao) plano = 4;
          else if (temDigitos && Number(anosMatch![1]) >= 1 && Number(anosMatch![1]) <= 10 && !temNao) plano = Number(anosMatch![1]);
        }
        if (confirmPendente && plano == null) {
          // A confirmação já foi pedida e a resposta não é um plano inequívoco
          // ("vou pensar", assunto paralelo): não emite contrato — a Sofia segue a conversa.
        } else if ((mencionaFidelidade && plano == null)
          || (generator === "Altis Energia" && plano == null && /(\d\s*anos?\b|fidelidade|mais de 3|acima de 3)/i.test(input.text))) {
          const askPlan = generator === "Altis Energia"
            ? "[CONFIRMA-PLANO] Anotado: Altis Energia! Só pra eu gerar o contrato certinho: você prefere contrato de 1 ano (25%), 2 anos (30%), 3 anos (35%) ou mais de 3 anos (40%)?"
            : "[CONFIRMA-PLANO] Anotado: " + generator + "! Só pra eu gerar o contrato certinho: você prefere com fidelidade de 1 ano (25% de desconto) ou sem fidelidade (20%)?";
          const sentAsk = await sendWhatsApp(phone, askPlan.replace("[CONFIRMA-PLANO] ", ""));
          if (!sentAsk.ok) logger.error({ phone, error: sentAsk.error }, "Falha ao confirmar plano no WhatsApp");
          await recordMessage(acesso, conversation.id, "saida", askPlan, {
            fromAgent: true,
            ...(sentAsk.providerMessageId ? { providerMessageId: sentAsk.providerMessageId } : {}),
          });
          if (choice) {
            await acesso.run((tx) =>
              tx.update(leadsTable).set({ generatorName: choice }).where(eq(leadsTable.id, lead.id)),
            );
          }
          return { conversation, reply: askPlan.replace("[CONFIRMA-PLANO] ", ""), handoff: false, leadId: lead.id };
        }
        if (confirmPendente && plano == null) {
          // resposta não-inequívoca após pedido de confirmação: não emite nada
        } else {
        const planoUpdate: Record<string, unknown> = {};
        if (plano != null) planoUpdate.contractYears = plano;
        if (choice || Object.keys(planoUpdate).length > 0) {
          await acesso.run((tx) =>
            tx.update(leadsTable).set({ ...(choice ? { generatorName: choice } : {}), ...planoUpdate }).where(eq(leadsTable.id, lead.id)),
          );
        }
        if (planoUpdate.contractYears != null) lead.contractYears = planoUpdate.contractYears as number;
        const { sent, reference } = await sendContractAndTermo({
          lead,
          phone,
          conversationId: conversation.id,
          generatorName: generator,
        });
        if (sent === 2) {
          await acesso.run((tx) => advanceStage(tx, lead, "assinatura"));
          const reply =
            "Anotado: usina " + generator + "! Acabei de te enviar o contrato e o termo de adesão, ambos com a referência " +
            reference +
            " da sua simulação. Confere os dados e me responde aqui confirmando o aceite. Se faltar algum documento (CNH ou, para empresa, contrato social, cartão CNPJ e CNH do sócio administrador), já aproveita pra mandar.";
          await recordMessage(acesso, conversation.id, "saida", reply, { fromAgent: true });
          return { conversation, reply, handoff: false, leadId: lead.id };
        }
        }
      } catch (error) {
        logger.error({ err: error }, "Falha ao gerar contrato/termo após escolha da usina");
      }
    }
    }
  }

  // Approval of the simulation PDF triggers contract + adhesion term delivery.
  if (
    lead &&
    phone &&
    input.channel === "whatsapp" &&
    lead.averageBill &&
    /^\s*(ok+[!.]?|aprovo[u]?[!.]?|aprovad[oa][!.]?|aceito[!.]?|concordo[!.]?|pode mandar|fechado[!.]?|autorizo|quero sim)/i.test(input.text.trim()) &&
    !/n[ãa]o|discord|recus|cancel/i.test(input.text) &&
    history.some((m) => m.role === "agente" && m.text.includes("[PDF] Simulação")) &&
    !history.some((m) => m.role === "agente" && m.text.includes("[PDF] Seu contrato"))
  ) {
    try {
      const partners = partnersForState(lead.state);
      let generator = lead.generatorName ?? null;
      if (!generator && partners.length === 1) generator = partners[0];
      if (!generator) {
        const icmsNote = "o ICMS da energia compensada vindo na sua conta (usina acima de 1 MW)";
        const ask =
          "[ESCOLHA-USINA] Antes de eu gerar seu contrato: no seu estado atendemos com duas usinas parceiras. " +
          partners.map((pt) => partnerOfferSummary(pt, icmsNote)).join(". Já a ") +
          ". Qual você prefere?";
        let askProviderMessageId: string | undefined;
        if (input.channel === "whatsapp") {
          const sentAsk = await sendWhatsApp(phone, ask.replace("[ESCOLHA-USINA] ", ""));
          if (!sentAsk.ok) logger.error({ phone, error: sentAsk.error }, "Falha ao enviar pergunta da usina no WhatsApp");
          askProviderMessageId = sentAsk.providerMessageId;
        }
        await recordMessage(acesso, conversation.id, "saida", ask, {
          fromAgent: true,
          ...(askProviderMessageId ? { providerMessageId: askProviderMessageId } : {}),
        });
        return { conversation, reply: ask.replace("[ESCOLHA-USINA] ", ""), handoff: false, leadId: lead.id };
      }
      if (!lead.generatorName && generator) {
        await acesso.run((tx) =>
          tx.update(leadsTable).set({ generatorName: generator }).where(eq(leadsTable.id, lead.id)),
        );
      }
      const { sent, reference } = await sendContractAndTermo({
        lead,
        phone,
        conversationId: conversation.id,
        generatorName: generator,
      });
      if (sent === 2) {
        await acesso.run((tx) => advanceStage(tx, lead, "assinatura"));
        const reply =
          "Perfeito! Acabei de te enviar dois documentos: o contrato de adesão e o termo de adesão, ambos com a referência " +
          reference +
          " da sua simulação. Confere os dados e me responde aqui confirmando o aceite. Se faltar algum documento (CNH ou, para empresa, contrato social, cartão CNPJ e CNH do sócio administrador), já aproveita pra mandar.";
        await recordMessage(acesso, conversation.id, "saida", reply, { fromAgent: true });
        return { conversation, reply, handoff: false, leadId: lead.id };
      }
    } catch (error) {
      logger.error({ err: error }, "Falha ao gerar contrato/termo");
    }
  }
  const result = await runAgent(
    {
      name: lead?.name === "Contato sem nome" ? null : (lead?.name ?? null),
      hasPhone: lead ? !isPendingPhone(lead.phone) : Boolean(phone),
      city: lead?.city ?? null,
      customerType: lead?.customerType ?? null,
      distributor: lead?.distributor ?? null,
      averageBill: lead?.averageBill ?? null,
      contractYears: lead?.contractYears ?? null,
      state: lead?.state ?? null,
    },
    history,
    input.text,
  );

  if (lead) {
    const updates: Partial<typeof leadsTable.$inferInsert> = {};
    let updatedLead: Lead | undefined;
    if (result.extracted.name && lead.name === "Contato sem nome") {
      updates.name = result.extracted.name;
    }
    if (result.extracted.city && !lead.city) updates.city = result.extracted.city;
    if (result.extracted.customerType && !lead.customerType) {
      updates.customerType = result.extracted.customerType;
    }
    if (result.extracted.state && !lead.state) {
      // A extração só produz UFs válidas (regex limitada às siglas), então o cast é seguro.
      updates.state = result.extracted.state as NonNullable<typeof leadsTable.$inferInsert.state>;
    }
    if (result.extracted.distributor && !lead.distributor) {
      updates.distributor = result.extracted.distributor;
    }
    if (result.extracted.contractYears != null && result.extracted.contractYears !== lead.contractYears) {
      updates.contractYears = result.extracted.contractYears;
    }
    if (result.extracted.averageBill && !lead.averageBill) {
      const savings = estimateSavings(
        result.extracted.averageBill,
        result.extracted.contractYears ?? lead.contractYears ?? 1,
        result.extracted.state ?? lead.state,
      );
      updates.averageBill = result.extracted.averageBill;
      updates.estimatedMonthlySavings = savings.monthly;
      updates.estimatedAnnualSavings = savings.annual;
    } else if (updates.contractYears != null && lead.averageBill) {
      const savings = estimateSavings(lead.averageBill, result.extracted.contractYears ?? 1, result.extracted.state ?? lead.state);
      updates.estimatedMonthlySavings = savings.monthly;
      updates.estimatedAnnualSavings = savings.annual;
    }
    if (Object.keys(updates).length > 0) {
      [updatedLead] = await acesso.run((tx) =>
        tx.update(leadsTable).set(updates).where(eq(leadsTable.id, lead.id)).returning(),
      );
    }
    if (updates.averageBill !== undefined || phoneAttached) {
      await flagHighValueLead(acesso, updatedLead ?? lead);
    }
    const ready =
      Boolean(lead.averageBill ?? result.extracted.averageBill) &&
      Boolean(lead.city ?? result.extracted.city);
    await acesso.run(async (tx) => {
      await tx.insert(activitiesTable).values({
        leadId: lead.id,
        type: "whatsapp",
        content: `${input.channel === "site" ? "Chat do site" : "WhatsApp"} — lead: ${input.text}`,
      });
      await advanceStage(tx, lead, result.qualified && ready ? "proposta" : "qualificacao");
      await scheduleFollowUp(
        tx,
        lead.id,
        result.handoff ? "Assumir conversa do robô" : "Retomar conversa do robô",
        result.handoff ? 1 : FOLLOW_UP_HOURS,
      );
    });
  }

  if (result.handoff) {
    await acesso.run((tx) =>
      tx
        .update(conversationsTable)
        .set({ botEnabled: false, status: "humano" })
        .where(eq(conversationsTable.id, conversation.id)),
    );
  }

  let providerMessageId: string | undefined;
  if (input.channel === "whatsapp" && phone) {
    const sent = await sendWhatsApp(phone, result.reply);
    if (!sent.ok) logger.error({ phone, error: sent.error }, "Falha ao enviar resposta no WhatsApp");
    providerMessageId = sent.providerMessageId;
  }
  const refreshed = await acesso.run(async (tx) => {
    await gravarMensagem(tx, conversation.id, "saida", result.reply, {
      fromAgent: true,
      ...(providerMessageId ? { providerMessageId } : {}),
    });
    const [atual] = await tx
      .select()
      .from(conversationsTable)
      .where(eq(conversationsTable.id, conversation.id));
    return atual;
  });

  return {
    conversation: refreshed ?? conversation,
    reply: result.reply,
    handoff: result.handoff,
    leadId: lead?.id ?? null,
  };
}

/**
 * Mirrors a message the PYX team sent outside the panel (phone, WhatsApp Web)
 * so the conversation on screen matches the phone. A human writing means the
 * human owns the conversation, so the bot steps back.
 */
export async function recordOutboundEcho(acesso: Acesso, input: {
  phone: string;
  text: string;
  providerMessageId?: string;
}): Promise<void> {
  // Messages sent by the panel, the bot or a campaign come back from the
  // provider as echoes. They are stored right after the send returns, so the
  // echo can arrive first: wait a moment, then match by id or by text.
  await new Promise((resolve) => setTimeout(resolve, ECHO_SETTLE_MS));
  await acesso.run(async (tx) => {
    if (input.providerMessageId) {
      const [known] = await tx
        .select({ id: messagesTable.id })
        .from(messagesTable)
        .where(eq(messagesTable.providerMessageId, input.providerMessageId))
        .limit(1);
      if (known) return;
    }
    const conversation = await obterOuCriarConversa(tx, "whatsapp", input.phone);
    const [sameText] = await tx
      .select({ id: messagesTable.id })
      .from(messagesTable)
      .where(
        and(
          eq(messagesTable.conversationId, conversation.id),
          eq(messagesTable.direction, "saida"),
          eq(messagesTable.body, input.text),
          gte(messagesTable.createdAt, new Date(Date.now() - ECHO_WINDOW_MS)),
        ),
      )
      .limit(1);
    if (sameText) return;
    await gravarMensagem(tx, conversation.id, "saida", input.text, {
      ...(input.providerMessageId ? { providerMessageId: input.providerMessageId } : {}),
    });
    if (conversation.botEnabled || conversation.status !== "humano") {
      await tx
        .update(conversationsTable)
        .set({ botEnabled: false, status: "humano" })
        .where(eq(conversationsTable.id, conversation.id));
    }
    if (!conversation.leadId) {
      const [lead] = await tx
        .select({ id: leadsTable.id })
        .from(leadsTable)
        .where(eq(leadsTable.phone, input.phone))
        .limit(1);
      if (lead) {
        await tx
          .update(conversationsTable)
          .set({ leadId: lead.id })
          .where(eq(conversationsTable.id, conversation.id));
      }
    }
  });
}
