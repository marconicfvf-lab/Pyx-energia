export interface SavingsEstimate {
  discountPercent: number;
  monthly: number;
  annual: number;
}

/** Faixas de desconto por tempo de contrato, em anos (regra do Marconi,
 * 30/11/2026): quanto mais longo o contrato, maior o desconto. */
export const CONTRACT_DISCOUNT_TIERS = [
  { minYears: 4, discountPercent: 40 },
  { minYears: 3, discountPercent: 35 },
  { minYears: 2, discountPercent: 30 },
  { minYears: 1, discountPercent: 25 },
] as const;

export const MAX_DISCOUNT_PERCENT = 40;
export const MIN_DISCOUNT_PERCENT = 25;

export function discountPercentForYears(contractYears: number): number {
  const tier = CONTRACT_DISCOUNT_TIERS.find((item) => contractYears >= item.minYears);
  return tier ? tier.discountPercent : MIN_DISCOUNT_PERCENT;
}

/** ICMS "por dentro" sobre energia por estado (2026). Usinas acima de 1 MW não
 * têm isenção na compensação: o imposto embutido segue devido e sai do desconto. */
export const ICMS_BY_STATE: Record<string, number> = {
  AL: 20.5, BA: 20.5, CE: 20, GO: 19, PA: 19, PE: 20.5, PI: 18, RN: 20, SE: 20,
};

/** Regra do Marconi (30/11/2026): em Pernambuco e no Pará as usinas parceiras têm até
 * 1 MW, então o desconto é cheio — 20% sem fidelidade e 25% com fidelidade,
 * independente do prazo. Nos demais estados as usinas são maiores que 1 MW e o
 * ICMS do estado sai do desconto nominal do tempo de contrato. */
/** Estados onde a única parceira é a Joa: o produto é 20% sem fidelidade /
 * 25% com fidelidade, nominal menos ICMS. A tabela por prazo (até 40%) só existe
 * onde a Altis opera (PE/BA/CE/RN); em PE o padrão é a Conecta, isenta de ICMS. */
export const JOA_ONLY_STATES = new Set(["AL", "SE", "PI", "GO", "PA"]);

export function effectiveDiscountPercent(
  contractYears: number,
  state: string | null | undefined,
  withFidelity = true,
): number {
  const fid = withFidelity && contractYears >= 1;
  const round1 = (v: number) => Math.max(0, Math.round(v * 10) / 10);
  const icms = (state ? ICMS_BY_STATE[state] : undefined) ?? 20.5;
  if (state === "PE") return fid ? 25 : 20;
  if (state && JOA_ONLY_STATES.has(state)) return round1((fid ? 25 : 20) - icms);
  const nominal = discountPercentForYears(contractYears);
  return round1(nominal - icms);
}

/**
 * O desconto incide só sobre a energia compensada. Saem da base a taxa mínima
 * de disponibilidade (trifásica, 100 kWh), a iluminação pública municipal e os
 * impostos. A bandeira tarifária PERMANECE na base (regra do Marconi, 11/11/2026).
 *
 * Tarifa calibrada em R$ 1,0821/kWh — média real de 9 faturas Neoenergia.
 * NON_ENERGY_SHARE estima IP + impostos para o simulador, que não lê a fatura.
 */
export const ESTIMATED_TARIFF_PER_KWH = 1.0821;
export const DEFAULT_MINIMUM_KWH = 100;
export const NON_ENERGY_SHARE = 0.08;

export function compensatedEnergyValue(averageBill: number): number {
  const naoEnergia = averageBill * NON_ENERGY_SHARE;
  return Math.max(0, averageBill - DEFAULT_MINIMUM_KWH * ESTIMATED_TARIFF_PER_KWH - naoEnergia);
}

/** Single source of truth for the discount offered to a lead. Without a
 * contract length the estimate stays conservative: one year, 25%. */
