// Depois de gravar marca ou configurações: refaz o `/eu` (é de onde a marca e as configurações
// vêm), então o app inteiro passa a usar as novas cores sem recarregar. Resolve quando o `/eu`
// novo chegou.
import { useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { getGetEuQueryKey, getListEntidadesFaturadorasQueryKey } from "@workspace/api-client-react";

export function useAposGravarEmpresa() {
  const consultas = useQueryClient();
  const aposAjustes = useCallback(() => consultas.invalidateQueries({ queryKey: getGetEuQueryKey() }), [consultas]);
  const aposEntidade = useCallback(() => consultas.invalidateQueries({ queryKey: getListEntidadesFaturadorasQueryKey() }), [consultas]);
  return { aposAjustes, aposEntidade };
}
