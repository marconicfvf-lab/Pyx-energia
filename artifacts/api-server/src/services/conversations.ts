import { and, desc, eq, gte, inArray, like, ne } from "drizzle-orm";
import {
  activitiesTable,
  contactsTable,
  conversationsTable,
  db,
  followUpTasksTable,
  leadDocumentsTable,
  leadsTable,
  messagesTable,
  optOutsTable,
  type Conversation,
  type Lead,
  type Message,
} from "@workspace/db";
import { extractCity, extractName, ON_HOLD_REPLY, runAgent, type AgentTurn } from "./agent";
import { billDiffers, billQuestion, chosenBill, latestBill, pendingBill, readBill, type BillFacts } from "./billTotal";
import {
  approvalReply,
  approvalState,
  documentReceivedReply,
  DOCUMENTS_DONE_REPLY,
  requiredDocuments,
  saysDocumentsAreDone,
  sentDocuments,
} from "./documents";
import { flagHighValueLead } from "./highValue";
import { handoffAlertText } from "./handoffAlert";
import { BIG_ACCOUNT_HANDOFF_REPLY, decideHandoff, pendingHandoffAsk, shouldAlertDocument, type HandoffDecision } from "./alertPolicy";
import {
  annualAverage,
  AVERAGE_DENIED_REPLY,
  averageAnswer,
  averageQuestion,
  HISTORY_ASK_MARK,
  HISTORY_ASK_REPLY,
  mergeReadings,
  pendingAverage,
  type BillReading,
} from "./billHistory";
import { readBillWithModel } from "./billVision";
import { PRE_LAUNCH_PHOTO_REPLY, preLaunchHandoff } from "./preLaunch";
import { isMediumVoltageBill, MEDIUM_VOLTAGE_BILL_REPLY, readPdfText } from "./mediumVoltage";
import { extractPhone, stripPhones } from "./phone";
import { DEFAULT_CONTRACT_YEARS, estimateSavings, isOnHold } from "./pricing";
import { sendAlert, sendWhatsApp, sendWhatsAppDocument } from "./whatsapp";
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
  /** True when this message was a request to stop receiving messages. */
  optedOut?: boolean;
}

export async function getOrCreateConversation(
  channel: "whatsapp" | "site",
  contactKey: string,
  displayName?: string,
): Promise<Conversation> {
  const [existing] = await db
    .select()
    .from(conversationsTable)
    .where(
      and(eq(conversationsTable.channel, channel), eq(conversationsTable.contactKey, contactKey)),
    )
    .limit(1);
  if (existing) {
    if (displayName && !existing.displayName) {
      const [updated] = await db
        .update(conversationsTable)
        .set({ displayName })
        .where(eq(conversationsTable.id, existing.id))
        .returning();
      return updated ?? existing;
    }
    return existing;
  }
  const [created] = await db
    .insert(conversationsTable)
    .values({ channel, contactKey, ...(displayName ? { displayName } : {}) })
    .returning();
  if (!created) throw new Error("Não foi possível criar a conversa");
  return created;
}