/** Desconto por usina parceira (regra do Marconi, 30/11/2026):
 * Conecta (só PE): 20% sem fidelidade / 25% com — única sem ICMS na conta do associado.
 * Joa: 20/25% nominal, menos o ICMS do estado.
 * Altis: tabela por prazo (25-40%) nominal, menos o ICMS do estado. */
/** Desconto NOMINAL contratado, aplicado sobre a tarifa compensável — é o número
 * que vai no contrato. Nas usinas acima de 1 MW (Joa/Altis) o ICMS não é compensável
 * e vem como linha separada na fatura da distribuidora; a Conecta é a única isenta. */
export function partnerNominalDiscount(
  partnerName: string | null | undefined,
  contractYears: number,
  state: string | null | undefined,
  withFidelity = true,
): number {
  if (partnerName === "Conecta Energia" || partnerName === "Joa Energia") {
    return withFidelity && contractYears >= 1 ? 25 : 20;
  }
  if (partnerName === "Altis Energia") return contractYears < 1 ? 20 : discountPercentForYears(contractYears);
  if (state === "PE") return withFidelity && contractYears >= 1 ? 25 : 20;
  return discountPercentForYears(contractYears);
}

export function partnerDiscountPercent(
  partnerName: string | null | undefined,
  contractYears: number,
  state: string | null | undefined,
  withFidelity = true,
): number {
  const icms = (state ? ICMS_BY_STATE[state] : undefined) ?? 20.5;
  const round1 = (v: number) => Math.max(0, Math.round(v * 10) / 10);
  if (partnerName === "Conecta Energia") return withFidelity && contractYears >= 1 ? 25 : 20;
  if (partnerName === "Joa Energia") return round1((withFidelity && contractYears >= 1 ? 25 : 20) - icms);
  if (partnerName === "Altis Energia") return round1(discountPercentForYears(contractYears) - icms);
  return effectiveDiscountPercent(contractYears, state, withFidelity);
}

export function estimateSavings(
  averageBill: number,
  contractYears = 1,
  state?: string | null,
  withFidelity = true,
): SavingsEstimate {
  const discountPercent = effectiveDiscountPercent(contractYears, state, withFidelity);
  const compensated = compensatedEnergyValue(averageBill);
  const monthly = Math.round(compensated * (discountPercent / 100) * 100) / 100;
  return { discountPercent, monthly, annual: Math.round(monthly * 12 * 100) / 100 };
}

export function formatBRL(value: number): string {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
    maximumFractionDigits: 0,
  }).format(value);
}

/**
 * Picks the number that reads like money. Counting numbers ("3 lojas") are
 * never bills, so a number explicitly marked as currency — "R$" right before
 * or "mil"/"reais" right after — wins over a bare earlier number.
 */
export function parseBillAmount(text: string): number | null {
  // Some people type thousands with spaces ("R$ 50 000"); glue the groups
  // back before scanning, but only when they really look like thousands.
  const glued = text.replace(/(?<!\d)(\d{1,3})\s(\d{3})(?!\d)/g, "$1$2");
  const tokenRe = /(\d{1,3}(?:\.\d{3})+|\d+)(,\d{1,2})?/g;
  let firstValue: number | null = null;
  let match: RegExpExecArray | null;
  while ((match = tokenRe.exec(glued)) !== null) {
    const integerPart = match[1].replace(/\./g, "");
    const decimals = (match[2] ?? ",0").slice(1);
    let value = Number(`${integerPart}.${decimals}`);
    if (!Number.isFinite(value) || value <= 0) continue;
    const end = match.index + match[0].length;
    const after = glued.slice(end, end + 8);
    const before = glued.slice(Math.max(0, match.index - 5), match.index);
    const milAfter = /^\s*mil\b/i.test(after);
    if (milAfter && value < 100) value *= 1000;
    if (firstValue === null) firstValue = value;
    if (/R\$\s*$/.test(before) || milAfter || /^\s*reais\b/i.test(after)) {
      return value;
    }
  }
  return firstValue;
}
