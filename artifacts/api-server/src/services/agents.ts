import { randomBytes } from "node:crypto";
import { and, count, desc, eq, inArray, isNull } from "drizzle-orm";
import {
  activitiesTable,
  agentClientsTable,
  agentCommissionsTable,
  agentsTable,
  db,
  leadsTable,
  type Agent,
  type Lead,
} from "@workspace/db";
import { logger } from "../lib/logger";
import {
  AGENT_MAX_MONTHS,
  buildAgentStatement,
  canLinkAutomatically,
  commissionCents,
  generateAgentCode,
  isRealDate,
  normalizeAgentCode,
  payCommissionBy,
} from "./agentRules";
import { normalizePhone } from "./phone";

/** Erro de regra, com a resposta HTTP que o painel mostra. */
export class AgentError extends Error {
  constructor(
    readonly status: 400 | 404 | 409,
    message: string,
  ) {
    super(message);
  }
}

const newStatementToken = () => randomBytes(32).toString("base64url");
const todayInRecife = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Recife" }).format(new Date());
const blankToNull = (value: string | undefined) => value?.trim() || null;

/**
 * Liga o cliente ao agente do código. Nunca derruba a captura do lead: um erro
 * aqui (inclusive as tabelas ainda não criadas no banco) só vai para o log.
 */
export async function linkLeadToAgent(input: {
  lead: Lead;
  isNewLead: boolean;
  rawCode: string | null | undefined;
  source: string;
}): Promise<void> {
  const code = normalizeAgentCode(input.rawCode);
  if (!code || input.source.startsWith("parceiros:")) return;
  try {
    const [agent] = await db
      .select()
      .from(agentsTable)
      .where(and(eq(agentsTable.code, code), eq(agentsTable.active, true)));
    if (!agent) return;
    if (canLinkAutomatically(input)) {
      const linked = await db
        .insert(agentClientsTable)
        .values({ agentId: agent.id, leadId: input.lead.id, origin: "link" })
        .onConflictDoNothing()
        .returning({ id: agentClientsTable.id });
      if (linked.length > 0) {
        await addNote(input.lead.id, `Cliente trazido pelo agente ${agent.name} (${agent.code}).`);
        return;
      }
    }
    const [current] = await db
      .select({ agentId: agentClientsTable.agentId })
      .from(agentClientsTable)
      .where(eq(agentClientsTable.leadId, input.lead.id));
    if (current?.agentId === agent.id) return;
    await addNote(
      input.lead.id,
      `Voltou pelo link do agente ${agent.name} (${agent.code}), mas já estava cadastrado. Vale o primeiro cadastro, então nada mudou.`,
    );
  } catch (err) {
    logger.error({ err, leadId: input.lead.id }, "Falha ao ligar o lead ao agente");
  }
}

/** Anota uma vez só: o formulário é público e pode ser reenviado. */
async function addNote(leadId: number, content: string): Promise<void> {
  const [same] = await db
    .select({ id: activitiesTable.id })
    .from(activitiesTable)
    .where(and(eq(activitiesTable.leadId, leadId), eq(activitiesTable.content, content)))
    .limit(1);
  if (!same) await db.insert(activitiesTable).values({ leadId, type: "nota", content });
}

async function withTotals(agents: Agent[]) {
  if (agents.length === 0) return [];
  const ids = agents.map((agent) => agent.id);
  const clients = await db
    .select({ agentId: agentClientsTable.agentId, total: count() })
    .from(agentClientsTable)
    .where(inArray(agentClientsTable.agentId, ids))
    .groupBy(agentClientsTable.agentId);
  const commissions = await db
    .select({
      agentId: agentClientsTable.agentId,
      cents: agentCommissionsTable.commissionCents,
      paidOn: agentCommissionsTable.paidOn,
    })
    .from(agentCommissionsTable)
    .innerJoin(agentClientsTable, eq(agentClientsTable.id, agentCommissionsTable.agentClientId))
    .where(inArray(agentClientsTable.agentId, ids));
  return agents.map((agent) => {
    const own = commissions.filter((item) => item.agentId === agent.id);
    const sum = (paid: boolean) =>
      own.filter((item) => (item.paidOn !== null) === paid).reduce((total, item) => total + item.cents, 0);
    return {
      ...agent,
      clientCount: clients.find((item) => item.agentId === agent.id)?.total ?? 0,
      pendingCents: sum(false),
      paidCents: sum(true),
    };
  });
}

export async function listAgents() {
  return withTotals(await db.select().from(agentsTable).orderBy(agentsTable.name));
}

