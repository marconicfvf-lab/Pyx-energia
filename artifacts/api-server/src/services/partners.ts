/** Usinas parceiras por estado e por valor da conta (regra do Marconi, 05/12/2026):
 * PE: contas acima de R$ 10 mil na Altis, as demais na Conecta;
 * CE: acima de R$ 10 mil na Altis, as demais na Joa;
 * BA: só Altis, a partir de 1.000 kWh por mês (20% até R$ 10 mil, 30% e 32% acima);
 *   na Bahia a Altis dá 40% e a PYX ganha na recorrência;
 * AL, PA, PI e RN: só Joa, 20% em qualquer conta.
 * Altis paga 1 conta de comissão na assinatura; Joa e Conecta, 10 pontos ao mês. */
export const PLANT_PARTNERS: Record<string, string[]> = {
  PE: ["Altis Energia", "Conecta Energia"],
  CE: ["Altis Energia", "Joa Energia"],
  BA: ["Altis Energia"],
};

export const ALTIS_MIN_BILL = 10000;

/** Com o valor da conta, devolve uma usina só; sem ele, as opções do estado. */
export function partnersForState(state: string | null | undefined, averageBill?: number | null): string[] {
  const options = (state ? PLANT_PARTNERS[state] : undefined) ?? ["Joa Energia"];
  if (options.length < 2 || !averageBill) return options;
  return averageBill >= ALTIS_MIN_BILL ? ["Altis Energia"] : options.filter((p) => p !== "Altis Energia");
}

/** Resumo das condições da usina pra Sofia apresentar na hora da escolha. */
export function partnerOfferSummary(partner: string, icmsNote: string): string {
  if (partner === "Conecta Energia") return "Conecta Energia: 20% de desconto, contrato de 2 anos — sem ICMS na sua conta, desconto cheio";
  if (partner === "Joa Energia") return "Joa Energia: 20% de desconto, contrato de 2 anos, com " + icmsNote;
  return "Altis Energia: 30% para contas de R$ 10 mil a R$ 20 mil e 32% acima disso, contrato de 2 anos, com " + icmsNote;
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
