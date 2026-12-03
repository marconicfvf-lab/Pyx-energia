// Copiar um texto para a área de transferência, com o plano B de quando o navegador não deixa.
// Arquivo puro (sem React): o DOM entra por parâmetro. Testado com `node --test`.

export interface MeiosDeCopiar {
  /** `navigator.clipboard.writeText`, quando existe (exige página segura e permissão). */
  escrever?: (texto: string) => Promise<void>;
  /** Deixa o texto selecionado no campo, para a pessoa copiar com o próprio aparelho. */
  selecionar: () => void;
}

/**
 * `copiado`: o texto está na área de transferência. `selecionado`: não deu para copiar sozinho; o
 * texto ficou selecionado e a tela deve pedir para a pessoa copiar (ou segurar o dedo no campo).
 */
export type ResultadoDeCopiar = "copiado" | "selecionado";

export async function copiarComPlanoB(texto: string, meios: MeiosDeCopiar): Promise<ResultadoDeCopiar> {
  if (meios.escrever) {
    try {
      await meios.escrever(texto);
      return "copiado";
    } catch {
      // permissão negada, página sem HTTPS, foco fora da página…: cai no plano B
    }
  }
  meios.selecionar();
  return "selecionado";
}
