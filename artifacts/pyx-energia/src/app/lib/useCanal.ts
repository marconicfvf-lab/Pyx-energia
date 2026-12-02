// Liga o registro de canal (canal.ts) às telas: um único registro por página, lido por empresa.
import { useCallback, useSyncExternalStore } from "react";
import { useSessao } from "../sessao/Sessao";
import { criarRegistroDeCanal, ehCanalNaoConfigurado } from "./canal";

const registro = criarRegistroDeCanal();

/**
 * `semCanal`: a empresa ativa já levou a recusa `canal_nao_configurado` nesta página.
 * `aoFalhar(erro)`: chame com o erro de um envio; devolve true quando era essa recusa (e marca).
 * `aoFuncionar()`: um envio passou; o canal existe.
 */
export function useCanal() {
  const { empresa } = useSessao();
  const id = empresa.id;
  const semCanal = useSyncExternalStore(
    registro.assinar,
    () => registro.semCanal(id),
    () => false,
  );
  const aoFalhar = useCallback(
    (erro: unknown) => {
      if (!ehCanalNaoConfigurado(erro)) return false;
      registro.marcarSemCanal(id);
      return true;
    },
    [id],
  );
  const aoFuncionar = useCallback(() => registro.limpar(id), [id]);
  return { semCanal, aoFalhar, aoFuncionar };
}
