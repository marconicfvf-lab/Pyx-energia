// Os filtros da lista de clientes, guardados na URL (`?busca=maria&situacao=ativo`): o botão
// "voltar" do celular devolve a mesma lista. Arquivo puro (sem React): testado com `node --test`.
import type { ClienteSituacao, ListClientesParams } from "@workspace/api-client-react";

export type FiltroDeSituacao = ClienteSituacao | "todas";

export interface Filtros {
  busca: string;
  situacao: FiltroDeSituacao;
}

export const FILTROS_PADRAO: Filtros = { busca: "", situacao: "todas" };

const SITUACOES: readonly ClienteSituacao[] = ["em_adesao", "ativo", "inativo"];
// Limite do contrato da API (`search` até 120 caracteres).
const MAXIMO_BUSCA = 120;

/** Lê os filtros da query string (com ou sem o `?`). O que for inválido cai no padrão. */
export function lerFiltros(search: string): Filtros {
  const params = new URLSearchParams(search);
  const situacao = params.get("situacao");
  return {
    busca: (params.get("busca") ?? "").slice(0, MAXIMO_BUSCA),
    situacao: SITUACOES.find((s) => s === situacao) ?? "todas",
  };
}

/** A query string dos filtros (com `?`), só com o que difere do padrão; vazia se tudo é padrão. */
export function escreverFiltros(f: Filtros): string {
  const params = new URLSearchParams();
  if (f.busca) params.set("busca", f.busca);
  if (f.situacao !== "todas") params.set("situacao", f.situacao);
  const texto = params.toString();
  return texto ? `?${texto}` : "";
}

/** Os parâmetros da consulta à API. A busca por nome ou documento vai como digitada: o servidor separa os dígitos. */
export function parametrosDaConsulta(f: Filtros): ListClientesParams {
  const params: ListClientesParams = {};
  const busca = f.busca.trim();
  if (busca) params.search = busca;
  if (f.situacao !== "todas") params.situacao = f.situacao;
  return params;
}
