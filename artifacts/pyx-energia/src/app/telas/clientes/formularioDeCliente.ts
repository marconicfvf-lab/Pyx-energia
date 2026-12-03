// O formulário do cliente (cadastro e edição pelo administrador): campos, conferência local,
// corpo da API e onde cada recusa do servidor aparece. Arquivo puro (sem React): testado com
// `node --test`. Os campos de e-mail e telefone só são conferidos na edição quando a pessoa mexe
// neles, para um cadastro antigo fora do padrão não impedir a correção de outro dado.
import type { Cliente, ClienteNovo, ClienteSituacao, ClienteUpdate, Membro } from "@workspace/api-client-react";
import { mascararTelefone, telefoneParaEnviar } from "../leads/formulario.ts";
import { mascararEntrada, somenteDigitos } from "./documento.ts";

export interface CamposDoCliente {
  nome: string;
  cpfCnpj: string;
  email: string;
  telefone: string;
  /** Id do membro responsável; vazio = sem responsável. */
  responsavelId: string;
  /** Id da entidade faturadora; vazio = a da própria empresa (o servidor escolhe). */
  entidadeId: string;
  /** Só na edição. */
  situacao: ClienteSituacao | "";
}

export type ErrosDoCliente = Partial<Record<keyof CamposDoCliente, string>>;

export const CAMPOS_VAZIOS_DO_CLIENTE: CamposDoCliente = {
  nome: "",
  cpfCnpj: "",
  email: "",
  telefone: "",
  responsavelId: "",
  entidadeId: "",
  situacao: "",
};

/** O formulário de edição começa com o que o cliente tem agora. */
export function camposDoCliente(cliente: Cliente): CamposDoCliente {
  return {
    nome: cliente.nome,
    cpfCnpj: mascararEntrada(cliente.cpfCnpj),
    email: cliente.email ?? "",
    telefone: cliente.telefone ? mascararTelefone(cliente.telefone) : "",
    responsavelId: cliente.responsavelMembroId === null ? "" : String(cliente.responsavelMembroId),
    entidadeId: String(cliente.entidadeFaturadoraId),
    situacao: cliente.situacao,
  };
}

export type ContextoDoFormularioDeCliente = { modo: "criar" } | { modo: "editar"; original: Cliente };

export interface ResultadoDoCliente<Dados> {
  erros: ErrosDoCliente;
  /** Presente só quando não há erro. Na edição, `{}` quer dizer que nada mudou. */
  dados?: Dados;
}

const FORMA_DE_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function conferirComuns(campos: CamposDoCliente, original: Cliente | null): ErrosDoCliente {
  const erros: ErrosDoCliente = {};
  const nome = campos.nome.trim();
  if (nome.length < 2) erros.nome = "O nome precisa de pelo menos 2 letras.";
  else if (nome.length > 120) erros.nome = "O nome pode ter até 120 letras.";

  const digitos = somenteDigitos(campos.cpfCnpj);
  if (digitos.length !== 11 && digitos.length !== 14) erros.cpfCnpj = "Informe o CPF (11 dígitos) ou o CNPJ (14 dígitos).";

  const email = campos.email.trim();
  if (email && email !== (original?.email ?? "") && (email.length > 254 || !FORMA_DE_EMAIL.test(email))) {
    erros.email = "Confira o e-mail (nome@empresa.com.br).";
  }

  const fone = telefoneParaEnviar(campos.telefone);
  const foneOriginal = original?.telefone ? telefoneParaEnviar(original.telefone) : "";
  if (fone && fone !== foneOriginal && fone.length !== 10 && fone.length !== 11) {
    erros.telefone = "Informe o telefone com DDD (10 ou 11 dígitos).";
  }
  return erros;
}

