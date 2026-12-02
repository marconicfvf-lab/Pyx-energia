import { and, asc, count, eq, gte, isNull, lt, or } from "drizzle-orm";
import {
  acessoSistema,
  activitiesTable,
  campaignsTable,
  contactsTable,
  conversationsTable,
  empresasTable,
  leadsTable,
  optOutsTable,
  plataforma,
  type Acesso,
  type Campaign,
  type Contact,
  type Tx,
} from "@workspace/db";
import { getOrCreateConversation, recordMessage } from "./conversations";
import { empresaPodeEnviarAutomaticamente, empresaTemCanal } from "./empresaDoCanal";
import { normalizePhone } from "./phone";
import { sendWhatsApp } from "./whatsapp";
import { logger, resumoDoErro } from "../lib/logger";

const TIME_ZONE = "America/Recife";

export interface ContactRow {
  name: string;
  phone: string;
  city?: string;
  business?: string;
}

export interface ImportResult {
  imported: number;
  duplicates: number;
  invalid: number;
  optedOut: number;
  errors: string[];
}

export interface DispatchOutcome {
  sent: number;
  skipped: number;
  remaining: number;
  reason: string | null;
}

const HEADER_ALIASES: Record<string, keyof ContactRow> = {
  nome: "name",
  name: "name",
  telefone: "phone",
  celular: "phone",
  whatsapp: "phone",
  phone: "phone",
  cidade: "city",
  city: "city",
  negocio: "business",
  "negócio": "business",
  empresa: "business",
  segmento: "business",
};

function splitCsvLine(line: string): string[] {
  const separator = line.includes(";") && !line.includes(",") ? ";" : ",";
  return line.split(separator).map((cell) => cell.trim().replace(/^"|"$/g, ""));
}

export function parseCsv(csv: string): { rows: ContactRow[]; errors: string[] } {
  const lines = csv
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const errors: string[] = [];
  if (lines.length === 0) return { rows: [], errors: ["Arquivo vazio"] };

  const header = splitCsvLine(lines[0]).map((cell) => cell.toLowerCase());
  const mapped = header.map((cell) => HEADER_ALIASES[cell]);
  const hasHeader = mapped.includes("phone") || mapped.includes("name");
  const rows: ContactRow[] = [];

  for (const line of hasHeader ? lines.slice(1) : lines) {
    const cells = splitCsvLine(line);
    const row: ContactRow = { name: "", phone: "" };
    if (hasHeader) {
      mapped.forEach((field, index) => {
        if (field && cells[index]) row[field] = cells[index];
      });
    } else {
      // Without a header the convention is nome,telefone[,cidade,negocio].
      row.name = cells[0] ?? "";
      row.phone = cells[1] ?? "";
      if (cells[2]) row.city = cells[2];
      if (cells[3]) row.business = cells[3];
    }
    if (!row.phone) {
      errors.push(`Linha sem telefone: ${line}`);
      continue;
    }
    if (!row.name) row.name = "Contato";
    rows.push(row);
  }
  return { rows, errors };
}

export async function importContacts(
  acesso: Acesso,
  campaignId: number,
  rows: ContactRow[],
): Promise<ImportResult> {
  const result: ImportResult = { imported: 0, duplicates: 0, invalid: 0, optedOut: 0, errors: [] };
  const seen = new Set<string>();
  await acesso.run(async (tx) => {
    const optOuts = new Set(
      (await tx.select({ phone: optOutsTable.phone }).from(optOutsTable)).map((row) => row.phone),
    );

    for (const row of rows) {
      const phone = normalizePhone(row.phone);
      if (!phone) {
        result.invalid += 1;
        result.errors.push(`Telefone inválido: ${row.phone}`);
        continue;
      }
      if (optOuts.has(phone)) {
        result.optedOut += 1;
        continue;
      }
      if (seen.has(phone)) {
        result.duplicates += 1;
        continue;
      }
      seen.add(phone);
      const inserted = await tx
        .insert(contactsTable)
        .values({
          campaignId,
          name: row.name.trim(),
          phone,
          ...(row.city ? { city: row.city.trim() } : {}),
          ...(row.business ? { business: row.business.trim() } : {}),
        })
        .onConflictDoNothing()
        .returning({ id: contactsTable.id });
      if (inserted.length > 0) result.imported += 1;
      else result.duplicates += 1;
    }
  });
  return result;
}

export function renderTemplate(template: string, contact: Contact): string {
  return template
    .replace(/\{\{\s*nome\s*\}\}/gi, contact.name.split(" ")[0] ?? contact.name)
    .replace(/\{\{\s*nome_completo\s*\}\}/gi, contact.name)
    .replace(/\{\{\s*cidade\s*\}\}/gi, contact.city ?? "sua cidade")
    .replace(/\{\{\s*negocio\s*\}\}/gi, contact.business ?? "seu negócio");
}

