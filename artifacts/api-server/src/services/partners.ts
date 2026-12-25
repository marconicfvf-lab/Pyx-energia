import { CE_ALTIS_MIN_KWH, estimatedKwh, isOnHold } from "./pricing.ts";

/** Usinas parceiras por estado e por consumo (regra do Marconi, 05/12/2026, em kWh/mês):
 * PE: a partir de 10.000 kWh na Altis, as demais na Conecta;
 * CE: a partir de 1.000 kWh na Altis (20%; 25% de 5.000 a 10.000 kWh), as demais na Joa, com 15% (regra de 25/12/2026);
 * BA: só Altis, a partir de 1.000 kWh (a Joa não atende a Bahia; abaixo de 1.000 kWh não há oferta);
 * AL, PA e RN: só Joa, 15% abaixo de 10.000 kWh/mês e 20% a partir daí;
 * PI: em espera, sem usina.
 * Altis paga 1 conta de comissão na assinatura; Conecta e Joa, 10 pontos ao mês (margens de 30% e 25%). */
export const PLANT_PARTNERS: Record<string, string[]> = {
  PE: ["Altis Energia", "Conecta Energia"],
  CE: ["Altis Energia", "Joa Energia"],
  BA: ["Altis Energia"],
};

export const ALTIS_MIN_KWH = 10000;

/** Com o valor da conta (e o kWh/mês, se houver), devolve uma usina só; sem ele, as opções do estado. */
export function partnersForState(
  state: string | null | undefined,
  averageBill?: number | null,
  kwhPerMonth?: number | null,
): string[] {
  if (isOnHold(state)) return [];
  const options = (state ? PLANT_PARTNERS[state] : undefined) ?? ["Joa Energia"];
  if (options.length < 2 || !averageBill) return options;
  const kwh = kwhPerMonth ?? estimatedKwh(averageBill, state);
  const min = state === "CE" ? CE_ALTIS_MIN_KWH : ALTIS_MIN_KWH;
  return kwh >= min ? ["Altis Energia"] : options.filter((p) => p !== "Altis Energia");
}

/** Resumo das condições da usina pro PYX apresentar na hora da escolha. */
export function partnerOfferSummary(partner: string, icmsNote: string): string {
  if (partner === "Conecta Energia") return "Conecta Energia: 20% de desconto, contrato de 1 ano, cancelável com aviso de 90 dias e sem multa — sem ICMS na sua conta, desconto cheio";
  if (partner === "Joa Energia") return "Joa Energia: 15% de desconto abaixo de 10.000 kWh/mês e 20% a partir daí, contrato de 1 ano, cancelável com aviso de 90 dias e sem multa, com " + icmsNote;
  return "Altis Energia: 30% para contas de 10.000 a 20.000 kWh/mês e 32% acima disso (na Bahia, 20% de 1.000 a 10.000 kWh/mês; no Ceará, 20% de 1.000 a 5.000 kWh/mês e 25% de 5.000 a 10.000 kWh/mês), contrato de 1 ano, cancelável com aviso de 90 dias e sem multa, com " + icmsNote;
}

export function matchPartnerChoice(text: string, options: string[]): string | null {
  const hits: { partner: string; index: number; negated: boolean }[] = [];
  for (const partner of options) {
    const brand = partner.split(" ")[0];
    const re = new RegExp("\\b" + brand + "\\b", "gi");
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      const antes = text.slice(Math.max(0, m.index - 30), m.index);
      const mesmaOracao = antes.split(/[.!?;\n]/).pop() ?? antes;
      hits.push({ partner, index: m.index, negated: /\bn[aã]o\b/i.test(mesmaOracao) });
    }
  }
  hits.sort((a, b) => a.index - b.index);
  return hits.find((h) => !h.negated)?.partner ?? null;
}
