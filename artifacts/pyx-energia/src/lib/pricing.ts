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
 * Faixas de desconto por tempo de contrato, em anos (regra do Marconi,
 * 30/11/2026): o cliente escolhe quanto tempo de contrato prefere e o
 * desconto cresce com o prazo. O valor da conta não muda o percentual.
 */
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
  AL: 20.5, BA: 20.5, CE: 20, GO: 19, PA: 19, PE: 20.5, PI: 18, RN: 20,
};

/** Regra do Marconi (30/11/2026): em Pernambuco e no Pará as usinas parceiras têm até
 * 1 MW, então o desconto é cheio — 20% sem fidelidade e 25% com fidelidade,
 * independente do prazo. Nos demais estados as usinas são maiores que 1 MW e o
 * ICMS do estado sai do desconto nominal do tempo de contrato. */
/** Estados onde a única parceira é a Joa: o produto é 20% sem fidelidade /
 * 25% com fidelidade, nominal menos ICMS. A tabela por prazo (até 40%) só existe
 * onde a Altis opera (PE/BA/CE/RN); em PE o padrão é a Conecta, isenta de ICMS. */
export const JOA_ONLY_STATES = new Set(["AL", "PI", "GO", "PA"]);

/** Estados em que o plano é só "sem fidelidade" (20%) ou "com fidelidade" (25%). */
export function hasFidelityPlans(state: string | null | undefined): boolean {
  return state === "PE" || (!!state && JOA_ONLY_STATES.has(state));
}

/**
 * Escolha com que o simulador abre (regra do Marconi, 02/12/2026): onde existe
 * "sem fidelidade", o site abre nela — 20% — e só mostra 25% quando a pessoa
 * escolhe a fidelidade. Na tabela por prazo não existe zero: abre em 1 ano.
 */
export function initialContractYears(state: string | null | undefined): number {
  return hasFidelityPlans(state) ? 0 : 1;
}

/** Escolha do plano depois de trocar o estado no simulador. */
export function contractYearsOnStateChange(
  previousState: string | null | undefined,
  nextState: string | null | undefined,
  current: number,
): number {
  if (hasFidelityPlans(nextState)) {
    if (!hasFidelityPlans(previousState)) return 0;
    return current >= 1 ? 1 : 0;
  }
  return current === 0 ? 1 : current;
}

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
  contractYears = 1,
  state?: string | null,
  withFidelity = true,
): number {
  return compensatedEnergyValue(averageBill, connection) * (effectiveDiscountPercent(contractYears, state, withFidelity) / 100);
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
  contractYears = 1,
  state?: string | null,
  withFidelity = true,
) {
  const monthly = estimateMonthlySavings(averageBill, connection, contractYears, state, withFidelity);
  return {
    discountPercent: effectiveDiscountPercent(contractYears, state, withFidelity),
    compensatedEnergy: compensatedEnergyValue(averageBill, connection),
    minimumCharge: availabilityCost(connection),
    monthly,
    annual: monthly * 12,
  };
}
