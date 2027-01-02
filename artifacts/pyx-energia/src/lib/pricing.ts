/**
 * Faixas de desconto para contas de baixa tensão. Mantém a mesma regra do
 * backend (artifacts/api-server/src/services/pricing.ts).
 *
 * REGRA DE BASE (definida pelo Marconi em 11/11/2026):
 * o desconto NÃO incide sobre a fatura cheia. Saem da base:
 *   - taxa mínima de disponibilidade (30/50/100 kWh por fase)
 *   - iluminação pública municipal
 *   - impostos (ICMS/PIS/COFINS destacados na fatura)
 * A BANDEIRA TARIFÁRIA PERMANECE na base — ela é energia, não tributo.
 */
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

/** Estados com usina da Altis, os únicos com 30% e 32%. */
export const ALTIS_STATES = ["PE", "CE", "BA"] as const;

export const MIN_BILL = 450;
export const PARTNER_MIN_BILL = 350;
export const PARTNER_DISCOUNT_PERCENT = 15;
export const MAX_DISCOUNT_PERCENT = 32;
export const MIN_DISCOUNT_PERCENT = 15;

/** Conta mínima em reais no estado: na Bahia, 1.000 kWh/mês pela tarifa da Coelba; nos demais, R$ 450. */
export function minBillForState(state?: string | null): number {
  return state === "BA" ? Math.max(MIN_BILL, Math.ceil(BA_MIN_KWH * tariffForState("BA"))) : MIN_BILL;
}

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

/** Desconto nominal sobre a energia compensada. Abaixo da conta mínima, 0.
 * Usa o kWh/mês informado; sem ele, estima pela tarifa. Sem estado, vale a tabela cheia. */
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

/** ICMS "por dentro" sobre energia por estado (2026). Nas usinas acima de 1 MW o
 * imposto da parte compensada não é compensável e aparece separado na fatura da
 * distribuidora; o site mostra o desconto nominal e avisa. */
export const ICMS_BY_STATE: Record<string, number> = {
  AL: 20.5, BA: 20.5, CE: 20, GO: 19, PA: 19, PE: 20.5, PI: 22.5, RN: 20,
};

/** Sem estado conhecido, vale a alíquota mais comum da região. */
const DEFAULT_ICMS_PERCENT = 20.5;

/**
 * Tarifa de referência quando não há fatura para ler.
 * Calibrada em R$ 1,0821/kWh — média real medida em 9 faturas Neoenergia (out/2026).
 */
export const ESTIMATED_TARIFF_PER_KWH = 1.0821;

/** Tarifa B3 com impostos por estado (R$/kWh, dez/2026): tarifa ANEEL vigente
 * com ICMS do estado e PIS/COFINS de 6%. RN estimado por fatura da Cosern.
 * GO: Equatorial Goiás ~R$ 1,23/kWh com impostos (nov/2026, REH ANEEL 3.613/2026; ICMS GO 19%). */
export const TARIFF_BY_STATE: Record<string, number> = {
  PE: 1.069, CE: 0.9332, BA: 1.1745, AL: 1.1393, GO: 1.23, PA: 1.3701, PI: 1.38, RN: 1.07,
};

export function tariffForState(state?: string | null): number {
  return (state && TARIFF_BY_STATE[state]) || ESTIMATED_TARIFF_PER_KWH;
}

/**
 * Parcela da fatura que NÃO é energia e portanto não recebe desconto.
 * Iluminação pública: 11% a 16% da fatura nas 9 faturas medidas (média 15,5%
 * nas contas pequenas; 5,4% na Unimed Madalena). Usamos 8% como estimativa
 * conservadora para contas médias e grandes, onde o peso do IP cai.
 */
export const NON_ENERGY_SHARE = 0.08; // somente iluminação pública: os impostos ficam na base (regra do Marconi, 30/11/2026)

export const MINIMUM_KWH_BY_CONNECTION = {
  monofasica: 30,
  bifasica: 50,
  trifasica: 100,
} as const;

export type ConnectionType = keyof typeof MINIMUM_KWH_BY_CONNECTION;

export const DEFAULT_CONNECTION: ConnectionType = "trifasica";

export function availabilityCost(
  connection: ConnectionType = DEFAULT_CONNECTION,
  state?: string | null,
): number {
  return MINIMUM_KWH_BY_CONNECTION[connection] * tariffForState(state);
}

/**
 * Energia compensada = fatura − taxa mínima − iluminação pública − impostos.
 * O IP e os impostos entram como estimativa percentual (NON_ENERGY_SHARE),
 * porque o simulador não tem a fatura em mãos.
 */
export function compensatedEnergyValue(
  averageBill: number,
  connection: ConnectionType = DEFAULT_CONNECTION,
  state?: string | null,
): number {
  const naoEnergia = averageBill * NON_ENERGY_SHARE;
  return Math.max(0, averageBill - availabilityCost(connection, state) - naoEnergia);
}

/** ICMS da energia compensada que continua na fatura, por conta do cliente: integral na
 * Altis e na Joa em qualquer estado, nenhum na Conecta, que só atende Pernambuco abaixo
 * de 1.000 kWh/mês (regra do Marconi, 25/12/2026). Não recebe desconto. */
export function retainedIcms(
  averageBill: number,
  connection: ConnectionType = DEFAULT_CONNECTION,
  state?: string | null,
): number {
  if (state === "PE" && estimatedKwh(averageBill, state) < ALTIS_MIN_KWH) return 0;
  const rate = (state && ICMS_BY_STATE[state]) || DEFAULT_ICMS_PERCENT;
  return compensatedEnergyValue(averageBill, connection, state) * (rate / 100);
}

export function estimateMonthlySavings(
  averageBill: number,
  connection: ConnectionType = DEFAULT_CONNECTION,
  state?: string | null,
): number {
  return (
    (compensatedEnergyValue(averageBill, connection, state) - retainedIcms(averageBill, connection, state)) *
    (discountPercentForBill(averageBill, state) / 100)
  );
}

/** Same whole-real formatting used by the home simulator. */
export function formatCurrency(value: number): string {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
    maximumFractionDigits: 0,
  }).format(value);
}

/** Typed or pasted bill text: "14000", "14.000" and "R$ 2.500" all become a number. */
export const MAX_TYPED_BILL = 1_000_000;

export function parseBillInput(raw: string): number {
  const digits = raw.replace(/\D/g, "");
  if (!digits) return 0;
  return Math.min(Number(digits), MAX_TYPED_BILL);
}

/**
 * One quote for the simulator. Monthly and annual savings are the same
 * estimate: annual is exactly monthly × 12, so the two figures cannot drift.
 */
export function quoteSavings(
  averageBill: number,
  connection: ConnectionType = DEFAULT_CONNECTION,
  state?: string | null,
) {
  const monthly = estimateMonthlySavings(averageBill, connection, state);
  return {
    discountPercent: discountPercentForBill(averageBill, state),
    compensatedEnergy: compensatedEnergyValue(averageBill, connection, state),
    retainedIcms: retainedIcms(averageBill, connection, state),
    minimumCharge: availabilityCost(connection, state),
    tariff: tariffForState(state),
    monthly,
    annual: monthly * 12,
  };
}
