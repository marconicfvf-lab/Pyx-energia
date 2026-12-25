import { randomInt } from "node:crypto";

/** Regras do Agente PYX: 20% do que a PYX recebe do cliente, por até 24 meses pagos. */
export const AGENT_COMMISSION_PERCENT = 20;
export const AGENT_MAX_MONTHS = 24;

// Só consoantes: não forma palavras e, sem números, o robô do WhatsApp não
// confunde o código com o valor da conta ou com um telefone.
const CODE_ALPHABET = "BCDFGHJKMNPQRSTVWXYZ";
const CODE_LENGTH = 6;
const CODE_PATTERN = new RegExp(`^[${CODE_ALPHABET}]{${CODE_LENGTH}}$`);

export function generateAgentCode(): string {
  return Array.from({ length: CODE_LENGTH }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join("");
}

export function normalizeAgentCode(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const code = raw.trim().toUpperCase();
  return CODE_PATTERN.test(code) ? code : null;
}

/** O site acrescenta "Código do agente: XXXXXX" à mensagem do WhatsApp. */
export function agentCodeFromText(text: string): string | null {
  const match = text.match(/c[óo]digo do agente:\s*([a-z0-9]+)/i);
  return normalizeAgentCode(match?.[1]);
}

/**
 * Vale o primeiro cadastro. Um código só liga sozinho um cliente recém-criado:
 * se ligasse também quem já existe, bastaria enviar telefones pelo formulário
 * público para tomar clientes da PYX ou de outro agente.
 */
export function canLinkAutomatically(input: { isNewLead: boolean; source: string }): boolean {
  return input.isNewLead && !input.source.startsWith("parceiros:");
}

export function commissionCents(receivedCents: number): number {
  return Math.round((receivedCents * AGENT_COMMISSION_PERCENT) / 100);
}

/** AAAA-MM-DD que existe no calendário. */
export function isRealDate(day: string): boolean {
  const parsed = new Date(`${day}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === day;
}

/** Pix até o dia 15 do mês seguinte ao pagamento do cliente (datas AAAA-MM-DD). */
export function payCommissionBy(clientPaidOn: string): string {
  const [year, month] = clientPaidOn.split("-").map(Number) as [number, number];
  return month === 12 ? `${year + 1}-01-15` : `${year}-${String(month + 1).padStart(2, "0")}-15`;
}

/** O agente reconhece o cliente sem receber o nome completo (LGPD). */
export function statementClientName(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const [first] = parts;
  if (!first || name.trim() === "Contato sem nome" || /\d{4}/.test(name)) return "Cliente";
  const last = parts.length > 1 ? parts[parts.length - 1] : undefined;
  return last ? `${first} ${last[0]!.toUpperCase()}.` : first;
}

export function buildAgentStatement(input: {
  agent: { name: string; code: string };
  clients: { id: number; name: string; linkedAt: Date }[];
  commissions: {
    agentClientId: number;
    referenceMonth: string;
    commissionCents: number;
    clientPaidOn: string;
    paidOn: string | null;
  }[];
}) {
  const names = new Map(input.clients.map((client) => [client.id, statementClientName(client.name)]));
  const total = (paid: boolean) =>
    input.commissions
      .filter((item) => (item.paidOn !== null) === paid)
      .reduce((sum, item) => sum + item.commissionCents, 0);
  return {
    agentName: input.agent.name,
    code: input.agent.code,
    paidCents: total(true),
    pendingCents: total(false),
    clients: input.clients.map((client) => ({
      name: names.get(client.id)!,
      linkedAt: client.linkedAt,
      months: input.commissions.filter((item) => item.agentClientId === client.id).length,
      maxMonths: AGENT_MAX_MONTHS,
    })),
    entries: [...input.commissions]
      .sort((a, b) => b.referenceMonth.localeCompare(a.referenceMonth))
      .map((item) => ({
        client: names.get(item.agentClientId) ?? "Cliente",
        referenceMonth: item.referenceMonth,
        commissionCents: item.commissionCents,
        payBy: payCommissionBy(item.clientPaidOn),
        paidOn: item.paidOn,
      })),
  };
}
