// Do `GET /eu` e da empresa guardada no navegador, o estado da sessão. Arquivo puro: testado
// com `node --test`. `guardar` diz o que gravar em localStorage["pyx.empresaId"]: um id, null
// para apagar, ou ausente para deixar como está.
import type { Eu } from "@workspace/api-client-react";

export type EstadoDoEu = (
  | { tipo: "sem_acesso" }
  | { tipo: "empresa_suspensa" }
  | { tipo: "escolher_empresa" }
  /** A empresa do /eu não é a escolhida (troca em andamento): pedir o /eu de novo. */
  | { tipo: "recarregar" }
  | { tipo: "pronta" }
) & { guardar?: number | null };

export function estadoDoEu(eu: Eu, guardada: number | null): EstadoDoEu {
  if (eu.vinculos.length === 0) return { tipo: "sem_acesso", guardar: null };

  let escolhida = guardada;
  let guardar: number | null | undefined;
  if (escolhida !== null && !eu.vinculos.some((v) => v.empresaId === escolhida)) {
    escolhida = null;
    guardar = null;
  }
  if (escolhida === null) {
    if (eu.vinculos.length > 1) return { tipo: "escolher_empresa", ...(guardar === null ? { guardar } : {}) };
    escolhida = eu.vinculos[0].empresaId;
    guardar = escolhida;
  }

  const comGuardar = guardar === undefined ? {} : { guardar };
  const vinculo = eu.vinculos.find((v) => v.empresaId === escolhida)!;
  if (vinculo.situacao === "suspensa") return { tipo: "empresa_suspensa", ...comGuardar };
  if (eu.empresaAtiva?.id === escolhida) return { tipo: "pronta", ...comGuardar };
  return { tipo: "recarregar", ...comGuardar };
}

/** Códigos de erro da API que mudam o estado da sessão no meio do uso. */
export function estadoPorCodigo(codigo: string | null): "sem_acesso" | "empresa_suspensa" | "escolher_empresa" | null {
  if (codigo === "sem_acesso" || codigo === "empresa_suspensa") return codigo;
  if (codigo === "empresa_invalida") return "escolher_empresa";
  return null;
}