function currentHour(): number {
  return Number(
    new Intl.DateTimeFormat("pt-BR", {
      timeZone: TIME_ZONE,
      hour: "numeric",
      hour12: false,
    }).format(new Date()),
  );
}

function startOfToday(): Date {
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  return now;
}

async function sentToday(tx: Tx, campaignId: number): Promise<number> {
  const [row] = await tx
    .select({ value: count() })
    .from(contactsTable)
    .where(and(eq(contactsTable.campaignId, campaignId), gte(contactsTable.sentAt, startOfToday())));
  return Number(row?.value ?? 0);
}

async function pendingCount(tx: Tx, campaignId: number): Promise<number> {
  const [row] = await tx
    .select({ value: count() })
    .from(contactsTable)
    .where(and(eq(contactsTable.campaignId, campaignId), eq(contactsTable.status, "novo")));
  return Number(row?.value ?? 0);
}

type Reserva =
  | { tipo: "fim"; outcome: DispatchOutcome }
  | { tipo: "enviar"; contact: Contact; base: DispatchOutcome; claimedAt: Date };

async function liberarReserva(
  tx: Tx,
  campaignId: number,
  claimedAt: Date,
  previousLastSentAt: Date | null,
): Promise<void> {
  await tx
    .update(campaignsTable)
    .set({ lastSentAt: previousLastSentAt ?? null })
    .where(and(eq(campaignsTable.id, campaignId), eq(campaignsTable.lastSentAt, claimedAt)));
}

/**
 * Sends a single message for the campaign. Cold outreach is paced one contact
 * at a time so the number keeps a human rhythm and stays inside the limits.
 */
export async function dispatchNext(acesso: Acesso, campaign: Campaign): Promise<DispatchOutcome> {
  const previousLastSentAt = campaign.lastSentAt;
  // A reserva (intervalo da campanha + contato escolhido) é uma transação só e
  // fica fora do envio: a escrita condicional serializa passes simultâneos, e
  // nenhuma chamada de rede segura a conexão ou o bloqueio da linha.
  const reserva = await acesso.run(async (tx): Promise<Reserva> => {
    const remaining = await pendingCount(tx, campaign.id);
    const base: DispatchOutcome = { sent: 0, skipped: 0, remaining, reason: null };
    const fim = (outcome: DispatchOutcome): Reserva => ({ tipo: "fim", outcome });

    if (campaign.status !== "ativa") return fim({ ...base, reason: "Campanha não está ativa" });
    if (remaining === 0) {
      await tx
        .update(campaignsTable)
        .set({ status: "concluida" })
        .where(eq(campaignsTable.id, campaign.id));
      return fim({ ...base, reason: "Todos os contatos já foram trabalhados" });
    }

    const hour = currentHour();
    if (hour < campaign.windowStartHour || hour >= campaign.windowEndHour) {
      return fim({ ...base, reason: "Fora da janela de horário comercial" });
    }
    if (await sentToday(tx, campaign.id) >= campaign.dailyLimit) {
      return fim({ ...base, reason: "Limite diário atingido" });
    }
    // Reserva o intervalo da campanha em uma única escrita condicional: passes
    // simultâneos (cron externo, scheduler em processo, retries) perdem a corrida
    // em vez de enviarem a mesma mensagem duas vezes.
    const claimedAt = new Date();
    const [claimed] = await tx
      .update(campaignsTable)
      .set({ lastSentAt: claimedAt })
      .where(
        and(
          eq(campaignsTable.id, campaign.id),
          eq(campaignsTable.status, "ativa"),
          or(
            isNull(campaignsTable.lastSentAt),
            lt(
              campaignsTable.lastSentAt,
              new Date(claimedAt.getTime() - campaign.minIntervalSeconds * 1000),
            ),
          ),
        ),
      )
      .returning({ id: campaignsTable.id });
    if (!claimed) return fim({ ...base, reason: "Aguardando o intervalo mínimo entre mensagens" });

    const [candidate] = await tx
      .select()
      .from(contactsTable)
      .where(and(eq(contactsTable.campaignId, campaign.id), eq(contactsTable.status, "novo")))
      .orderBy(asc(contactsTable.id))
      .limit(1);
    if (!candidate) {
      await liberarReserva(tx, campaign.id, claimedAt, previousLastSentAt);
      return fim({ ...base, reason: "Nenhum contato pendente" });
    }

    // Marca o contato antes do envio para que nenhum outro pass o selecione.
    const [contact] = await tx
      .update(contactsTable)
      .set({ status: "enviado", sentAt: claimedAt })
      .where(and(eq(contactsTable.id, candidate.id), eq(contactsTable.status, "novo")))
      .returning();
    if (!contact) {
      await liberarReserva(tx, campaign.id, claimedAt, previousLastSentAt);
      return fim({ ...base, reason: "Contato já trabalhado por outro disparo" });
    }

    const [optOut] = await tx
      .select({ id: optOutsTable.id })
      .from(optOutsTable)
      .where(eq(optOutsTable.phone, contact.phone))
      .limit(1);
    if (optOut) {
      await tx
        .update(contactsTable)
        .set({ status: "optout", sentAt: null })
        .where(eq(contactsTable.id, contact.id));
      await liberarReserva(tx, campaign.id, claimedAt, previousLastSentAt);
      return fim({ ...base, skipped: 1, remaining: remaining - 1, reason: "Contato na lista de opt-out" });
    }
    return { tipo: "enviar", contact, base, claimedAt };
  });
  if (reserva.tipo === "fim") return reserva.outcome;
  const { contact, base, claimedAt } = reserva;

  const body = `${renderTemplate(campaign.messageTemplate, contact)}\n\nSe não quiser receber mensagens, responda SAIR.`;
  const sent = await sendWhatsApp(contact.phone, body);
  if (!sent.ok) {
    await acesso.run(async (tx) => {
      await tx
        .update(contactsTable)
        .set({ status: "falhou", failureReason: sent.error ?? "Erro desconhecido", sentAt: null })
        .where(eq(contactsTable.id, contact.id));
      await liberarReserva(tx, campaign.id, claimedAt, previousLastSentAt);
    });
    logger.error({ contactId: contact.id, error: sent.error }, "Falha no disparo da campanha");
    return { ...base, skipped: 1, remaining: base.remaining - 1, reason: sent.error ?? null };
  }

  const leadId = await acesso.run(async (tx) => {
    const [lead] = await tx
      .insert(leadsTable)
      .values({
        name: contact.name,
        phone: contact.phone,
        source: `campanha:${campaign.name}`,
        ...(contact.city ? { city: contact.city } : {}),
      })
      .onConflictDoNothing()
      .returning();
    return (
      lead?.id ??
      (
        await tx
          .select({ id: leadsTable.id })
          .from(leadsTable)
          .where(eq(leadsTable.phone, contact.phone))
          .limit(1)
      )[0]?.id
    );
  });

  const conversation = await getOrCreateConversation(acesso, "whatsapp", contact.phone, contact.name);
  if (leadId && !conversation.leadId) {
    await acesso.run((tx) =>
      tx
        .update(conversationsTable)
        .set({ leadId })
        .where(eq(conversationsTable.id, conversation.id)),
    );
  }
  await recordMessage(acesso, conversation.id, "saida", body, {
    fromAgent: true,
    ...(sent.providerMessageId ? { providerMessageId: sent.providerMessageId } : {}),
  });
  if (leadId) {
    await acesso.run(async (tx) => {
      await tx.insert(activitiesTable).values({
        leadId,
        type: "whatsapp",
        content: `Campanha "${campaign.name}" enviada: ${body}`,
      });
      await tx.update(contactsTable).set({ leadId }).where(eq(contactsTable.id, contact.id));
    });
  }

  return { sent: 1, skipped: 0, remaining: base.remaining - 1, reason: null };
}

