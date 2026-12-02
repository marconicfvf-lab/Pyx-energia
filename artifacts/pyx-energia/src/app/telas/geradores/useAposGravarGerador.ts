// O que se atualiza depois de gravar um gerador ou uma usina dele: a ficha (que traz as usinas) e a
// lista de geradores.
import { useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { getGetGeradorQueryKey, getListGeradoresQueryKey } from "@workspace/api-client-react";

export function useAposGravarGerador() {
  const consultas = useQueryClient();

  /** Resolve quando as consultas ativas terminam de recarregar: a tela já mostra o novo estado. */
  return useCallback(
    (geradorId: number) =>
      Promise.all([
        consultas.invalidateQueries({ queryKey: getGetGeradorQueryKey(geradorId) }),
        consultas.invalidateQueries({ queryKey: getListGeradoresQueryKey() }),
      ]),
    [consultas],
  );
}
