import { formatBRL, MINIMUM_KWH_BY_CONNECTION, parseBillAmount } from "./pricing.ts";
import { stripPhones } from "./phone.ts";

const MONEY = String.raw`(\d{1,3}(?:\.\d{3})+,\d{2}|\d+,\d{2})(?!\d)`;
const TOTAL_LABELS = [
  new RegExp(String.raw`total\s+a\s+pagar[\s:R$]{0,12}${MONEY}`, "gi"),
  new RegExp(String.raw`valor\s+(?:total\s+)?(?:a\s+pagar|do\s+documento|da\s+fatura)[\s:R$]{0,12}${MONEY}`, "gi"),
  new RegExp(String.raw`(?:^|\n)\s*total[\s:R$]{0,12}${MONEY}`, "gi"),
];
/** One month is never exactly the average, so small differences do not matter. */
const TOLERANCE = 0.1;
const MIN_TOTAL = 30;

/**
 * Total printed on the bill, in whole reais. Undefined when the PDF does not
 * say it clearly (no label, or the same label with different values): the bot
 * then goes on with what the customer said instead of guessing.
 */
export function readBillTotal(text: string): number | undefined {
  for (const label of TOTAL_LABELS) {
    const values = new Set(
      [...text.matchAll(label)].map((match) => Number(match[1].replace(/\./g, "").replace(",", "."))),
    );
    if (values.size > 1) return undefined;
    const [total] = values;
    if (total !== undefined) return total >= MIN_TOTAL ? Math.round(total) : undefined;
  }
  return undefined;
}

/** Minimum fee in kWh of the connection printed on the bill. A bill that names
 * more than one connection (a price legend, for instance) does not settle it. */
export function readMinimumKwh(text: string): number | undefined {
  const labeled = /(?:fornecimento|liga[çc][ãa]o)\s*:?[^\n]{0,40}?\b(mono|bi|tri)f[áa]sic[oa]/i.exec(text);
  const found = labeled
    ? [labeled[1]]
    : [...text.matchAll(/\b(mono|bi|tri)f[áa]sic[oa]/gi)].map((match) => match[1]);
  const kinds = new Set(found.map((kind) => kind.toLowerCase()));
  if (kinds.size !== 1) return undefined;
  const [kind] = kinds;
  return MINIMUM_KWH_BY_CONNECTION[`${kind}fasica` as keyof typeof MINIMUM_KWH_BY_CONNECTION];
}

/** Reference month as year * 12 + month, so bills can be put in order. */
export function readBillMonth(text: string): number | undefined {
  const match = /(?:m[êe]s\s*\/\s*ano|m[êe]s\s+(?:de\s+)?refer[êe]ncia|refer[êe]ncia)[\s:]{0,6}(0?[1-9]|1[0-2])\/(20\d\d)/i.exec(text);
  return match ? Number(match[2]) * 12 + Number(match[1]) : undefined;
}

export interface BillFacts {
  total?: number;
  minimumKwh?: number;
  month?: number;
}

export function readBill(text: string): BillFacts {
  return { total: readBillTotal(text), minimumKwh: readMinimumKwh(text), month: readBillMonth(text) };
}

/** Most recent bill with a readable total. `bills` come in arrival order; the
 * reference month decides, and the last to arrive wins when it is not known. */
export function latestBill(bills: BillFacts[]): BillFacts | undefined {
  let latest: BillFacts | undefined;
  for (const bill of bills) {
    if (bill.total === undefined) continue;
    if (!latest || latest.month === undefined || bill.month === undefined || bill.month >= latest.month) latest = bill;
  }
  return latest;
}

export function billDiffers(total: number, informed: number): boolean {
  return Math.abs(total - informed) > informed * TOLERANCE;
}

const MARKER = /^\[CONFIRMA-VALOR (\d+)\|(\d+)\]\s*/;

export interface PendingBill {
  total: number;
  informed: number;
  /** The question was the last thing the bot said, so a bare "sim" answers it. */
  justAsked: boolean;
}

export function billQuestion(total: number, informed: number): { stored: string; sent: string } {
  const sent = `Fatura recebida, obrigado! Vi que o total dela é ${formatBRL(total)}, mas você tinha me falado em ${formatBRL(informed)} por mês. Posso fazer a simulação com o valor da fatura? Se preferir a sua média de ${formatBRL(informed)}, é só responder "média".`;
  return { stored: `[CONFIRMA-VALOR ${total}|${informed}] ${sent}`, sent };
}

/** The value question still waiting for an answer: none once a simulation went out after it. */
export function pendingBill(history: Array<{ role: string; text: string }>): PendingBill | undefined {
  const fromBot = history.filter((turn) => turn.role === "agente");
  for (let i = fromBot.length - 1; i >= 0; i--) {
    const text = fromBot[i].text;
    if (text.includes("[PDF] Simulação")) return undefined;
    const match = MARKER.exec(text);
    if (match) {
      return { total: Number(match[1]), informed: Number(match[2]), justAsked: i === fromBot.length - 1 };
    }
  }
  return undefined;
}

/** Bill value the customer chose, or undefined when the message does not settle it. */
export function chosenBill(message: string, pending: PendingBill): number | undefined {
  const text = message.trim();
  if (/\?\s*$/.test(text)) return undefined;
  const wantsAverage = /(^|[^\p{L}])m[ée]dia(?!\p{L})/iu.test(text);
  const wantsBill = /(^|[^\p{L}])(fatura|total)(?!\p{L})/iu.test(text);
  const denies = /^(n[ãa]o|nao)(?!\p{L})/iu.test(text);
  const typed = parseBillAmount(stripPhones(text.replace(/\d+(?:[.,]\d+)?\s*%/g, " ")));
  if (pending.justAsked && typed && typed >= MIN_TOTAL) return Math.round(typed);
  if (wantsAverage !== wantsBill && text.length <= 80) {
    if (wantsAverage) return pending.informed;
    if (!denies) return pending.total;
  }
  if (!pending.justAsked) return undefined;
  if (denies) return text.length <= 5 ? pending.informed : undefined;
  if (/^(sim|s|pode( ser)?|isso|ok+|claro|certo|confirmo|aprovo|aprovado|aceito|concordo|correto|t[áa] bom|beleza|blz)(?!\p{L})/iu.test(text)) {
    return pending.total;
  }
  return undefined;
}
