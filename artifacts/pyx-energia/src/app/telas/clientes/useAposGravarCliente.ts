// O que se atualiza depois de gravar algo do cliente ou das unidades dele: a ficha, a lista (que
// também conta as unidades pela ficha) e, quando o cliente some, o lead de origem (que pode voltar
// de etapa) e as listas de leads.
import { useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  getGetClienteQueryKey,
  getGetLeadQueryKey,
  getGetLeadsResumoQueryKey,
  getListClientesQueryKey,
  getListLeadsQueryKey,
} from "@workspace/api-client-react";

export function useAposGravarCliente() {
  const cliente = useQueryClient();

  /** Resolve quando as consultas ativas terminam de recarregar: a tela já mostra o novo estado. */
  const aposGravar = useCallback(
    (clienteId: number) =>
      Promise.all([
        cliente.invalidateQueries({ queryKey: getGetClienteQueryKey(clienteId) }),
        cliente.invalidateQueries({ queryKey: getListClientesQueryKey() }),
      ]),
    [cliente],
  );

  /** O cliente sumiu: tira o que se sabia dele e atualiza a lista e o lead de origem. */
  const aposExcluir = useCallback(
    (alvo: { id: number; leadId: number | null }) => {
      cliente.removeQueries({ queryKey: getGetClienteQueryKey(alvo.id) });
      return Promise.all([
        cliente.invalidateQueries({ queryKey: getListClientesQueryKey() }),
        cliente.invalidateQueries({ queryKey: getListLeadsQueryKey() }),
        cliente.invalidateQueries({ queryKey: getGetLeadsResumoQueryKey() }),
        alvo.leadId !== null ? cliente.invalidateQueries({ queryKey: getGetLeadQueryKey(alvo.leadId) }) : undefined,
      ]);
    },
    [cliente],
  );

  return { aposGravar, aposExcluir };
}
