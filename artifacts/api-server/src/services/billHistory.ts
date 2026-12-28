/**
 * Regra do Marconi (28/12/2026): no WhatsApp da PYX a proposta usa a média da
 * conta nos últimos 12 meses, lida na própria conta (foto ou PDF), e não o valor
 * que o cliente digita. O robô nunca inventa a média: sem o histórico na conta,
 * ele pede a página que tem o histórico; com a média lida, pergunta ao cliente
 * se pode usar esse valor antes de mandar a simulação.
 */
import { formatBRL } from "./pricing.ts";

export interface HistoryEntry {
  /** Mês como ano * 12 + mês, para ordenar. */
  month: number;
  kwh?: number;
  reais?: number;
}

export interface BillReading {
  /** Total a pagar do mês da conta, em reais. */
  total?: number;
  /** Mês de referência da conta (ano * 12 + mês). */
  month?: number;
  /** Consumo do mês da conta, em kWh. */
  currentKwh?: number;
  /** Meses que a conta mostra no histórico de consumo ou de faturas. */
  history: HistoryEntry[];
  /** A conta mostra demanda contratada ou grupo A (média ou alta tensão). */
  groupA?: boolean;
}

export interface AnnualAverage {
  value: number;
  months: number;
}

/** Menos meses que isso não é média anual: o robô pede o histórico. */
export const MIN_HISTORY_MONTHS = 6;
const MAX_MONTHS = 12;
const MIN_AVERAGE = 30;

function positive(value: unknown): number | undefined {
  const number = typeof value === "number" ? value : typeof value === "string" ? Number(value.replace(/\./g, "").replace(",", ".")) : NaN;
  return Number.isFinite(number) && number > 0 ? number : undefined;
}

/** "10/2026" ou "10/26" para ano * 12 + mês. */
export function parseMonth(value: unknown): number | undefined {
  if (typeof value !== "string") return undefined;
  const match = /^\s*(0?[1-9]|1[0-2])\s*\/\s*(\d{2}|\d{4})\s*$/.exec(value);
  if (!match) return undefined;
  const year = match[2].length === 2 ? 2000 + Number(match[2]) : Number(match[2]);
  if (year < 2015 || year > 2100) return undefined;
  return year * 12 + Number(match[1]);
}

/** Valida a leitura que vem do modelo: só fica o que é número e mês de verdade. */
export function parseBillReading(text: string): BillReading | undefined {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!raw || typeof raw !== "object") return undefined;
  const data = raw as Record<string, unknown>;
  const history: HistoryEntry[] = [];
  for (const item of Array.isArray(data["historico"]) ? data["historico"] : []) {
    if (!item || typeof item !== "object") continue;
    const entry = item as Record<string, unknown>;
    const month = parseMonth(entry["mes"]);
    const kwh = positive(entry["kwh"]);
    const reais = positive(entry["reais"]);
    if (month && (kwh || reais)) history.push({ month, ...(kwh ? { kwh } : {}), ...(reais ? { reais } : {}) });
  }
  const total = positive(data["total"]);
  const month = parseMonth(data["mes"]);
  const currentKwh = positive(data["consumoKwh"]);
  return {
    ...(total ? { total } : {}),
    ...(month ? { month } : {}),
    ...(currentKwh ? { currentKwh } : {}),
    history,
    ...(data["grupoA"] === true ? { groupA: true } : {}),
  };
}

/** Junta as leituras de várias fotos ou páginas da mesma conta (a mais nova vale). */
export function mergeReadings(readings: BillReading[]): BillReading {
  const byMonth = new Map<number, HistoryEntry>();
  let latest: BillReading | undefined;
  for (const reading of readings) {
    for (const entry of reading.history) byMonth.set(entry.month, { ...byMonth.get(entry.month), ...entry });
    if (reading.total && (!latest || latest.month === undefined || reading.month === undefined || reading.month >= latest.month)) {
      latest = reading;
    }
  }
  return {
    ...(latest?.total ? { total: latest.total } : {}),
    ...(latest?.month ? { month: latest.month } : {}),
    ...(latest?.currentKwh ? { currentKwh: latest.currentKwh } : {}),
    history: [...byMonth.values()].sort((a, b) => b.month - a.month),
    ...(readings.some((reading) => reading.groupA) ? { groupA: true } : {}),
  };
}