export async function createAgent(input: {
  name: string;
  phone: string;
  email?: string;
  city?: string;
  state?: string;
}) {
  const phone = normalizePhone(input.phone);
  if (!phone) throw new AgentError(400, "Telefone inválido.");
  const [samePhone] = await db.select({ id: agentsTable.id }).from(agentsTable).where(eq(agentsTable.phone, phone));
  if (samePhone) throw new AgentError(409, "Já existe um agente com esse telefone.");
  // O sorteio pode repetir um código já usado: tenta de novo.
  for (let attempt = 0; attempt < 5; attempt++) {
    const [agent] = await db
      .insert(agentsTable)
      .values({
        code: generateAgentCode(),
        name: input.name.trim(),
        phone,
        email: blankToNull(input.email),
        city: blankToNull(input.city),
        state: blankToNull(input.state),
        statementToken: newStatementToken(),
      })
      .onConflictDoNothing()
      .returning();
    if (agent) return (await withTotals([agent]))[0]!;
  }
  throw new AgentError(409, "Não foi possível cadastrar o agente. Tente de novo.");
}

export async function updateAgent(id: number, input: { active?: boolean; replaceStatementLink?: boolean }) {
  const changes = {
    ...(input.active !== undefined ? { active: input.active } : {}),
    ...(input.replaceStatementLink ? { statementToken: newStatementToken() } : {}),
  };
  if (Object.keys(changes).length === 0) throw new AgentError(400, "Nada para alterar.");
  const [agent] = await db.update(agentsTable).set(changes).where(eq(agentsTable.id, id)).returning();
  if (!agent) throw new AgentError(404, "Agente não encontrado.");
  return (await withTotals([agent]))[0]!;
}

async function clientsOf(agentId: number) {
  return db
    .select({
      id: agentClientsTable.id,
      leadId: leadsTable.id,
      name: leadsTable.name,
      phone: leadsTable.phone,
      stage: leadsTable.stage,
      origin: agentClientsTable.origin,
      linkedAt: agentClientsTable.linkedAt,
    })
    .from(agentClientsTable)
    .innerJoin(leadsTable, eq(leadsTable.id, agentClientsTable.leadId))
    .where(eq(agentClientsTable.agentId, agentId))
    .orderBy(desc(agentClientsTable.linkedAt));
}

async function commissionsOf(clientIds: number[]) {
  if (clientIds.length === 0) return [];
  return db
    .select()
    .from(agentCommissionsTable)
    .where(inArray(agentCommissionsTable.agentClientId, clientIds))
    .orderBy(desc(agentCommissionsTable.referenceMonth), desc(agentCommissionsTable.id));
}

export async function getAgent(id: number) {
  const [agent] = await db.select().from(agentsTable).where(eq(agentsTable.id, id));
  if (!agent) throw new AgentError(404, "Agente não encontrado.");
  const clients = await clientsOf(id);
  const commissions = await commissionsOf(clients.map((client) => client.id));
  return {
    ...(await withTotals([agent]))[0]!,
    clients: clients.map((client) => ({
      ...client,
      months: commissions.filter((item) => item.agentClientId === client.id).length,
      maxMonths: AGENT_MAX_MONTHS,
    })),
    commissions: commissions.map((item) => ({
      ...item,
      clientName: clients.find((client) => client.id === item.agentClientId)!.name,
      payBy: payCommissionBy(item.clientPaidOn),
    })),
  };
}

export async function linkClientByPhone(agentId: number, rawPhone: string) {
  const phone = normalizePhone(rawPhone);
  if (!phone) throw new AgentError(400, "Telefone inválido.");
  const [agent] = await db.select().from(agentsTable).where(eq(agentsTable.id, agentId));
  if (!agent) throw new AgentError(404, "Agente não encontrado.");
  const [lead] = await db.select().from(leadsTable).where(eq(leadsTable.phone, phone));
  if (!lead) throw new AgentError(404, "Nenhum cliente com esse telefone. Cadastre o cliente primeiro.");
  const [link] = await db
    .insert(agentClientsTable)
    .values({ agentId, leadId: lead.id, origin: "painel" })
    .onConflictDoNothing()
    .returning();
  if (!link) throw new AgentError(409, "Esse cliente já está ligado a um agente. Vale o primeiro cadastro.");
  await addNote(lead.id, `Cliente ligado ao agente ${agent.name} (${agent.code}) pelo painel.`);
  return {
    id: link.id,
    leadId: lead.id,
    name: lead.name,
    phone: lead.phone,
    stage: lead.stage,
    origin: link.origin,
    linkedAt: link.linkedAt,
    months: 0,
    maxMonths: AGENT_MAX_MONTHS,
  };
}

