// O que se atualiza depois de gravar na plataforma. Mudar uma empresa (situação, plano, vencimento)
// também recarrega o `/eu`: se for a empresa em que o próprio super administrador está, a sessão
// passa a refletir a suspensão ou o somente leitura na hora (sem esconder a consequência).
import { useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  getGetEuQueryKey,
  getListDistribuidorasQueryKey,
  getListPlataformaEmpresasQueryKey,
  getListPlataformaPlanosQueryKey,
} from "@workspace/api-client-react";

export function useAposGravarPlataforma() {
  const consultas = useQueryClient();

  /** Empresa nova: só a lista. */
  const aposEmpresaNova = useCallback(
    () => consultas.invalidateQueries({ queryKey: getListPlataformaEmpresasQueryKey() }),
    [consultas],
  );

  /** Empresa alterada: a lista e a sessão. Resolve quando as consultas ativas recarregam. */
  const aposEmpresa = useCallback(
    () =>
      Promise.all([
        consultas.invalidateQueries({ queryKey: getListPlataformaEmpresasQueryKey() }),
        consultas.invalidateQueries({ queryKey: getGetEuQueryKey() }),
      ]),
    [consultas],
  );

  /** Plano criado ou alterado: planos e empresas (a lista de empresas mostra o plano e os limites). */
  const aposPlano = useCallback(
    () =>
      Promise.all([
        consultas.invalidateQueries({ queryKey: getListPlataformaPlanosQueryKey() }),
        consultas.invalidateQueries({ queryKey: getListPlataformaEmpresasQueryKey() }),
      ]),
    [consultas],
  );

  /** O catálogo vale para todas as telas que escolhem distribuidora (qualquer filtro de UF). */
  const aposDistribuidora = useCallback(
    () => consultas.invalidateQueries({ queryKey: getListDistribuidorasQueryKey() }),
    [consultas],
  );

  return { aposEmpresaNova, aposEmpresa, aposPlano, aposDistribuidora };
}
