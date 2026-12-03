// Quanto do pé da janela o teclado do celular cobre. No Android (Chrome) e no iOS, o teclado
// encolhe a "janela visual" mas não o layout: o que está fixo embaixo fica atrás dele. A conversa
// usa este número para subir o campo de mensagem. Arquivo puro: testado com `node --test`.

/** Abaixo disto a diferença é barra do navegador, não teclado. */
const LIMIAR_PX = 120;

export function alturaDoTeclado(medidas: {
  alturaDaJanela: number;
  alturaVisivel: number;
  topoVisivel: number;
}): number {
  const coberto = medidas.alturaDaJanela - medidas.alturaVisivel - medidas.topoVisivel;
  return coberto >= LIMIAR_PX ? Math.round(coberto) : 0;
}
