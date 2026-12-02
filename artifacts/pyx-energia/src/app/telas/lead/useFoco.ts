// Depois de uma recusa, leva o foco para o campo (ou para o aviso do topo) que mostra a mensagem.
import { useCallback, useEffect, useRef, useState } from "react";

export function useFoco<Alvo extends string>() {
  const elementos = useRef<Partial<Record<Alvo, HTMLElement | null>>>({});
  const [pedido, setPedido] = useState<{ alvo: Alvo } | null>(null);

  useEffect(() => {
    if (pedido) elementos.current[pedido.alvo]?.focus();
  }, [pedido]);

  /** `ref={guardar("telefone")}` no campo. */
  const guardar = useCallback(
    (alvo: Alvo) => (elemento: HTMLElement | null) => {
      elementos.current[alvo] = elemento;
    },
    [],
  );
  /** Pede o foco no alvo (um objeto novo a cada pedido: a segunda recusa no mesmo campo também foca). */
  const focar = useCallback((alvo: Alvo) => setPedido({ alvo }), []);
  return { guardar, focar };
}
