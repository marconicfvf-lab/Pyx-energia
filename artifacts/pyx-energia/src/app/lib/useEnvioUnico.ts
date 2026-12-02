// Envia uma gravação uma vez só, mesmo com duplo clique ou Enter repetido. Veja `envioUnico.ts`.
import { useCallback, useRef, useState } from "react";
import { criarTravaDeEnvio } from "./envioUnico";

/**
 * Embrulha um envio assíncrono com a trava síncrona: `enviar(...)` roda o `envio` e, enquanto ele
 * não termina, as chamadas seguintes não fazem nada (devolvem `undefined`). A falha do envio chega
 * a quem chamou (para mostrar a recusa); a trava solta de qualquer jeito. `ocupado` serve só para
 * desenhar o botão ("Aguarde…"): a guarda de verdade é a trava, não ele.
 */
export function useEnvioUnico<Args extends unknown[], R>(envio: (...args: Args) => Promise<R>) {
  const trava = useRef(criarTravaDeEnvio());
  const ultimo = useRef(envio);
  ultimo.current = envio;
  const [ocupado, setOcupado] = useState(false);

  const enviar = useCallback(
    (...args: Args): Promise<R | undefined> =>
      trava.current.executar(async () => {
        setOcupado(true);
        try {
          return await ultimo.current(...args);
        } finally {
          setOcupado(false);
        }
      }),
    [],
  );

  return { enviar, ocupado };
}