/** Trava a ligação: dois registros simultâneos não passam do limite de meses. */
async function lockClient(tx: Parameters<Parameters<typeof db.transaction>[0]>[0], id: number) {
  const [link] = await tx.select().from(agentClientsTable).where(eq(agentClientsTable.id, id)).for("update");
  if (!link) throw new AgentError(404, "Cliente do agente não encontrado.");
  return link;
}

export async function unlinkClient(id: number): Promise<void> {
  await db.transaction(async (tx) => {
    const link = await lockClient(tx, id);
    const [commission] = await tx
      .select({ id: agentCommissionsTable.id })
      .from(agentCommissionsTable)
      .where(eq(agentCommissionsTable.agentClientId, id))
      .limit(1);
    if (commission) throw new AgentError(409, "Esse cliente já tem comissão registrada e não pode ser desligado.");
    await tx.delete(agentClientsTable).where(eq(agentClientsTable.id, id));
    await tx
      .insert(activitiesTable)
      .values({ leadId: link.leadId, type: "nota", content: "Cliente desligado do agente pelo painel." });
  });
}

export async function recordCommission(
  agentClientId: number,
  input: { referenceMonth: string; receivedCents: number; clientPaidOn: string },
) {
  if (!isRealDate(input.clientPaidOn)) throw new AgentError(400, "Data de pagamento inválida.");
  if (input.clientPaidOn > todayInRecife()) {
    throw new AgentError(400, "A comissão só conta depois que o cliente paga. Confira a data do pagamento.");
  }
  return db.transaction(async (tx) => {
    const link = await lockClient(tx, agentClientId);
    const months = await tx
      .select({ month: agentCommissionsTable.referenceMonth })
      .from(agentCommissionsTable)
      .where(eq(agentCommissionsTable.agentClientId, agentClientId));
    if (months.some((item) => item.month === input.referenceMonth)) {
      throw new AgentError(409, "Esse mês já foi registrado para esse cliente.");
    }
    if (months.length >= AGENT_MAX_MONTHS) {
      throw new AgentError(409, `Esse cliente já completou os ${AGENT_MAX_MONTHS} meses de comissão.`);
    }
    const [row] = await tx
      .insert(agentCommissionsTable)
      .values({ ...input, agentClientId, commissionCents: commissionCents(input.receivedCents) })
      .returning();
    const [lead] = await tx.select({ name: leadsTable.name }).from(leadsTable).where(eq(leadsTable.id, link.leadId));
    return { ...row!, clientName: lead!.name, payBy: payCommissionBy(row!.clientPaidOn) };
  });
}

export async function setCommissionPaid(id: number, paid: boolean) {
  // Marcar de novo como paga mantém a data do primeiro Pix.
  await db
    .update(agentCommissionsTable)
    .set({ paidOn: paid ? todayInRecife() : null })
    .where(paid ? and(eq(agentCommissionsTable.id, id), isNull(agentCommissionsTable.paidOn)) : eq(agentCommissionsTable.id, id));
  const [found] = await db
    .select({ commission: agentCommissionsTable, clientName: leadsTable.name })
    .from(agentCommissionsTable)
    .innerJoin(agentClientsTable, eq(agentClientsTable.id, agentCommissionsTable.agentClientId))
    .innerJoin(leadsTable, eq(leadsTable.id, agentClientsTable.leadId))
    .where(eq(agentCommissionsTable.id, id));
  if (!found) throw new AgentError(404, "Comissão não encontrada.");
  return { ...found.commission, clientName: found.clientName, payBy: payCommissionBy(found.commission.clientPaidOn) };
}

export async function deleteCommission(id: number): Promise<void> {
  const deleted = await db
    .delete(agentCommissionsTable)
    .where(and(eq(agentCommissionsTable.id, id), isNull(agentCommissionsTable.paidOn)))
    .returning({ id: agentCommissionsTable.id });
  if (deleted.length > 0) return;
  const [found] = await db
    .select({ id: agentCommissionsTable.id })
    .from(agentCommissionsTable)
    .where(eq(agentCommissionsTable.id, id));
  if (found) throw new AgentError(409, "Comissão já paga não pode ser apagada.");
  throw new AgentError(404, "Comissão não encontrada.");
}

export async function getStatementByToken(token: string) {
  const [agent] = await db.select().from(agentsTable).where(eq(agentsTable.statementToken, token));
  if (!agent) throw new AgentError(404, "Extrato não encontrado.");
  const clients = await clientsOf(agent.id);
  return buildAgentStatement({ agent, clients, commissions: await commissionsOf(clients.map((client) => client.id)) });
}
