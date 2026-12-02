// Números digitados com formato brasileiro (vírgula nos decimais, ponto de milhar opcional) e a
// leitura deles para número. Uma regra só para o app inteiro (leads, geradores, usinas, margens).
// Arquivo puro (sem React): testado com `node --test`.

export type MotivoDoNumero = "vazio" | "formato" | "zero" | "negativo" | "casas";
export type LeituraDoNumero = { ok: true; valor: number } | { ok: false; motivo: MotivoDoNumero };

// Parte inteira com ou sem pontos de milhar (grupos de 3) e, se houver, vírgula e decimais. O
// primeiro grupo não começa com zero: "0.500" não pode virar 500 (nem "0.050" virar 50%).
const FORMATO = /^((?:[1-9]\d{0,2})(?:\.\d{3})+|[1-9]\d*|0)(?:,(\d+))?$/;
// Zero à esquerda: "0500", "05", "00,5", "0.500", "00.500".
const ZERO_A_ESQUERDA = /^0[\d.]/;

/**
 * Lê "30", "30,5", "30,50" ou "1.250,5". Um ponto só vale como separador de milhar (`1.250`);
 * "30.5" é recusado para não ser lido como 305. `casas` é o máximo de decimais aceito.
 */
export function lerNumeroBr(texto: string, casas: number): LeituraDoNumero {
  let limpo = texto.trim();
  if (limpo === "") return { ok: false, motivo: "vazio" };
  const negativo = limpo.startsWith("-");
  if (negativo) limpo = limpo.slice(1).trim();
  const partes = FORMATO.exec(limpo);
  if (!partes) return { ok: false, motivo: ZERO_A_ESQUERDA.test(limpo) ? "zero" : "formato" };
  if (negativo) return { ok: false, motivo: "negativo" };
  const [, inteira, decimais = ""] = partes;
  if (decimais.length > casas) return { ok: false, motivo: "casas" };
  return { ok: true, valor: Number(`${inteira!.replace(/\./g, "")}${decimais ? `.${decimais}` : ""}`) };
}

/** O número como se digita no campo: vírgula nos decimais e sem ponto de milhar (`1250,5`). */
export function textoDoNumero(n: number): string {
  return String(n).replace(".", ",");
}

export function mensagemDoNumero(motivo: MotivoDoNumero, casas = 2): string {
  switch (motivo) {
    case "vazio":
      return "Informe um valor.";
    case "formato":
      return "Use só números e vírgula nos decimais, por exemplo 30,5.";
    case "zero":
      return "Não comece o número com zero; para decimais use vírgula, por exemplo 0,5.";
    case "negativo":
      return "O valor não pode ser negativo.";
    case "casas":
      return casas === 0 ? "Use um número inteiro, sem decimais." : `Use no máximo ${casas} casas decimais.`;
  }
}