export function validarCliente(
  campos: CamposDoCliente,
  contexto: { modo: "criar" },
): ResultadoDoCliente<ClienteNovo>;
export function validarCliente(
  campos: CamposDoCliente,
  contexto: { modo: "editar"; original: Cliente },
): ResultadoDoCliente<ClienteUpdate>;
export function validarCliente(
  campos: CamposDoCliente,
  contexto: ContextoDoFormularioDeCliente,
): ResultadoDoCliente<ClienteNovo> | ResultadoDoCliente<ClienteUpdate> {
  const original = contexto.modo === "editar" ? contexto.original : null;
  const erros = conferirComuns(campos, original);
  if (Object.keys(erros).length > 0) return { erros };

  const nome = campos.nome.trim();
  const cpfCnpj = somenteDigitos(campos.cpfCnpj);
  const email = campos.email.trim();
  const telefone = telefoneParaEnviar(campos.telefone);

  if (!original) {
    const dados: ClienteNovo = { nome, cpfCnpj };
    if (email) dados.email = email;
    if (telefone) dados.telefone = telefone;
    if (campos.responsavelId) dados.responsavelMembroId = Number(campos.responsavelId);
    if (campos.entidadeId) dados.entidadeFaturadoraId = Number(campos.entidadeId);
    return { erros, dados };
  }

  const dados: ClienteUpdate = {};
  if (nome !== original.nome) dados.nome = nome;
  if (cpfCnpj !== original.cpfCnpj) dados.cpfCnpj = cpfCnpj;
  if (email !== (original.email ?? "")) dados.email = email === "" ? null : email;
  const foneOriginal = original.telefone ? telefoneParaEnviar(original.telefone) : "";
  if (telefone !== foneOriginal) dados.telefone = telefone === "" ? null : telefone;
  const responsavelOriginal = original.responsavelMembroId === null ? "" : String(original.responsavelMembroId);
  if (campos.responsavelId !== responsavelOriginal) {
    dados.responsavelMembroId = campos.responsavelId === "" ? null : Number(campos.responsavelId);
  }
  // Sem escolha de entidade (campo vazio) não há o que mudar: o cliente já tem a dele.
  if (campos.entidadeId && Number(campos.entidadeId) !== original.entidadeFaturadoraId) {
    dados.entidadeFaturadoraId = Number(campos.entidadeId);
  }
  if (campos.situacao && campos.situacao !== original.situacao) dados.situacao = campos.situacao;
  return { erros, dados };
}

export type AlvoDoCliente = keyof CamposDoCliente | "geral";

/**
 * Onde a recusa do servidor aparece: junto do campo, ou no aviso do topo (o limite do plano, por
 * exemplo). Responsável e entidade só têm campo quando o seletor está na tela; sem ele a mensagem
 * vai ao topo, para nunca sumir.
 */
export function alvoDaRecusaDoCliente(
  codigo: string | null,
  tela: { seletorDeResponsavel: boolean; seletorDeEntidade: boolean },
): AlvoDoCliente {
  if (codigo === "documento_invalido" || codigo === "documento_em_uso") return "cpfCnpj";
  if (codigo === "responsavel_invalido" && tela.seletorDeResponsavel) return "responsavelId";
  if (codigo === "entidade_invalida" && tela.seletorDeEntidade) return "entidadeId";
  return "geral";
}

export interface OpcaoDeResponsavel {
  valor: string;
  rotulo: string;
}

/**
 * Quem pode ser responsável: administradores e vendedores ativos. O responsável atual continua na
 * lista mesmo desativado (marcado), para a tela mostrar o valor verdadeiro do cadastro.
 */
export function opcoesDeResponsavel(
  membros: readonly Pick<Membro, "id" | "nome" | "email" | "perfil" | "ativo">[],
  atualId: number | null,
): OpcaoDeResponsavel[] {
  const nomeDe = (m: Pick<Membro, "nome" | "email">) => m.nome?.trim() || m.email;
  const possiveis = membros.filter((m) => m.ativo && (m.perfil === "administrador" || m.perfil === "vendedor"));
  const opcoes = possiveis.map((m) => ({ valor: String(m.id), rotulo: nomeDe(m) }));
  if (atualId !== null && !possiveis.some((m) => m.id === atualId)) {
    const atual = membros.find((m) => m.id === atualId);
    opcoes.push({ valor: String(atualId), rotulo: atual ? `${nomeDe(atual)} (inativo)` : "Responsável atual" });
  }
  return opcoes;
}
