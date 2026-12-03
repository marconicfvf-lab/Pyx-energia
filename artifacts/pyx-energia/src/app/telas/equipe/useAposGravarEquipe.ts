// O que se atualiza depois de gravar na equipe. Mudar ou desativar um membro também mexe nos
// convites (desativar revoga os que ele criou e ainda não foram aceitos) e, se for a própria
// pessoa, na sessão (`/eu`: o perfil e o acesso).
import { useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { getGetEuQueryKey, getListConvitesQueryKey, getListMembrosQueryKey } from "@workspace/api-client-react";

export function useAposGravarEquipe() {
  const consultas = useQueryClient();

  /** Resolve quando as consultas ativas terminam de recarregar: a tela já mostra o novo estado. */
  const aposMembro = useCallback(
    () =>
      Promise.all([
        consultas.invalidateQueries({ queryKey: getListMembrosQueryKey() }),
        consultas.invalidateQueries({ queryKey: getListConvitesQueryKey() }),
        consultas.invalidateQueries({ queryKey: getGetEuQueryKey() }),
      ]),
    [consultas],
  );

  const aposConvite = useCallback(() => consultas.invalidateQueries({ queryKey: getListConvitesQueryKey() }), [consultas]);

  return { aposMembro, aposConvite };
}