export async function recordMessage(
  conversationId: number,
  direction: "entrada" | "saida",
  body: string,
  options: { fromAgent?: boolean; providerMessageId?: string } = {},
): Promise<Message> {
  const [message] = await db
    .insert(messagesTable)
    .values({
      conversationId,
      direction,
      body,
      fromAgent: options.fromAgent ?? false,
      ...(options.providerMessageId ? { providerMessageId: options.providerMessageId } : {}),
    })
    .returning();
  await db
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

export async function isOptedOut(phone: string): Promise<boolean> {
  const [row] = await db
    .select({ id: optOutsTable.id })
    .from(optOutsTable)
    .where(eq(optOutsTable.phone, phone))
    .limit(1);
  return Boolean(row);
}

async function registerOptOut(phone: string): Promise<void> {
  await db.insert(optOutsTable).values({ phone, reason: "Solicitado pelo contato" }).onConflictDoNothing();
  await db
    .update(contactsTable)
    .set({ status: "optout" })
    .where(eq(contactsTable.phone, phone));
}

async function ensureLead(
  conversation: Conversation,
  fallbackName: string,
  phone: string,
  source: string,
): Promise<Lead | null> {
  if (conversation.leadId) {
    const [lead] = await db.select().from(leadsTable).where(eq(leadsTable.id, conversation.leadId));
    if (lead) return lead;
  }
  if (!phone) return null;
  const [existing] = await db.select().from(leadsTable).where(eq(leadsTable.phone, phone)).limit(1);
  const lead =
    existing ??
    (
      await db
        .insert(leadsTable)
        .values({ name: fallbackName, phone, source })
        .onConflictDoNothing()
        .returning()
    )[0];
  if (!lead) return null;
  await db
    .update(conversationsTable)
    .set({ leadId: lead.id })
    .where(eq(conversationsTable.id, conversation.id));
  return lead;
}

async function loadHistory(conversationId: number): Promise<AgentTurn[]> {
  const rows = await db
    .select()
    .from(messagesTable)
    .where(eq(messagesTable.conversationId, conversationId))
    .orderBy(desc(messagesTable.createdAt))
    .limit(HISTORY_LIMIT);
  return rows
    .reverse()
    .map((row) => ({ role: row.direction === "entrada" ? "lead" : "agente", text: row.body }));
}

async function scheduleFollowUp(leadId: number, title: string, hours: number): Promise<void> {
  const [pending] = await db
    .select({ id: followUpTasksTable.id })
    .from(followUpTasksTable)
    .where(and(eq(followUpTasksTable.leadId, leadId), eq(followUpTasksTable.completed, false)))
    .limit(1);
  if (pending) return;
  const dueAt = new Date(Date.now() + hours * 60 * 60 * 1000);
  await db.insert(followUpTasksTable).values({ leadId, title, dueAt });
  await db.update(leadsTable).set({ nextFollowUpAt: dueAt }).where(eq(leadsTable.id, leadId));
}

const SIMULATION_BODY = "[PDF] Simulação de economia · ref. ";
const RECENT_BILLS = 12;

/** What the customer's latest PDF bills say, in arrival order. */
async function storedBills(leadId: number, exceptDocumentId?: number): Promise<BillFacts[]> {
  const rows = await db
    .select({ content: leadDocumentsTable.content, mimeType: leadDocumentsTable.mimeType })
    .from(leadDocumentsTable)
    .where(
      and(
        eq(leadDocumentsTable.leadId, leadId),
        eq(leadDocumentsTable.kind, "fatura"),
        like(leadDocumentsTable.mimeType, "application/pdf%"),
        ...(exceptDocumentId ? [ne(leadDocumentsTable.id, exceptDocumentId)] : []),
      ),
    )
    .orderBy(desc(leadDocumentsTable.id))
    .limit(RECENT_BILLS);
  const bills = await Promise.all(rows.map(async (row) => readBill(await readPdfText(row.content, row.mimeType))));
  return bills.reverse();
}

/** Leitura completa de uma conta: o texto do PDF manda no total e no mês; o histórico vem da leitura da imagem. */
async function readBillFull(content: Buffer, mimeType: string, pdfText: string): Promise<BillReading | undefined> {
  const seen = await readBillWithModel(content, mimeType);
  const fromText = readBill(pdfText);
  if (!seen && fromText.total === undefined) return undefined;
  return {
    ...seen,
    history: seen?.history ?? [],
    ...(fromText.total !== undefined ? { total: fromText.total } : {}),
    ...(fromText.month !== undefined ? { month: fromText.month } : {}),
  };
}

/** As outras fotos ou páginas da conta que o cliente já mandou (frente, verso, tela do app). */
async function storedReadings(leadId: number, exceptDocumentId: number): Promise<BillReading[]> {
  const rows = await db
    .select({ content: leadDocumentsTable.content, mimeType: leadDocumentsTable.mimeType })
    .from(leadDocumentsTable)
    .where(and(eq(leadDocumentsTable.leadId, leadId), eq(leadDocumentsTable.kind, "fatura"), ne(leadDocumentsTable.id, exceptDocumentId)))
    .orderBy(desc(leadDocumentsTable.id))
    .limit(RECENT_BILLS);
  const readings = await Promise.all(rows.map(async (row) => readBillFull(row.content, row.mimeType, await readPdfText(row.content, row.mimeType))));
  return readings.filter((reading): reading is BillReading => reading !== undefined).reverse();
}

const AVERAGE_CONFIRMED = "Média da conta lida e confirmada pelo cliente";

/** Os R$ 5 mil contam pela média anual lida na conta e confirmada, não pelo valor digitado. */
async function confirmedAverage(lead: Lead | null | undefined): Promise<number | null> {
  if (!lead?.averageBill) return null;
  const [row] = await db
    .select({ id: activitiesTable.id })
    .from(activitiesTable)
    .where(and(eq(activitiesTable.leadId, lead.id), like(activitiesTable.content, AVERAGE_CONFIRMED + "%")))
    .limit(1);
  return row ? lead.averageBill : null;
}

/** Simulations already sent to this customer, newest first, by reference. */
async function sentSimulations(leadId: number): Promise<string[]> {
  const conversations = db
    .select({ id: conversationsTable.id })
    .from(conversationsTable)
    .where(eq(conversationsTable.leadId, leadId));
  const rows = await db
    .select({ body: messagesTable.body })
    .from(messagesTable)
    .where(and(inArray(messagesTable.conversationId, conversations), like(messagesTable.body, SIMULATION_BODY + "%")))
    .orderBy(desc(messagesTable.id));
  return rows.map((row) => row.body.slice(SIMULATION_BODY.length).trim());
}

/** Takes the next proposal number. The lock on the lead keeps two bills that
 * arrive together from getting the same one. */
async function nextProposal(leadId: number): Promise<string> {
  // Simulations from before the numbering count too, so none is repeated.
  const alreadySent = (await sentSimulations(leadId)).length;
  return db.transaction(async (tx) => {
    await tx.select({ id: leadsTable.id }).from(leadsTable).where(eq(leadsTable.id, leadId)).for("update");
    const prefix = "Proposta " + simulationReference(leadId) + "-";
    const taken = await tx
      .select({ content: activitiesTable.content })
      .from(activitiesTable)
      .where(and(eq(activitiesTable.leadId, leadId), like(activitiesTable.content, prefix + "%")));
    const numbers = taken.map((row) => Number.parseInt(row.content.slice(prefix.length), 10) || 0);
    const reference = simulationReference(leadId, Math.max(alreadySent, ...numbers) + 1);
    await tx.insert(activitiesTable).values({ leadId, type: "whatsapp", content: "Proposta " + reference + " gerada." });
    return reference;
  });
}

/** Sends the simulation PDF; approving it is what triggers the contract. */
async function sendSimulation(lead: Lead, phone: string, conversationId: number): Promise<boolean> {
  if (!lead.averageBill || isOnHold(lead.state)) return false;
  try {
    const reference = await nextProposal(lead.id);
    const pdf = await buildSimulationPdf({
      reference,
      minimumKwh: latestBill(await storedBills(lead.id))?.minimumKwh,
      leadId: lead.id,
      name: lead.name,
      city: lead.city,
      averageBill: lead.averageBill,
      customerType: lead.customerType,
      contractYears: lead.contractYears,
      state: lead.state,
    });
    const docSent = await sendWhatsAppDocument(phone, {
      content: pdf,
      mimeType: "application/pdf",
      fileName: "simulacao-" + reference + ".pdf",
      caption: "Sua simulação de economia · ref. " + reference,
    });
    if (!docSent.ok) {
      logger.error({ phone, error: docSent.error }, "Falha ao enviar PDF da simulação");
      return false;
    }
    // Record the bot's document so the provider echo is recognized as
    // an agent message instead of a human one (which would mute PYX).
    await recordMessage(conversationId, "saida", SIMULATION_BODY + reference, {
      fromAgent: true,
      ...(docSent.providerMessageId ? { providerMessageId: docSent.providerMessageId } : {}),
    });
    return true;
  } catch (error) {
    logger.error({ err: error }, "Falha ao gerar PDF da simulação");
    return false;
  }
}

/** Stores the bill value the simulation and the contract are based on. */
async function setAverageBill(lead: Lead, averageBill: number): Promise<void> {
  const minimumKwh = latestBill(await storedBills(lead.id))?.minimumKwh;
  const savings = estimateSavings(averageBill, lead.state, minimumKwh);
  const [updated] = await db
    .update(leadsTable)
    .set({
      averageBill,
      estimatedMonthlySavings: savings.monthly,
      estimatedAnnualSavings: savings.annual,
    })
    .where(eq(leadsTable.id, lead.id))
    .returning();
  lead.averageBill = averageBill;
  await flagHighValueLead(updated ?? lead);
}

const SIMULATION_SENT_REPLY =
  "Acabei de te mandar um PDF com a simulação da sua economia — dá uma olhada e me diz se aprova. Aprovando, eu te peço os documentos e depois você recebe o contrato e o termo de adesão para assinar.";

/** Opens its own task even when the bot already has a generic one pending. */
async function flagMediumVoltage(leadId: number): Promise<void> {
  const title = "Média tensão: contato registrado, não atendida agora";
  const [pending] = await db
    .select({ id: followUpTasksTable.id })
    .from(followUpTasksTable)
    .where(
      and(
        eq(followUpTasksTable.leadId, leadId),
        eq(followUpTasksTable.completed, false),
        eq(followUpTasksTable.title, title),
      ),
    )
    .limit(1);
  if (pending) return;
  const dueAt = new Date(Date.now() + 60 * 60 * 1000);
  await db.insert(followUpTasksTable).values({ leadId, title, dueAt });
  await db.update(leadsTable).set({ nextFollowUpAt: dueAt }).where(eq(leadsTable.id, leadId));
}

async function advanceStage(lead: Lead, stage: Lead["stage"]): Promise<void> {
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
  await db.update(leadsTable).set({ stage }).where(eq(leadsTable.id, lead.id));
  await db.insert(activitiesTable).values({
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

function hintsBill(media: InboundMediaInput): boolean {
  return /(fatura|conta)/i.test(`${media.fileName ?? ""} ${media.caption ?? ""}`);
}

function guessDocumentKind(media: InboundMediaInput): "fatura" | "documento" | "outro" {
  const hint = `${media.fileName ?? ""} ${media.caption ?? ""}`.toLowerCase();
  if (/(\brg\b|\bcnh\b|documento|cpf|cnpj|contrato social)/i.test(hint)) return "documento";
  if (hintsBill(media)) return "fatura";
  // In this funnel an uncaptioned photo or PDF is almost always the bill.
  if (/^(image\/|application\/pdf)/.test(media.mimeType)) return "fatura";
  return "outro";
}

/**
 * Providers redeliver a webhook when the first attempt fails or times out
 * (Zapster: up to 5 times, each with a new event id). The message id is the
 * stable part, so an inbound message already stored under it is a repeat.
 */
export async function isInboundAlreadyRecorded(providerMessageId: string): Promise<boolean> {
  const [known] = await db
    .select({ id: messagesTable.id })
    .from(messagesTable)
    .where(
      and(
        eq(messagesTable.providerMessageId, providerMessageId),
        eq(messagesTable.direction, "entrada"),
      ),
    )
    .limit(1);
  return Boolean(known);
}

export async function handleInbound(input: {
  channel: "whatsapp" | "site";
  contactKey: string;
  text: string;
  displayName?: string;
  phone?: string;
  providerMessageId?: string;
  media?: InboundMediaInput;
}): Promise<InboundResult> {
  const conversation = await getOrCreateConversation(
    input.channel,
    input.contactKey,
    input.displayName,
  );
  await recordMessage(conversation.id, "entrada", input.text, {
    ...(input.providerMessageId ? { providerMessageId: input.providerMessageId } : {}),
  });

  const phone =
    input.phone ??
    (input.channel === "whatsapp" ? input.contactKey : (extractPhone(input.text) ?? ""));

  if (phone) {
    await db
      .update(contactsTable)
      .set({ status: "respondeu", repliedAt: new Date() })
      .where(and(eq(contactsTable.phone, phone), eq(contactsTable.status, "enviado")));
  }

  if (phone && (await isOptOutMessage(input.text))) {
    await registerOptOut(phone);
    const reply = "Tudo bem, não vamos mais te enviar mensagens. Obrigado!";
    await db
      .update(conversationsTable)
      .set({ botEnabled: false, status: "encerrada" })
      .where(eq(conversationsTable.id, conversation.id));
    await recordMessage(conversation.id, "saida", reply, { fromAgent: true });
    if (input.channel === "whatsapp") await sendWhatsApp(phone, reply);
    return { conversation, reply, handoff: false, leadId: conversation.leadId, optedOut: true };
  }

  const lead = await ensureLead(
    conversation,
    input.displayName?.trim() || "Contato sem nome",
    phone || pendingPhone(conversation.id),
    input.channel === "whatsapp" ? "whatsapp" : "chat-site",
  );

  // Referral and representative intake: when the last thing the bot did was
  // ask for those contact details, a phone in the answer belongs to the
  // referred person (or confirms the candidate), never to the sender's lead.
  const historyForContext = await loadHistory(conversation.id);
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
    let reply: string;
    if (referralIntake) {
      const referredName = extractName(stripPhones(input.text)) ?? `Indicação de ${lead.name}`;
      const inserted = await db
        .insert(leadsTable)
        .values({ name: referredName, phone: phoneInMessage, source: "indicacao" })
        .onConflictDoNothing()
        .returning();
      const referredId =
        inserted[0]?.id ??
        (await db.select().from(leadsTable).where(eq(leadsTable.phone, phoneInMessage)).limit(1))[0]?.id;
      if (referredId) {
        await db.insert(followUpTasksTable).values({
          leadId: referredId,
          title: `Contatar indicação de ${lead.name}`,
          dueAt: new Date(Date.now() + 4 * 60 * 60 * 1000),
        });
      }
      await db.insert(activitiesTable).values({
        leadId: lead.id,
        type: "whatsapp",
        content: `Indicação registrada: ${referredName} (${phoneInMessage}).`,
      });
      reply = `Indicação registrada! A PYX entra em contato com ${referredName.split(" ")[0]} para apresentar as condições. Quando fechar o contrato, sua comissão é garantida.`;
    } else {
      const repUpdates: Partial<typeof leadsTable.$inferInsert> = {};
      const candidateName = extractName(stripPhones(input.text));
      const candidateCity = extractCity(input.text, true);
      if (candidateName && lead.name === "Contato sem nome") repUpdates.name = candidateName;
      if (candidateCity && !lead.city) repUpdates.city = candidateCity;
      if (Object.keys(repUpdates).length > 0) {
        await db.update(leadsTable).set(repUpdates).where(eq(leadsTable.id, lead.id));
      }
      await db.insert(activitiesTable).values({
        leadId: lead.id,
        type: "whatsapp",
        content: "Cadastro de representante registrado pelo robô.",
      });
      await db.insert(followUpTasksTable).values({
        leadId: lead.id,
        title: "Concluir cadastro de representante",
        dueAt: new Date(Date.now() + 4 * 60 * 60 * 1000),
      });
      reply = "Cadastro registrado! Você entra na seleção de representantes e eu te chamo aqui mesmo com as condições e o material de vendas. Enquanto isso, se quiser economizar na sua própria conta de luz, é só me dizer o valor médio dela.";
    }
    let intakeProviderMessageId: string | undefined;
    if (input.channel === "whatsapp" && phone) {
      const sent = await sendWhatsApp(phone, reply);
      if (!sent.ok) logger.error({ phone, error: sent.error }, "Falha ao enviar resposta no WhatsApp");
      intakeProviderMessageId = sent.providerMessageId;
    }
    await recordMessage(conversation.id, "saida", reply, {
      fromAgent: true,
      ...(intakeProviderMessageId ? { providerMessageId: intakeProviderMessageId } : {}),
    });
    return { conversation, reply, handoff: false, leadId: lead.id };
  }

  let phoneAttached = false;
  // Antes da abertura oficial, o WhatsApp só anota o contato (preLaunch.ts).
  const preLaunch = env.preLaunch && input.channel === "whatsapp";
  if (lead && phone && isPendingPhone(lead.phone) && !referralIntake && !representativeIntake) {
    const [conflict] = await db
      .select({ id: leadsTable.id })
      .from(leadsTable)
      .where(eq(leadsTable.phone, phone))
      .limit(1);
    if (!conflict) {
      await db.update(leadsTable).set({ phone }).where(eq(leadsTable.id, lead.id));
      lead.phone = phone;
      phoneAttached = true;
    }
  }

  if (input.media && lead) {
    let pdfSent = false;
    const media = input.media;
    let stored = false;
    const pdfText = media.content ? await readPdfText(media.content, media.mimeType) : "";
    // After the approval the files are the adhesion documents, so an uncaptioned
    // photo is no longer assumed to be the bill.
    const collecting = approvalState(historyForContext) === "approved";
    const guessed = guessDocumentKind(media);
    const kind =
      collecting && guessed === "fatura" && readBill(pdfText).total === undefined && !hintsBill(media)
        ? "documento"
        : guessed;
    // No WhatsApp a proposta usa a média de 12 meses lida na conta (regra de 28/12).
    const zap = input.channel === "whatsapp" && !preLaunch;
    const reading = zap && kind === "fatura" && media.content ? await readBillFull(media.content, media.mimeType, pdfText) : undefined;
    const mediumVoltage =
      media.content !== null &&
      kind !== "documento" &&
      (isMediumVoltageBill(pdfText) || reading?.groupA === true);
    // Once a person owns the conversation the bot sends nothing on its own.
    const botActive = conversation.botEnabled && conversation.status !== "humano";
    let question: ReturnType<typeof billQuestion> | undefined;
    let historyAsk = false;
    let unreadable = false;
    if (media.content) {
      const [document] = await db.insert(leadDocumentsTable).values({
        leadId: lead.id,
        kind,
        mimeType: media.mimeType,
        ...(media.fileName ? { fileName: media.fileName } : {}),
        ...(media.caption ? { caption: media.caption } : {}),
        content: media.content,
        ...(input.providerMessageId ? { providerMessageId: input.providerMessageId } : {}),
      }).returning({ id: leadDocumentsTable.id });
      stored = true;
      const sizeKb = Math.max(1, Math.round(media.content.length / 1024));
      await db.insert(activitiesTable).values({
        leadId: lead.id,
        type: "whatsapp",
        content: `${kind === "fatura" ? "Fatura recebida" : kind === "documento" ? "Documento recebido" : "Arquivo recebido"} pelo WhatsApp (${media.mimeType}, ${sizeKb} KB).`,
      });
      if (kind === "fatura") {
        await advanceStage(lead, "fatura");
        // With the fatura in hand the client gets the small simulation PDF:
        // approving it is the green light for the contract and the term.
        if (zap && !mediumVoltage && botActive && !isOnHold(lead.state) && !collecting) {
          // Sem simulação até o cliente confirmar a média lida na conta.
          const merged = mergeReadings([...(await storedReadings(lead.id, document.id)), ...(reading ? [reading] : [])]);
          const average = annualAverage(merged);
          if (average) question = averageQuestion(average);
          else if (!reading && merged.history.length === 0 && merged.total === undefined) unreadable = true;
          else historyAsk = true;
        }
        const bill = mediumVoltage || zap ? undefined : readBill(pdfText);
        const earlier = bill?.total ? await storedBills(lead.id, document.id) : [];
        // The most recent bill by reference month, not simply the last to arrive.
        const total = bill?.total ? latestBill([...earlier, bill])?.total : undefined;
        const informed = lead.averageBill ? Math.round(lead.averageBill) : undefined;
        const fromBill = earlier.some((item) => item.total === informed);
        // Only a value the customer told us, and far from the bill, is worth asking about.
        const mustAsk = total && informed && !fromBill && !isOnHold(lead.state) && billDiffers(total, informed);
        if (botActive && total && total !== informed && !mustAsk) await setAverageBill(lead, total);
        if (botActive && mustAsk) {
          // The simulation and the contract follow this value: the customer decides it.
          question = billQuestion(total, informed);
        } else if (
          input.channel === "whatsapp" &&
          !question &&
          !historyAsk &&
          !unreadable &&
          !preLaunch &&
          collecting &&
          phone &&
          lead.averageBill &&
          botActive &&
          !mediumVoltage &&
          // The approved simulation stands unless the bill changed its value.
          !(collecting && Math.round(lead.averageBill) === informed)
        ) {
          pdfSent = await sendSimulation(lead, phone, conversation.id);
        }
      }
      // The team needs to know a file arrived: the fatura analysis and the
      // contract are human work in the current operation. Regra de 28/12: só
      // conta a partir de R$ 5 mil (ou média tensão); as menores ficam no painel.
      // Ajuste das 19h41: fatura e documento novos não chamam mais ninguém; fica só a média tensão.
      if (env.alertWhatsapp && shouldAlertDocument(mediumVoltage)) {
        await sendAlert({
          text: `${mediumVoltage ? "MÉDIA TENSÃO (não atendida agora): fatura nova" : kind === "fatura" ? "Fatura nova" : "Documento novo"} de ${lead.name} (${lead.phone}). Abrir no painel da PYX.`,
          kind: mediumVoltage ? "fatura de média tensão recebida" : kind === "fatura" ? "fatura nova recebida" : "documento novo recebido",
          name: lead.name,
          phone: lead.phone,
        });
      }
    }
    if (!botActive) {
      return { conversation, reply: null, handoff: true, leadId: lead.id };
    }
    if (mediumVoltage) {
      await db.insert(activitiesTable).values({
        leadId: lead.id,
        type: "whatsapp",
        content: "Fatura de média ou alta tensão: a PYX não atende agora; sem simulação.",
      });
      await db
        .update(conversationsTable)
        .set({ botEnabled: false, status: "humano" })
        .where(eq(conversationsTable.id, conversation.id));
    }
    const reply = mediumVoltage
      ? MEDIUM_VOLTAGE_BILL_REPLY
      : preLaunch
      ? PRE_LAUNCH_PHOTO_REPLY
      : question
      ? question.sent
      : historyAsk
      ? HISTORY_ASK_REPLY
      : unreadable
      ? "Recebi a foto, mas não consegui ler os valores da conta. Pode mandar uma foto mais nítida, com a conta inteira, ou o PDF?"
      : stored && isOnHold(lead.state)
      ? ON_HOLD_REPLY
      : !stored
      ? "Recebi seu arquivo, mas não consegui abrir o conteúdo. Pode enviar de novo como foto ou PDF?"
      : collecting && !pdfSent
      ? documentReceivedReply(lead.customerType)
      : kind === "fatura"
        ? pdfSent
          ? "Fatura recebida! " + SIMULATION_SENT_REPLY
          : "Fatura recebida, obrigado! Para eu montar a simulação certinha, me confirma o valor médio da sua conta de luz."
        : "Documento recebido, obrigado! Se ainda não mandou, me envia também a foto da última fatura de energia para eu montar a simulação real da sua conta.";
    let mediaProviderMessageId: string | undefined;
    if (input.channel === "whatsapp" && phone) {
      const sent = await sendWhatsApp(phone, reply);
      if (!sent.ok) logger.error({ phone, error: sent.error }, "Falha ao enviar resposta no WhatsApp");
      mediaProviderMessageId = sent.providerMessageId;
    }
    await recordMessage(conversation.id, "saida", question?.stored ?? (historyAsk || unreadable ? HISTORY_ASK_MARK + reply : reply), {
      fromAgent: true,
      ...(mediaProviderMessageId ? { providerMessageId: mediaProviderMessageId } : {}),
    });
    if (mediumVoltage) await flagMediumVoltage(lead.id);
    else await scheduleFollowUp(lead.id, "Analisar documentos recebidos", 4);
    return { conversation, reply, handoff: mediumVoltage, leadId: lead.id };
  }

  if (!conversation.botEnabled || conversation.status === "humano") {
    return { conversation, reply: null, handoff: true, leadId: lead?.id ?? null };
  }

  const history = await loadHistory(conversation.id);
  history.pop();

  // Before anything that reads "ok"/"sim" as an approval: here it only settles
  // which bill value the simulation uses.
  // Resposta à pergunta da média lida na conta.
  const askedAverage = !preLaunch && lead && !isOnHold(lead.state) && phone && input.channel === "whatsapp" ? pendingAverage(history) : undefined;
  const averageReply = askedAverage ? averageAnswer(input.text) : undefined;
  if (lead && phone && askedAverage && averageReply === "no") {
    return replyOnWhatsApp(conversation, lead, phone, AVERAGE_DENIED_REPLY, HISTORY_ASK_MARK + AVERAGE_DENIED_REPLY);
  }
  if (lead && phone && askedAverage && averageReply === "yes") {
    await setAverageBill(lead, askedAverage.value);
    await db.insert(activitiesTable).values({
      leadId: lead.id,
      type: "whatsapp",
      content: `${AVERAGE_CONFIRMED}: R$ ${askedAverage.value} por mês (${askedAverage.months} meses).`,
    });
    const sentPdf = await sendSimulation(lead, phone, conversation.id);
    let reply = sentPdf ? "Combinado! " + SIMULATION_SENT_REPLY : "Combinado, anotei a média! Já estou preparando a sua proposta e te mando por aqui.";
    // Quem tinha pedido uma pessoa: acima de R$ 5 mil chama o Marconi; abaixo, o robô explica que ele mesmo atende.
    const handoff = decideHandoff({ handoff: false, pendingAsk: pendingHandoffAsk(history), bill: askedAverage.value });
    if (handoff.handoff) {
      reply = (sentPdf ? "Combinado! Acabei de te mandar a proposta. " : "") + BIG_ACCOUNT_HANDOFF_REPLY;
      await db.update(conversationsTable).set({ botEnabled: false, status: "humano" }).where(eq(conversationsTable.id, conversation.id));
      await scheduleFollowUp(lead.id, "Assumir conversa do robô", 1);
      if (env.alertWhatsapp) {
        const alert = await sendAlert({
          text: handoffAlertText(lead.name, lead.phone),
          kind: "cliente pediu para falar com uma pessoa",
          name: lead.name,
          phone: lead.phone,
        });
        if (!alert.ok) logger.error({ error: alert.error }, "Falha ao avisar que o cliente quer falar com uma pessoa");
      }
    } else if (handoff.reply) {
      reply = `${reply} ${handoff.reply}`;
    }
    const result = await replyOnWhatsApp(conversation, lead, phone, reply);
    return { ...result, handoff: handoff.handoff };
  }

  const pending = !preLaunch && lead && !isOnHold(lead.state) && phone && input.channel === "whatsapp" ? pendingBill(history) : undefined;
  const chosen = pending ? chosenBill(input.text, pending) : undefined;
  if (lead && phone && chosen) {
    await setAverageBill(lead, chosen);
    await db.insert(activitiesTable).values({
      leadId: lead.id,
      type: "whatsapp",
      content: `Valor da conta confirmado pelo cliente para a simulação: R$ ${chosen}.`,
    });
    const sentPdf = await sendSimulation(lead, phone, conversation.id);
    const reply = sentPdf
      ? "Combinado! " + SIMULATION_SENT_REPLY
      : "Combinado, anotei o valor! Já estou preparando a sua simulação e te mando por aqui.";
    const sent = await sendWhatsApp(phone, reply);
    if (!sent.ok) logger.error({ phone, error: sent.error }, "Falha ao enviar resposta no WhatsApp");
    await recordMessage(conversation.id, "saida", reply, {
      fromAgent: true,
      ...(sent.providerMessageId ? { providerMessageId: sent.providerMessageId } : {}),
    });
    return { conversation, reply, handoff: false, leadId: lead.id };
  }

function isApproval(text: string): boolean {
  return (
    /^\s*(ok+[!.]?|aprovo[u]?[!.]?|aprovad[oa][!.]?|aceito[!.]?|concordo[!.]?|pode mandar|fechado[!.]?|autorizo|quero sim)/i.test(text.trim()) &&
    !/n[ãa]o|discord|recus|cancel/i.test(text)
  );
}

/** Sends a scripted answer and records it; `stored` keeps a marker the customer does not see. */
async function replyOnWhatsApp(conversation: Conversation, lead: Lead, phone: string, reply: string, stored = reply) {
  const sent = await sendWhatsApp(phone, reply);
  if (!sent.ok) logger.error({ phone, error: sent.error }, "Falha ao enviar resposta no WhatsApp");
  await recordMessage(conversation.id, "saida", stored, {
    fromAgent: true,
    ...(sent.providerMessageId ? { providerMessageId: sent.providerMessageId } : {}),
  });
  return { conversation, reply, handoff: false, leadId: lead.id };
}

async function sendContractAndTermo(params: {
  lead: Lead;
  phone: string;
  conversationId: number;
  generatorName: string | null;
}): Promise<{ sent: number; reference: string }> {
  const [approved] = await sentSimulations(params.lead.id);
  const reference = approved ?? simulationReference(params.lead.id);
  const contractData = {
    reference,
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
      await recordMessage(params.conversationId, "saida", "[PDF] " + doc.caption, {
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
    !preLaunch &&
    env.autoContract &&
    lead &&
    !isOnHold(lead.state) &&
    phone &&
    input.channel === "whatsapp" &&
    lead.averageBill &&
    // No contract while the customer has not settled the bill value.
    !pending &&
    history.some((m) => m.role === "agente" && (m.text.includes("[ESCOLHA-USINA]") || m.text.includes("[CONFIRMA-PLANO]"))) &&
    !history.some((m) => m.role === "agente" && m.text.includes("[PDF] Seu contrato"))
  ) {
    if (/\?\s*$/.test(input.text.trim())) {
      // Pergunta não é escolha ("qual é a multa do plano com fidelidade?") —
      // segue o fluxo normal e o PYX responde sem emitir contrato.
    } else {
    const confirmPendente = history.some((m) => m.role === "agente" && m.text.includes("[CONFIRMA-PLANO]"));
    const choice = matchPartnerChoice(input.text, partnersForState(lead.state, lead.averageBill));
    const generator = choice ?? lead.generatorName ?? null;
    if (generator) {
      try {
        // Sem planos de fidelidade (regra do Marconi, 04/12/2026): todo contrato
        // é de 1 ano (cancelável com aviso de 90 dias, sem multa) e o desconto vem da tabela pelo valor da conta.
        const plano: number | null = DEFAULT_CONTRACT_YEARS;
        if (choice) {
          await db.update(leadsTable).set({ generatorName: choice }).where(eq(leadsTable.id, lead.id));
        }
        if (confirmPendente && plano == null) {
          // resposta não-inequívoca após pedido de confirmação: não emite nada
        } else {
        const planoUpdate: Record<string, unknown> = {};
        if (plano != null) planoUpdate.contractYears = plano;
        if (choice || Object.keys(planoUpdate).length > 0) {
          await db.update(leadsTable).set({ ...(choice ? { generatorName: choice } : {}), ...planoUpdate }).where(eq(leadsTable.id, lead.id));
        }
        if (planoUpdate.contractYears != null) lead.contractYears = planoUpdate.contractYears as number;
        const { sent, reference } = await sendContractAndTermo({
          lead,
          phone,
          conversationId: conversation.id,
          generatorName: generator,
        });
        if (sent === 2) {
          await advanceStage(lead, "assinatura");
          const reply =
            "Anotado: usina " + generator + "! Acabei de te enviar o contrato e o termo de adesão, ambos com a referência " +
            reference +
            " da sua simulação. Confere os dados e me responde aqui confirmando o aceite. Se faltar algum documento (CNH ou, para empresa, contrato social e CNH do sócio administrador), já aproveita pra mandar.";
          await recordMessage(conversation.id, "saida", reply, { fromAgent: true });
          return { conversation, reply, handoff: false, leadId: lead.id };
        }
        }
      } catch (error) {
        logger.error({ err: error }, "Falha ao gerar contrato/termo após escolha da usina");
      }
    }
    }
  }

  const approval = approvalState(history);
  if (!preLaunch && lead && phone && input.channel === "whatsapp" && approval === "approved" && saysDocumentsAreDone(input.text)) {
    const done = sentDocuments(history);
    const reply = done
      ? DOCUMENTS_DONE_REPLY
      : `Ainda não recebi nenhum documento por aqui. Para a adesão eu preciso de: ${requiredDocuments(lead.customerType)}.`;
    // Com o contrato automático desligado, uma pessoa prepara o contrato: este
    // aviso vai para qualquer conta, para nenhum fechamento ficar parado.
    if (done && env.alertWhatsapp) {
      await sendAlert({
        text: `Documentos completos de ${lead.name} (${lead.phone}): falta preparar o contrato e o termo. Abrir no painel da PYX.`,
        kind: "documentos completos, contrato a preparar",
        name: lead.name,
        phone: lead.phone,
      });
    }
    return replyOnWhatsApp(conversation, lead, phone, reply);
  }

  // Approval of the simulation: first the documents, then contract and term.
  if (
    !preLaunch &&
    !env.autoContract &&
    lead &&
    !isOnHold(lead.state) &&
    phone &&
    input.channel === "whatsapp" &&
    approval === "simulated" &&
    !pending &&
    isApproval(input.text)
  ) {
    const [reference] = await sentSimulations(lead.id);
    const [generator, ...others] = partnersForState(lead.state, lead.averageBill);
    if (generator && others.length === 0 && !lead.generatorName) {
      await db.update(leadsTable).set({ generatorName: generator }).where(eq(leadsTable.id, lead.id));
    }
    await db.insert(activitiesTable).values({
      leadId: lead.id,
      type: "whatsapp",
      content: `Simulação ${reference} aprovada pelo cliente.`,
    });
    await advanceStage(lead, "documentos");
    const reply = approvalReply(reference, lead.customerType);
    return replyOnWhatsApp(conversation, lead, phone, reply.sent, reply.stored);
  }

  // Approval of the simulation PDF triggers contract + adhesion term delivery.
  if (
    !preLaunch &&
    env.autoContract &&
    lead &&
    !isOnHold(lead.state) &&
    phone &&
    input.channel === "whatsapp" &&
    lead.averageBill &&
    isApproval(input.text) &&
    !pending &&
    history.some((m) => m.role === "agente" && m.text.includes("[PDF] Simulação")) &&
    !history.some((m) => m.role === "agente" && m.text.includes("[PDF] Seu contrato"))
  ) {
    try {
      const partners = partnersForState(lead.state, lead.averageBill);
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
        await recordMessage(conversation.id, "saida", ask, {
          fromAgent: true,
          ...(askProviderMessageId ? { providerMessageId: askProviderMessageId } : {}),
        });
        return { conversation, reply: ask.replace("[ESCOLHA-USINA] ", ""), handoff: false, leadId: lead.id };
      }
      if (!lead.generatorName && generator) {
        await db.update(leadsTable).set({ generatorName: generator }).where(eq(leadsTable.id, lead.id));
      }
      const { sent, reference } = await sendContractAndTermo({
        lead,
        phone,
        conversationId: conversation.id,
        generatorName: generator,
      });
      if (sent === 2) {
        await advanceStage(lead, "assinatura");
        const reply =
          "Perfeito! Acabei de te enviar dois documentos: o contrato de adesão e o termo de adesão, ambos com a referência " +
          reference +
          " da sua simulação. Confere os dados e me responde aqui confirmando o aceite. Se faltar algum documento (CNH ou, para empresa, contrato social e CNH do sócio administrador), já aproveita pra mandar.";
        await recordMessage(conversation.id, "saida", reply, { fromAgent: true });
        return { conversation, reply, handoff: false, leadId: lead.id };
      }
    } catch (error) {
      logger.error({ err: error }, "Falha ao gerar contrato/termo");
    }
  }
  const minimumKwh = lead ? latestBill(await storedBills(lead.id))?.minimumKwh : undefined;
  const agentResult = await runAgent(
    {
      ...(minimumKwh ? { minimumKwh } : {}),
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
    preLaunch ? "preLaunch" : undefined,
  );
  // Regra de 28/12: pessoa só para conta a partir de R$ 5 mil. Média tensão segue como antes.
  const decision: HandoffDecision = agentResult.mediumVoltage
    ? { handoff: agentResult.handoff }
    : preLaunch
    ? preLaunchHandoff({ handoff: agentResult.handoff, bill: lead?.averageBill ?? agentResult.extracted.averageBill ?? null })
    : decideHandoff({
        handoff: agentResult.handoff,
        pendingAsk: pendingHandoffAsk(history),
        bill: input.channel === "whatsapp" ? await confirmedAverage(lead) : (lead?.averageBill ?? agentResult.extracted.averageBill ?? null),
      });
  const result = { ...agentResult, handoff: decision.handoff, reply: decision.reply ?? agentResult.reply };
  const storedReply = decision.stored ?? result.reply;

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
      const savings = estimateSavings(result.extracted.averageBill, lead.state, minimumKwh);
      updates.averageBill = result.extracted.averageBill;
      updates.estimatedMonthlySavings = savings.monthly;
      updates.estimatedAnnualSavings = savings.annual;
    } else if (updates.contractYears != null && lead.averageBill) {
      const savings = estimateSavings(lead.averageBill, lead.state, minimumKwh);
      updates.estimatedMonthlySavings = savings.monthly;
      updates.estimatedAnnualSavings = savings.annual;
    }
    if (Object.keys(updates).length > 0) {
      [updatedLead] = await db
        .update(leadsTable)
        .set(updates)
        .where(eq(leadsTable.id, lead.id))
        .returning();
    }
    if (updates.averageBill !== undefined || phoneAttached) {
      await flagHighValueLead(updatedLead ?? lead);
    }
    await db.insert(activitiesTable).values({
      leadId: lead.id,
      type: "whatsapp",
      content: `${input.channel === "site" ? "Chat do site" : "WhatsApp"} — lead: ${input.text}`,
    });
    const ready =
      Boolean(lead.averageBill ?? result.extracted.averageBill) &&
      Boolean(lead.city ?? result.extracted.city);
    await advanceStage(lead, result.qualified && ready ? "proposta" : "qualificacao");
    if (result.mediumVoltage) await flagMediumVoltage(lead.id);
    else {
      await scheduleFollowUp(
        lead.id,
        result.handoff ? "Assumir conversa do robô" : "Retomar conversa do robô",
        result.handoff ? 1 : FOLLOW_UP_HOURS,
      );
    }
  }

  if (result.handoff) {
    await db
      .update(conversationsTable)
      .set({ botEnabled: false, status: "humano" })
      .where(eq(conversationsTable.id, conversation.id));
  }
  // Média tensão não chama ninguém: a PYX não atende agora (29/12); o contato fica no painel.
  // Média tensão já tem o aviso acima; os outros casos ficavam só no painel.
  if (result.handoff && !result.mediumVoltage && lead && env.alertWhatsapp) {
    const alert = await sendAlert({
      text: handoffAlertText(lead.name, lead.phone),
      kind: "cliente pediu para falar com uma pessoa",
      name: lead.name,
      phone: lead.phone,
    });
    if (!alert.ok) logger.error({ error: alert.error }, "Falha ao avisar que o cliente quer falar com uma pessoa");
  }

  let providerMessageId: string | undefined;
  if (input.channel === "whatsapp" && phone) {
    const sent = await sendWhatsApp(phone, result.reply);
    if (!sent.ok) logger.error({ phone, error: sent.error }, "Falha ao enviar resposta no WhatsApp");
    providerMessageId = sent.providerMessageId;
  }
  await recordMessage(conversation.id, "saida", storedReply, {
    fromAgent: true,
    ...(providerMessageId ? { providerMessageId } : {}),
  });

  const [refreshed] = await db
    .select()
    .from(conversationsTable)
    .where(eq(conversationsTable.id, conversation.id));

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
export async function recordOutboundEcho(input: {
  phone: string;
  text: string;
  providerMessageId?: string;
}): Promise<void> {
  // Messages sent by the panel, the bot or a campaign come back from the
  // provider as echoes. They are stored right after the send returns, so the
  // echo can arrive first: wait a moment, then match by id or by text.
  await new Promise((resolve) => setTimeout(resolve, ECHO_SETTLE_MS));
  if (input.providerMessageId) {
    const [known] = await db
      .select({ id: messagesTable.id })
      .from(messagesTable)
      .where(eq(messagesTable.providerMessageId, input.providerMessageId))
      .limit(1);
    if (known) return;
  }
  const conversation = await getOrCreateConversation("whatsapp", input.phone);
  const [sameText] = await db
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
  await recordMessage(conversation.id, "saida", input.text, {
    ...(input.providerMessageId ? { providerMessageId: input.providerMessageId } : {}),
  });
  if (conversation.botEnabled || conversation.status !== "humano") {
    await db
      .update(conversationsTable)
      .set({ botEnabled: false, status: "humano" })
      .where(eq(conversationsTable.id, conversation.id));
  }
  if (!conversation.leadId) {
    const [lead] = await db
      .select({ id: leadsTable.id })
      .from(leadsTable)
      .where(eq(leadsTable.phone, input.phone))
      .limit(1);
    if (lead) {
      await db
        .update(conversationsTable)
        .set({ leadId: lead.id })
        .where(eq(conversationsTable.id, conversation.id));
    }
  }
}
