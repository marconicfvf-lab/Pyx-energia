export interface SavingsEstimate {
  discountPercent: number;
  monthly: number;
  annual: number;
}

/** Tabela de desconto pelo valor da conta (regra do Marconi, 05/12/2026).
 * 20% de R$ 450 a R$ 10 mil em todos os estados (Joá e Conecta); 30% e 32%
 * acima de R$ 10 mil só onde há Altis (PE, CE e BA). Contrato padrão de 2 anos.
 * Conta mínima de R$ 450 na venda direta; funcionários e clientes de empresas
 * parceiras entram a partir de R$ 350, com 15%. */
export const BILL_DISCOUNT_TIERS = [
  { minBill: 20000, discountPercent: 32 },
  { minBill: 10000, discountPercent: 30 },
  { minBill: 450, discountPercent: 20 },
] as const;

export const ALTIS_STATES = ["PE", "CE", "BA"] as const;
export const JOA_CONECTA_MAX_DISCOUNT = 20;

export const DEFAULT_CONTRACT_YEARS = 2;
export const MIN_BILL = 450;
/** Consumo mínimo por estado (regra do Marconi, 05/12/2026): na Bahia a usina só
 * aceita contas a partir de 1.000 kWh por mês. */
export const MIN_KWH_BY_STATE: Record<string, number> = { BA: 1000 };

/** Conta mínima em reais no estado: o maior entre R$ 450 e o consumo mínimo × tarifa. */
export function minBillForState(state?: string | null): number {
  const kwh = state ? MIN_KWH_BY_STATE[state] : undefined;
  return kwh ? Math.max(MIN_BILL, Math.round(kwh * tariffForState(state))) : MIN_BILL;
}
export const MAX_DISCOUNT_PERCENT = 32;
export const MIN_DISCOUNT_PERCENT = 20;

export function hasAltis(state?: string | null): boolean {
  return !state || (ALTIS_STATES as readonly string[]).includes(state);
}

/** Sem estado informado, vale a tabela cheia. */
export function discountPercentForBill(averageBill: number, state?: string | null): number {
  if (averageBill < minBillForState(state)) return 0;
  const tier = BILL_DISCOUNT_TIERS.find((item) => averageBill >= item.minBill);
  if (!tier) return 0;
  return hasAltis(state) ? tier.discountPercent : Math.min(tier.discountPercent, JOA_CONECTA_MAX_DISCOUNT);
}

/** ICMS "por dentro" sobre energia por estado (2026). Nas usinas acima de 1 MW
 * (Altis e Joa) o imposto da parte compensada não é compensável e vem separado
 * na fatura da distribuidora; o desconto contratado é o nominal da tabela. */
export const ICMS_BY_STATE: Record<string, number> = {
  AL: 20.5, BA: 20.5, CE: 20, PA: 19, PE: 20.5, PI: 22.5, RN: 20,
};

/** Teto de desconto por usina: Conecta e Joa dão margem de 30% e o cliente fica
 * em 20% (a PYX fica com 10 pontos); a Altis dá 40% e cobre a tabela inteira. */
export function partnerMaxDiscount(partnerName: string | null | undefined): number {
  if (partnerName === "Conecta Energia" || partnerName === "Joa Energia") return JOA_CONECTA_MAX_DISCOUNT;
  return MAX_DISCOUNT_PERCENT;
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

/** Tarifa B3 com impostos por estado (R$/kWh, dez/2026). RN estimado por fatura. */
export const TARIFF_BY_STATE: Record<string, number> = {
  PE: 1.069, CE: 0.9332, BA: 1.1745, AL: 1.1393, PA: 1.3701, PI: 1.38, RN: 1.07,
};

export function tariffForState(state?: string | null): number {
  return (state && TARIFF_BY_STATE[state]) || ESTIMATED_TARIFF_PER_KWH;
}

export function compensatedEnergyValue(averageBill: number, state?: string | null): number {
  const naoEnergia = averageBill * NON_ENERGY_SHARE;
  return Math.max(0, averageBill - DEFAULT_MINIMUM_KWH * tariffForState(state) - naoEnergia);
}

/** Desconto NOMINAL contratado, sobre a tarifa compensável — é o número que vai
 * no contrato: o da tabela pelo valor da conta, limitado ao teto da usina. */
export function partnerNominalDiscount(
  partnerName: string | null | undefined,
  averageBill: number,
  state?: string | null,
): number {
  return Math.min(discountPercentForBill(averageBill, state), partnerMaxDiscount(partnerName));
}

/** Estimativa de economia para um lead, pela tabela do valor da conta. */
export function estimateSavings(averageBill: number, state?: string | null): SavingsEstimate {
  const discountPercent = discountPercentForBill(averageBill, state);
  const compensated = compensatedEnergyValue(averageBill, state);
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
