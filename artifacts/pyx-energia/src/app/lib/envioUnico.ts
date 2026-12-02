// Trava de envio único: um envio por vez. Arquivo puro (sem React): testado com `node --test`.
//
// Por que não `mutation.isPending`: ele só muda na renderização seguinte, e um duplo clique rápido
// chega aqui antes dela. A trava é uma variável comum, trocada na mesma hora, e solta no `finally`.

export interface TravaDeEnvio {
  /**
   * Roda o envio e devolve o que ele devolve (a falha dele também chega a quem chamou). Se outro
   * envio da mesma trava ainda está rodando, não roda nada e devolve `undefined`.
   */
  executar<R>(envio: () => Promise<R>): Promise<R | undefined>;
  readonly ocupada: boolean;
}

export function criarTravaDeEnvio(): TravaDeEnvio {
  let ocupada = false;
  return {
    get ocupada() {
      return ocupada;
    },
    async executar<R>(envio: () => Promise<R>): Promise<R | undefined> {
      if (ocupada) return undefined;
      ocupada = true;
      try {
        return await envio();
      } finally {
        ocupada = false;
      }
    },
  };
}
