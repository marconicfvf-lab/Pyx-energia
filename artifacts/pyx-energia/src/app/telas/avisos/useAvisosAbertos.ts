// Quantos avisos estão abertos: o selo do item "Avisos" no menu. Só o administrador consulta (a
// rota é dele); a moldura só monta depois da sessão pronta, então o perfil já é conhecido. A mesma
// consulta (mesma chave) abastece a tela de avisos: resolver um aviso e invalidar a lista atualiza
// o selo sem recarregar.
import { getListAvisosQueryKey, useListAvisos, type ListAvisosParams } from "@workspace/api-client-react";
import { useSessao } from "../../sessao/Sessao";

export const PARAMETROS_DOS_ABERTOS: ListAvisosParams = { abertos: "true" };

export function useAvisosAbertosConsulta() {
  const { perfil } = useSessao();
  return useListAvisos(PARAMETROS_DOS_ABERTOS, {
    query: {
      queryKey: getListAvisosQueryKey(PARAMETROS_DOS_ABERTOS),
      enabled: perfil === "administrador",
      // Sem consulta de tempos em tempos: confere ao abrir o app, ao voltar para a aba e depois de resolver um aviso.
      refetchOnWindowFocus: true,
    },
  });
}

/** O número de avisos abertos (0 enquanto não se sabe, e sempre 0 para quem não é administrador). */
export function useAvisosAbertos(): number {
  return useAvisosAbertosConsulta().data?.length ?? 0;
}
