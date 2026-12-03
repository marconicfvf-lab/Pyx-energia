// Entidades faturadoras (quem emite a cobrança): formulário, corpo da API e onde cada recusa do
// servidor aparece. Arquivo puro (sem React): testado com `node --test`.
import type { EntidadeFaturadora, EntidadeFaturadoraNova, EntidadeFaturadoraUpdate } from "@workspace/api-client-react";
import { mascararEntrada, somenteDigitos } from "../clientes/documento.ts";

export interface CamposDaEntidade {
  nome: string;
  /** Com a máscara; vazio quando não há. */
  cnpj: string;
}

export type AlvoDaEntidade = "nome" | "cnpj" | "geral";
export type ErrosDaEntidade = Partial<Record<"nome" | "cnpj", string>>;

export const LIMITE_DO_NOME_DA_ENTIDADE = 120;
export const CAMPOS_VAZIOS_DA_ENTIDADE: CamposDaEntidade = { nome: "", cnpj: "" };

export function camposDaEntidade(e: EntidadeFaturadora): CamposDaEntidade {
  return { nome: e.nome, cnpj: e.cnpj ? mascararEntrada(e.cnpj) : "" };
}

type Contexto = { modo: "criar" } | { modo: "editar"; original: EntidadeFaturadora };

/**
 * Cadastro (só cooperativa: a entidade própria a empresa já tem, criada pelo servidor) e edição
 * (só o que mudou). O CNPJ só confere o tamanho aqui; os dígitos verificadores são do servidor.
 */
export function validarEntidade(
  campos: CamposDaEntidade,
  contexto: Contexto,
): { erros: ErrosDaEntidade; dados?: EntidadeFaturadoraNova | EntidadeFaturadoraUpdate } {
  const erros: ErrosDaEntidade = {};
  const nome = campos.nome.trim();
  if (nome.length < 2) erros.nome = "Informe o nome da entidade (ao menos 2 caracteres).";
  else if (nome.length > LIMITE_DO_NOME_DA_ENTIDADE) erros.nome = `O nome pode ter até ${LIMITE_DO_NOME_DA_ENTIDADE} caracteres.`;
  const digitos = somenteDigitos(campos.cnpj);
  if (digitos !== "" && digitos.length !== 14) erros.cnpj = "Informe o CNPJ com 14 dígitos ou deixe em branco.";
  if (Object.keys(erros).length > 0) return { erros };

  if (contexto.modo === "criar") {
    return { erros, dados: { nome, tipo: "cooperativa", ...(digitos !== "" ? { cnpj: digitos } : {}) } };
  }
  const { original } = contexto;
  const dados: EntidadeFaturadoraUpdate = {};
  if (nome !== original.nome) dados.nome = nome;
  if (digitos !== (original.cnpj ?? "")) dados.cnpj = digitos === "" ? null : digitos;
  return { erros, dados };
}

export function alvoDaRecusaDaEntidade(codigo: string | null): AlvoDaEntidade {
  return codigo === "documento_invalido" || codigo === "documento_em_uso" ? "cnpj" : "geral";
}

export function rotuloDoTipo(tipo: string): string {
  if (tipo === "propria") return "Própria da empresa";
  if (tipo === "cooperativa") return "Cooperativa";
  return tipo;
}