/** One dispatch pass over every active campaign of the company. */
export async function runCompanyCampaignPass(acesso: Acesso): Promise<void> {
  const campaigns = await acesso.run((tx) =>
    tx.select().from(campaignsTable).where(eq(campaignsTable.status, "ativa")),
  );
  for (const campaign of campaigns) {
    try {
      await dispatchNext(acesso, campaign);
    } catch (error) {
      logger.error(
        { empresaId: acesso.empresaId, campaignId: campaign.id, ...resumoDoErro(error) },
        "Erro no disparo automático",
      );
    }
  }
}

/**
 * One dispatch pass over every active company, each in its own system context. Only the
 * company of the WhatsApp channel sends: the others would use the environment's number.
 */
export async function runCampaignPass(agora: number = Date.now()): Promise<void> {
  const empresas = await plataforma((tx) => tx.select({ id: empresasTable.id }).from(empresasTable));
  for (const empresa of empresas) {
    try {
      // Suspensa ou com a assinatura vencida: os contatos ficam na fila e a campanha segue ativa.
      if (!(await empresaPodeEnviarAutomaticamente(empresa.id, agora))) continue;
      const acesso = acessoSistema(empresa.id);
      if (!(await empresaTemCanal(acesso, "whatsapp"))) {
        logger.warn({ empresaId: empresa.id }, "Empresa sem canal de WhatsApp: campanhas não disparadas");
        continue;
      }
      await runCompanyCampaignPass(acesso);
    } catch (error) {
      logger.error({ empresaId: empresa.id, ...resumoDoErro(error) }, "Erro no disparo automático da empresa");
    }
  }
}

/** Keeps active campaigns flowing without any manual click. */
export function startCampaignScheduler(intervalMs = 30_000): NodeJS.Timeout {
  const timer = setInterval(() => {
    runCampaignPass().catch((error: unknown) => {
      logger.error({ err: error }, "Erro no ciclo de disparo das campanhas");
    });
  }, intervalMs);
  timer.unref();
  return timer;
}
