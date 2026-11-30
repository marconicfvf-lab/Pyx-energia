/** Usinas parceiras por estado, conforme mapa passado pelo Marconi (30/11/2026):
 * PE: Altis + Conecta (Conecta só PE); BA/CE/RN: Altis + Joa; demais: Joa.
 * Altis negocia até 40% conforme prazo; Conecta e Joa até 25%. */
export const PLANT_PARTNERS: Record<string, string[]> = {
  PE: ["Altis Energia", "Conecta Energia"],
  BA: ["Altis Energia", "Joa Energia"],
  CE: ["Altis Energia", "Joa Energia"],
  RN: ["Altis Energia", "Joa Energia"],
};

export function partnersForState(state: string | null | undefined): string[] {
  return (state ? PLANT_PARTNERS[state] : undefined) ?? ["Joa Energia"];
}

export function matchPartnerChoice(text: string, options: string[]): string | null {
  for (const partner of options) {
    const brand = partner.split(" ")[0];
    if (new RegExp("\\b" + brand + "\\b", "i").test(text)) return partner;
  }
  return null;
}
