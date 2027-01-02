import { partnersForState } from "./partners.ts";

export interface SavingsEstimate {
  discountPercent: number;
  monthly: number;
  annual: number;
}

/** Tabela de desconto pelo CONSUMO da conta (regra do Marconi, 05/12/2026, faixas em kWh/mês).
 * A PYX só divulga contas a partir de 1.000 kWh/mês: 20% até 10.000 kWh/mês onde há Altis.
 * Conta menor não é divulgada; se chegar pela internet ou por âncora, 15% (Conecta em PE, Joá no CE;
 * regra do Marconi, 25/12/2026). Onde só a Joá atende, 15% abaixo de 10.000 kWh/mês e 20% a partir
 * daí (regra do Marconi, 25/12/2026): AL, PA, RN e o Ceará abaixo de 1.000 kWh/mês (15%). Goiás voltou em 31/12/2026 na regra geral: 20% a partir de R$ 450, também acima de 10.000 kWh/mês, sem as faixas de 30%/32%. Só onde há Altis (PE, CE e BA): 30% de 10.000 a 20.000 kWh/mês
 * e 32% acima de 20.000 kWh/mês. Na Bahia só há Altis (a Joá não atende o estado) e a conta
 * mínima é 1.000 kWh/mês (20% ao cliente até 10.000 kWh). Contrato padrão de 1 ano, cancelável com aviso de 90 dias e sem multa. Conta mínima de R$ 450 na venda direta;
 * fora da Bahia, funcionários e clientes de empresas parceiras entram a partir de R$ 350, com 15%.
 * Sem o kWh da fatura, o consumo é estimado pela tarifa do estado (conta ÷ tarifa). */
export const KWH_DISCOUNT_TIERS = [
  { minKwh: 20000, discountPercent: 32 },
  { minKwh: 10000, discountPercent: 30 },
] as const;
export const BASE_DISCOUNT_PERCENT = 20;
/** Goiás (Marconi, 31/12/2026): 20% a partir da conta mínima, em qualquer consumo; sem 30%/32%. */
export const GO_DISCOUNT_PERCENT = 20;
/** Joá, a única usina em AL, PA e RN e a do Ceará abaixo de ALTIS_MIN_KWH: 15%, e 20% a partir de JOA_LARGE_MIN_KWH. */
export const JOA_DISCOUNT_PERCENT = 15;
export const JOA_LARGE_MIN_KWH = 10000;
export const JOA_LARGE_DISCOUNT_PERCENT = 20;
/** A Altis só recebe contas a partir deste consumo, em qualquer estado. Abaixo: Conecta em PE, Joá no CE
 * (PE desde 25/12/2026; antes, a partir de 10.000). */
export const ALTIS_MIN_KWH = 1000;
/** Conta abaixo de ALTIS_MIN_KWH, em qualquer estado atendido fora da Bahia: não é divulgada, mas é atendida. */
export const SMALL_BILL_DISCOUNT_PERCENT = 15;
/** Ceará (regra do Marconi, 07/12/2026): de 5.000 a 10.000 kWh/mês a conta também vai para a Altis,
 * com 25% ao cliente (a PYX fica com 15 pontos). Só no Ceará, onde sobra energia da Altis. */
export const CE_MID_MIN_KWH = 5000;
export const CE_MID_DISCOUNT_PERCENT = 25;
/** Bahia: só Altis, e só a partir deste consumo. */
export const BA_MIN_KWH = 1000;

export const ALTIS_STATES = ["PE", "CE", "BA"] as const;
export const CONECTA_MAX_DISCOUNT = 20;

export const DEFAULT_CONTRACT_YEARS = 1;
export const MIN_BILL = 450;
export const MAX_DISCOUNT_PERCENT = 32;
export const MIN_DISCOUNT_PERCENT = 15;

/** Estados em espera (Marconi, 25/12/2026): sem oferta, desconto nem simulação; só o contato fica registrado. */
export const ON_HOLD_STATES = ["PI"] as const;

export function isOnHold(state?: string | null): boolean {
  return !!state && (ON_HOLD_STATES as readonly string[]).includes(state);
}

export function hasAltis(state?: string | null): boolean {
  return !state || (ALTIS_STATES as readonly string[]).includes(state);
}

export function joaDiscountForKwh(kwh: number): number {
  return kwh >= JOA_LARGE_MIN_KWH ? JOA_LARGE_DISCOUNT_PERCENT : JOA_DISCOUNT_PERCENT;
}

/** Consumo mensal estimado pela conta e pela tarifa do estado (R$/kWh com impostos). */
export function estimatedKwh(averageBill: number, state?: string | null): number {
  return averageBill / tariffForState(state);
}

/** Usa o kWh/mês informado; sem ele, estima pela tarifa. Sem estado, vale a tabela cheia. */
export function discountPercentForBill(averageBill: number, state?: string | null, kwhPerMonth?: number | null): number {
  if (averageBill < MIN_BILL || isOnHold(state)) return 0;
  if (state === "GO") return GO_DISCOUNT_PERCENT;
  const kwh = kwhPerMonth ?? estimatedKwh(averageBill, state);
  if (!hasAltis(state)) return joaDiscountForKwh(kwh);
  if (state === "BA" && kwh < BA_MIN_KWH) return 0;
  const tier = KWH_DISCOUNT_TIERS.find((item) => kwh >= item.minKwh);
  if (tier) return tier.discountPercent;
  if (state === "CE" && kwh >= CE_MID_MIN_KWH) return CE_MID_DISCOUNT_PERCENT;
  if (kwh < ALTIS_MIN_KWH) return SMALL_BILL_DISCOUNT_PERCENT;
  return BASE_DISCOUNT_PERCENT;
}

