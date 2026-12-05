/** Usinas parceiras por estado, conforme mapa passado pelo Marconi (30/11/2026):
 * PE: Altis + Conecta (Conecta só PE); BA/CE/RN: Altis + Joa; demais: Joa.
 * Desconto pela tabela do valor da conta: Conecta e Joa até 20%; Altis 30% e 32% nas contas acima de R$ 10 mil. */
export const PLANT_PARTNERS: Record<string, string[]> = {
  PE: ["Altis Energia", "Conecta Energia"],
  BA: ["Altis Energia", "Joa Energia"],
  CE: ["Altis Energia", "Joa Energia"],
  RN: ["Altis Energia", "Joa Energia"],
};

export function partnersForState(state: string | null | undefined): string[] {
  return (state ? PLANT_PARTNERS[state] : undefined) ?? ["Joa Energia"];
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