/**
 * Média dos últimos 12 meses em reais. Histórico em reais: média direta. Histórico
 * em kWh: média de kWh vezes o preço por kWh da conta do mês. Sem pelo menos 6
 * meses, ou sem o total e o consumo do mês para converter kWh, não há média.
 */
export function annualAverage(reading: BillReading): AnnualAverage | undefined {
  const entries = new Map(reading.history.map((entry) => [entry.month, { ...entry }]));
  if (reading.month) {
    const own: HistoryEntry = entries.get(reading.month) ?? { month: reading.month };
    if (reading.total && own.reais === undefined) own.reais = reading.total;
    if (reading.currentKwh && own.kwh === undefined) own.kwh = reading.currentKwh;
    entries.set(reading.month, own);
  }
  const recent = [...entries.values()].sort((a, b) => b.month - a.month).slice(0, MAX_MONTHS);
  const inReais = recent.filter((entry) => entry.reais !== undefined);
  if (inReais.length >= MIN_HISTORY_MONTHS) {
    const value = Math.round(inReais.reduce((sum, entry) => sum + (entry.reais ?? 0), 0) / inReais.length);
    return value >= MIN_AVERAGE ? { value, months: inReais.length } : undefined;
  }
  const inKwh = recent.filter((entry) => entry.kwh !== undefined);
  if (inKwh.length >= MIN_HISTORY_MONTHS && reading.total && reading.currentKwh) {
    const averageKwh = inKwh.reduce((sum, entry) => sum + (entry.kwh ?? 0), 0) / inKwh.length;
    const value = Math.round(averageKwh * (reading.total / reading.currentKwh));
    return value >= MIN_AVERAGE ? { value, months: inKwh.length } : undefined;
  }
  return undefined;
}

/** A conta chegou sem o histórico de consumo: o robô pede a página que falta. */
export const HISTORY_ASK_REPLY =
  "Conta recebida, obrigado! Para a sua proposta eu uso a média dos últimos 12 meses, e nesta página não aparece o histórico de consumo. Me manda uma foto da parte da conta com o histórico (costuma ficar no verso, ou em Histórico no app da distribuidora)?";
export const HISTORY_ASK_MARK = "[PEDIU HISTORICO] ";

const AVERAGE_MARK = /^\[CONFIRMA-MEDIA (\d+)\|(\d+)\]\s*/;

export function averageQuestion(average: AnnualAverage): { stored: string; sent: string } {
  const sent = `Recebi, obrigado! Pelo histórico da sua conta, a média dos últimos ${average.months} meses é de ${formatBRL(average.value)} por mês. Posso fazer a sua proposta com esse valor?`;
  return { stored: `[CONFIRMA-MEDIA ${average.value}|${average.months}] ${sent}`, sent };
}

/** A pergunta da média ainda sem resposta (só vale se foi a última fala do robô). */
export function pendingAverage(history: Array<{ role: string; text: string }>): AnnualAverage | undefined {
  for (let i = history.length - 1; i >= 0; i--) {
    if (history[i].role !== "agente") continue;
    const match = AVERAGE_MARK.exec(history[i].text);
    return match ? { value: Number(match[1]), months: Number(match[2]) } : undefined;
  }
  return undefined;
}

/** Sim ou não à pergunta da média; qualquer outra coisa segue com o robô. */
export function averageAnswer(message: string): "yes" | "no" | undefined {
  const text = message.trim();
  if (/\?\s*$/.test(text)) return undefined;
  if (/^(n[ãa]o|nao)(?!\p{L})/iu.test(text)) return "no";
  if (/^(sim|s|pode( ser)?|isso|ok+|claro|certo|confirmo|correto|t[áa] bom|t[áa] certo|beleza|blz|perfeito|fechado|manda)(?!\p{L})/iu.test(text)) return "yes";
  return undefined;
}

/** O cliente disse que a média não confere: o robô pede as contas, sem aceitar só um valor digitado. */
export const AVERAGE_DENIED_REPLY =
  "Sem problema! Para eu acertar a média, me manda as fotos das últimas contas ou a tela de Histórico do app da distribuidora com os últimos 12 meses.";