/** ICMS "por dentro" sobre energia por estado (2026). Nas usinas acima de 1 MW
 * (Altis e Joa) o imposto da parte compensada não é compensável e vem separado
 * na fatura da distribuidora; o desconto contratado é o nominal da tabela. */
export const ICMS_BY_STATE: Record<string, number> = {
  AL: 20.5, BA: 20.5, CE: 20, GO: 19, PA: 19, PE: 20.5, PI: 22.5, RN: 20,
};

/** Teto de desconto por usina: até 20% na Conecta; na Joa, 15% abaixo de 10.000 kWh/mês e
 * 20% a partir daí; a Altis cobre a tabela inteira. */
export function partnerMaxDiscount(partnerName: string | null | undefined, kwhPerMonth: number, state?: string | null): number {
  if (state === "GO") return GO_DISCOUNT_PERCENT;
  if (partnerName === "Conecta Energia") return CONECTA_MAX_DISCOUNT;
  if (partnerName === "Joa Energia") return joaDiscountForKwh(kwhPerMonth);
  return MAX_DISCOUNT_PERCENT;
}

/** Sem estado conhecido, vale a alíquota mais comum da região. */
const DEFAULT_ICMS_PERCENT = 20.5;

/**
 * O desconto incide só sobre a energia compensada. Saem da base a taxa mínima
 * de disponibilidade (30, 50 ou 100 kWh, conforme a ligação), a iluminação pública municipal e os
 * impostos. A bandeira tarifária PERMANECE na base (regra do Marconi, 11/11/2026).
 *
 * Tarifa calibrada em R$ 1,0821/kWh — média real de 9 faturas Neoenergia.
 * NON_ENERGY_SHARE estima IP + impostos para o simulador, que não lê a fatura.
 */
export const ESTIMATED_TARIFF_PER_KWH = 1.0821;
/** Taxa mínima de disponibilidade por ligação, em kWh/mês. */
export const MINIMUM_KWH_BY_CONNECTION = { monofasica: 30, bifasica: 50, trifasica: 100 } as const;
/** Sem a fatura, vale a trifásica: a estimativa nunca promete demais. */
export const DEFAULT_MINIMUM_KWH = MINIMUM_KWH_BY_CONNECTION.trifasica;
export const NON_ENERGY_SHARE = 0.08;

/** Tarifa B3 com impostos por estado (R$/kWh, dez/2026). RN estimado por fatura.
 * GO: Equatorial Goiás ~R$ 1,23/kWh com impostos (nov/2026, REH ANEEL 3.613/2026; ICMS GO 19%). */
export const TARIFF_BY_STATE: Record<string, number> = {
  PE: 1.069, CE: 0.9332, BA: 1.1745, AL: 1.1393, GO: 1.23, PA: 1.3701, PI: 1.38, RN: 1.07,
};

export function tariffForState(state?: string | null): number {
  return (state && TARIFF_BY_STATE[state]) || ESTIMATED_TARIFF_PER_KWH;
}

export function compensatedEnergyValue(
  averageBill: number,
  state?: string | null,
  minimumKwh: number = DEFAULT_MINIMUM_KWH,
): number {
  const naoEnergia = averageBill * NON_ENERGY_SHARE;
  return Math.max(0, averageBill - minimumKwh * tariffForState(state) - naoEnergia);
}

/** ICMS da energia compensada que continua na fatura da distribuidora, por conta do
 * cliente: integral na Altis e na Joa (usinas acima de 1 MW), nenhum na Conecta
 * (regra do Marconi, 25/12/2026). Não recebe desconto. */
export function retainedIcms(averageBill: number, state?: string | null, minimumKwh?: number): number {
  const [partner] = partnersForState(state, averageBill);
  if (partner === "Conecta Energia") return 0;
  const rate = (state && ICMS_BY_STATE[state]) || DEFAULT_ICMS_PERCENT;
  return compensatedEnergyValue(averageBill, state, minimumKwh) * (rate / 100);
}

/** Desconto NOMINAL contratado, sobre a tarifa compensável — é o número que vai
 * no contrato: o da tabela pelo valor da conta, limitado ao teto da usina. */
export function partnerNominalDiscount(
  partnerName: string | null | undefined,
  averageBill: number,
  state?: string | null,
): number {
  return Math.min(discountPercentForBill(averageBill, state), partnerMaxDiscount(partnerName, estimatedKwh(averageBill, state), state));
}

/** Estimativa de economia para um lead, pela tabela do valor da conta. */
export function estimateSavings(averageBill: number, state?: string | null, minimumKwh?: number): SavingsEstimate {
  const discountPercent = discountPercentForBill(averageBill, state);
  const compensated = compensatedEnergyValue(averageBill, state, minimumKwh) - retainedIcms(averageBill, state, minimumKwh);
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
