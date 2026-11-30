export interface SavingsEstimate {
  discountPercent: number;
  monthly: number;
  annual: number;
}

/** Faixas de desconto por valor médio da conta (baixa tensão). */
export const DISCOUNT_TIERS = [
  { maxBill: 3000, discountPercent: 20 },
  { maxBill: 5000, discountPercent: 30 },
  { maxBill: 10000, discountPercent: 35 },
  { maxBill: Number.POSITIVE_INFINITY, discountPercent: 40 },
] as const;

export const MAX_DISCOUNT_PERCENT = 40;

export function discountPercentFor(averageBill: number): number {
  const tier = DISCOUNT_TIERS.find((item) => averageBill <= item.maxBill);
  return tier ? tier.discountPercent : MAX_DISCOUNT_PERCENT;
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

/** Single source of truth for the discount offered to a lead. */
export function estimateSavings(averageBill: number): SavingsEstimate {
  const discountPercent = discountPercentFor(averageBill);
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
