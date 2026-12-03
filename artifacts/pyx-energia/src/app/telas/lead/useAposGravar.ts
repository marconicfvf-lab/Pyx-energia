// O que se atualiza depois de gravar algo do lead: o próprio lead (com histórico e tarefas), a lista
// de leads e o resumo; a lista de clientes quando a gravação cria ou muda um cliente.
import { useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  getGetLeadQueryKey,
  getGetLeadsResumoQueryKey,
  getListClientesQueryKey,
  getListConversationsQueryKey,
  getListLeadActivitiesQueryKey,
  getListLeadsQueryKey,
  getListLeadTasksQueryKey,
} from "@workspace/api-client-react";

export function useAposGravar() {
  const cliente = useQueryClient();

  /** Resolve quando as consultas ativas terminam de recarregar: a tela já mostra o novo estado. */
  const aposGravar = useCallback(
    (leadId: number, opcoes: { clientes?: boolean } = {}) =>
      Promise.all([
        cliente.invalidateQueries({ queryKey: getGetLeadQueryKey(leadId) }),
        cliente.invalidateQueries({ queryKey: getListLeadActivitiesQueryKey(leadId) }),
        cliente.invalidateQueries({ queryKey: getListLeadTasksQueryKey(leadId) }),
        cliente.invalidateQueries({ queryKey: getListLeadsQueryKey() }),
        cliente.invalidateQueries({ queryKey: getGetLeadsResumoQueryKey() }),
        opcoes.clientes ? cliente.invalidateQueries({ queryKey: getListClientesQueryKey() }) : undefined,
      ]),
    [cliente],
  );

  /** O lead sumiu: tira o que se sabia dele (sem recarregar o que já não existe) e atualiza as listas. */
  const aposExcluir = useCallback(
    (leadId: number) => {
      cliente.removeQueries({ queryKey: getGetLeadQueryKey(leadId) });
      cliente.removeQueries({ queryKey: getListLeadActivitiesQueryKey(leadId) });
      cliente.removeQueries({ queryKey: getListLeadTasksQueryKey(leadId) });
      return Promise.all([
        cliente.invalidateQueries({ queryKey: getListLeadsQueryKey() }),
        cliente.invalidateQueries({ queryKey: getGetLeadsResumoQueryKey() }),
        cliente.invalidateQueries({ queryKey: getListConversationsQueryKey() }),
      ]);
    },
    [cliente],
  );

  return { aposGravar, aposExcluir };
}
