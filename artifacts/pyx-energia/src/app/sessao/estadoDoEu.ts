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

export type EntradaDaSessao = "normal" | "estado" | "estado_com_plataforma" | "so_plataforma";

/**
 * Qual das quatro entradas vale agora:
 * - `normal`: o fluxo de sempre (carregando, escolher empresa, pronta…);
 * - `estado`: a tela de estado (sem acesso ou empresa suspensa);
 * - `estado_com_plataforma`: a mesma tela, com o atalho "Abrir a plataforma" (só super administrador);
 * - `so_plataforma`: a Plataforma sozinha, numa moldura mínima, em `/plataforma` (só super administrador).
 * O super administrador sempre alcança a plataforma, mesmo com a empresa suspensa ou sem vínculo: as
 * chamadas da plataforma não dependem de empresa. `forcado` é o estado imposto por um erro da API.
 */
export function entradaDaSessao(
  eu: Eu | undefined,
  guardada: number | null,
  caminho: string,
  forcado: string | null = null,
): EntradaDaSessao {
  if (!eu) return "normal";
  const bloqueio = forcado === "sem_acesso" || forcado === "empresa_suspensa" ? forcado : estadoDoEu(eu, guardada).tipo;
  if (bloqueio !== "sem_acesso" && bloqueio !== "empresa_suspensa") return "normal";
  if (!eu.usuario.superAdmin) return "estado";
  return /^\/plataforma\/?$/.test(caminho) ? "so_plataforma" : "estado_com_plataforma";
}

/**
 * Outra aba trocou a empresa guardada (evento `storage`): a empresa que esta aba passa a seguir,
 * `null` se a chave sumiu (ou o armazenamento foi limpo, `key` nulo), ou `undefined` se não é com
 * ela ou se nada mudou. Os pedidos desta aba já vão com a chave nova; a tela precisa acompanhar.
 */
export function empresaDeOutraAba(
  evento: { key: string | null; newValue: string | null },
  chave: string,
  atual: number | null,
): number | null | undefined {
  if (evento.key !== null && evento.key !== chave) return undefined;
  const valor = evento.key === null ? null : evento.newValue;
  const nova = valor && /^[1-9]\d*$/.test(valor) ? Number(valor) : null;
  return nova === atual ? undefined : nova;
}

export type Forcado = "sem_acesso" | "empresa_suspensa" | "escolher_empresa";

/**
 * Super administrador que reativou a empresa (ou ganhou vínculo) na plataforma: o /eu novo diz que
 * está tudo pronto, então o bloqueio guardado de um erro anterior não vale mais. Só `sem_acesso` e
 * `empresa_suspensa`: a escolha de empresa pedida pelo servidor continua.
 */
export function forcadoAposEuNovo(forcado: Forcado | null, eu: { superAdmin: boolean; pronta: boolean }): Forcado | null {
  if (!eu.superAdmin || !eu.pronta) return forcado;
  return forcado === "sem_acesso" || forcado === "empresa_suspensa" ? null : forcado;
}
