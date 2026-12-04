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
/**
 * Tabela de desconto pelo valor da conta (regra do Marconi, 04/12/2026), que
 * substitui a tabela por tempo de contrato. Quanto maior a conta, maior o
 * desconto. Contrato padrão de 2 anos, sem planos de fidelidade.
 * Conta mínima de R$ 450 na venda direta; funcionários e clientes de empresas
 * parceiras entram a partir de R$ 350, com 15%.
 */
export const BILL_DISCOUNT_TIERS = [
  { minBill: 20000, discountPercent: 35 },
  { minBill: 10000, discountPercent: 30 },
  { minBill: 3000, discountPercent: 25 },
  { minBill: 450, discountPercent: 20 },
] as const;

export const MIN_BILL = 450;
export const PARTNER_MIN_BILL = 350;
export const PARTNER_DISCOUNT_PERCENT = 15;
export const MAX_DISCOUNT_PERCENT = 35;
export const MIN_DISCOUNT_PERCENT = 20;

/** Desconto nominal sobre a energia compensada. Abaixo da conta mínima, 0. */
export function discountPercentForBill(averageBill: number): number {
  const tier = BILL_DISCOUNT_TIERS.find((item) => averageBill >= item.minBill);
  return tier ? tier.discountPercent : 0;
}

/** ICMS "por dentro" sobre energia por estado (2026). Nas usinas acima de 1 MW o
 * imposto da parte compensada não é compensável e aparece separado na fatura da
 * distribuidora; o site mostra o desconto nominal e avisa. */
export const ICMS_BY_STATE: Record<string, number> = {
  AL: 20.5, BA: 20.5, CE: 20, PA: 19, PE: 20.5, PI: 18, RN: 20,
};

/**
 * Tarifa de referência quando não há fatura para ler.
 * Calibrada em R$ 1,0821/kWh — média real medida em 9 faturas Neoenergia (out/2026).
 */
export const ESTIMATED_TARIFF_PER_KWH = 1.0821;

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

export function availabilityCost(connection: ConnectionType = DEFAULT_CONNECTION): number {
  return MINIMUM_KWH_BY_CONNECTION[connection] * ESTIMATED_TARIFF_PER_KWH;
}

/**
 * Energia compensada = fatura − taxa mínima − iluminação pública − impostos.
 * O IP e os impostos entram como estimativa percentual (NON_ENERGY_SHARE),
 * porque o simulador não tem a fatura em mãos.
 */
export function compensatedEnergyValue(
  averageBill: number,
  connection: ConnectionType = DEFAULT_CONNECTION,
): number {
  const naoEnergia = averageBill * NON_ENERGY_SHARE;
  return Math.max(0, averageBill - availabilityCost(connection) - naoEnergia);
}

export function estimateMonthlySavings(
  averageBill: number,
  connection: ConnectionType = DEFAULT_CONNECTION,
): number {
  return compensatedEnergyValue(averageBill, connection) * (discountPercentForBill(averageBill) / 100);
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
) {
  const monthly = estimateMonthlySavings(averageBill, connection);
  return {
    discountPercent: discountPercentForBill(averageBill),
    compensatedEnergy: compensatedEnergyValue(averageBill, connection),
    minimumCharge: availabilityCost(connection),
    monthly,
    annual: monthly * 12,
  };
}
