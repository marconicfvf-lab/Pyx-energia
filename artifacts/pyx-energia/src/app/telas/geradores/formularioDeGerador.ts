// O formulário do gerador (cadastro e edição pelo administrador): campos, conferência local, corpo
// da API (na edição, só o que mudou) e onde cada recusa do servidor aparece. Arquivo puro (sem
// React): testado com `node --test`.
import type { CadastroSituacao, Gerador, GeradorNovo, GeradorUpdate, Usina } from "@workspace/api-client-react";
import { percentual } from "../../lib/formato.ts";
import { mascararEntrada, somenteDigitos } from "../clientes/documento.ts";
import { mascararTelefone, telefoneParaEnviar } from "../leads/formulario.ts";
import {
  LIMITES,
  lerPercentual,
  margemDaUsinaPassaDoTeto,
  mensagemDoGeradorAbaixoDaUsina,
  mensagemDoPisoAcimaDaMargem,
} from "./margens.ts";
import { textoDoNumero } from "../../lib/numeroBr.ts";

export interface CamposDoGerador {
  nome: string;
  /** Com a máscara do CNPJ; vazio quando não há. */
  cnpj: string;
  contatoNome: string;
  contatoEmail: string;
  contatoTelefone: string;
  /** Só na edição. */
  situacao: CadastroSituacao | "";
  /** Como a pessoa digitou ("30,5"). */
  margemPadrao: string;
  pisoSpreadPadrao: string;
}

export type ErrosDoGerador = Partial<Record<keyof CamposDoGerador, string>>;

export const CAMPOS_VAZIOS_DO_GERADOR: CamposDoGerador = {
  nome: "",
  cnpj: "",
  contatoNome: "",
  contatoEmail: "",
  contatoTelefone: "",
  situacao: "",
  margemPadrao: "",
  pisoSpreadPadrao: "",
};

export function camposDoGerador(g: Gerador): CamposDoGerador {
  return {
    nome: g.nome,
    cnpj: g.cnpj ? mascararEntrada(g.cnpj) : "",
    contatoNome: g.contatoNome ?? "",
    contatoEmail: g.contatoEmail ?? "",
    contatoTelefone: g.contatoTelefone ? mascararTelefone(g.contatoTelefone) : "",
    situacao: g.situacao,
    margemPadrao: textoDoNumero(g.margemPadrao),
    pisoSpreadPadrao: textoDoNumero(g.pisoSpreadPadrao),
  };
}

/** O que da usina importa para conferir o novo padrão do gerador. */
export type UsinaParaConferir = Pick<Usina, "nome" | "margemMaxima" | "pisoSpread">;

export type ContextoDoGerador =
  | { modo: "criar" }
  /** `usinas`: as do gerador, para avisar antes quando o novo padrão deixaria uma delas com piso acima da margem. */
  | { modo: "editar"; original: Gerador; usinas?: readonly UsinaParaConferir[] };

export interface ResultadoDoGerador<Dados> {
  erros: ErrosDoGerador;
  /** Presente só quando não há erro. Na edição, `{}` quer dizer que nada mudou. */
  dados?: Dados;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface Numeros {
  margem?: number;
  piso?: number;
}

function conferir(campos: CamposDoGerador, usinas: readonly UsinaParaConferir[]): { erros: ErrosDoGerador; numeros: Numeros } {
  const erros: ErrosDoGerador = {};
  const numeros: Numeros = {};

  const nome = campos.nome.trim();
  if (nome.length < 2) erros.nome = "Informe o nome do gerador.";
  else if (nome.length > LIMITES.nome) erros.nome = `O nome pode ter até ${LIMITES.nome} caracteres.`;

  const digitos = somenteDigitos(campos.cnpj);
  if (digitos !== "" && digitos.length !== LIMITES.digitosDoCnpj) {
    erros.cnpj = `Informe o CNPJ com ${LIMITES.digitosDoCnpj} dígitos ou deixe em branco.`;
  }

  if (campos.contatoNome.trim().length > LIMITES.contatoNome) {
    erros.contatoNome = `O nome do contato pode ter até ${LIMITES.contatoNome} caracteres.`;
  }
  const email = campos.contatoEmail.trim();
  if (email !== "" && (!EMAIL.test(email) || email.length > LIMITES.contatoEmail)) {
    erros.contatoEmail = "Informe um e-mail válido.";
  }

  const margem = lerPercentual(campos.margemPadrao);
  if (margem.ok) numeros.margem = margem.valor;
  else erros.margemPadrao = margem.erro;
  const piso = lerPercentual(campos.pisoSpreadPadrao);
  if (piso.ok) numeros.piso = piso.valor;
  else erros.pisoSpreadPadrao = piso.erro;

  if (numeros.margem !== undefined && numeros.piso !== undefined) {
    const acima = mensagemDoPisoAcimaDaMargem(numeros.margem, numeros.piso);
    if (acima) erros.pisoSpreadPadrao = acima;
    else Object.assign(erros, conferirUsinas(numeros.margem, numeros.piso, usinas));
  }
  return { erros, numeros };
}

/**
 * O banco recusa quando uma usina ficaria com margem própria acima da do gerador (teto, migração
 * 0008) ou com piso efetivo acima da margem efetiva: avisa antes, citando a usina.
 */
function conferirUsinas(margem: number, piso: number, usinas: readonly UsinaParaConferir[]): ErrosDoGerador {
  const erros: ErrosDoGerador = {};
  for (const u of usinas) {
    if (u.margemMaxima !== null && margemDaUsinaPassaDoTeto(u.margemMaxima, margem)) {
      erros.margemPadrao ??= mensagemDoGeradorAbaixoDaUsina(u.nome, u.margemMaxima, margem);
      continue;
    }
    if (u.margemMaxima !== null && u.pisoSpread !== null) continue; // não depende do gerador
    const margemDela = u.margemMaxima ?? margem;
    const pisoDela = u.pisoSpread ?? piso;
    if (pisoDela <= margemDela) continue;
    if (u.margemMaxima === null && !erros.margemPadrao) {
      erros.margemPadrao = `A usina "${u.nome}" ficaria com piso de spread (${percentual(pisoDela, 2)}) acima da margem herdada (${percentual(margemDela, 2)}).`;
    } else if (u.margemMaxima !== null && !erros.pisoSpreadPadrao) {
      erros.pisoSpreadPadrao = `A usina "${u.nome}" ficaria com piso de spread herdado (${percentual(pisoDela, 2)}) acima da margem própria dela (${percentual(margemDela, 2)}).`;
    }
  }
  return erros;
}

export function validarGerador(campos: CamposDoGerador, contexto: { modo: "criar" }): ResultadoDoGerador<GeradorNovo>;
export function validarGerador(
  campos: CamposDoGerador,
  contexto: { modo: "editar"; original: Gerador; usinas?: readonly UsinaParaConferir[] },
): ResultadoDoGerador<GeradorUpdate>;
export function validarGerador(
  campos: CamposDoGerador,
  contexto: ContextoDoGerador,
): ResultadoDoGerador<GeradorNovo> | ResultadoDoGerador<GeradorUpdate> {
  const { erros, numeros } = conferir(campos, contexto.modo === "editar" ? (contexto.usinas ?? []) : []);
  if (Object.keys(erros).length > 0) return { erros: ordenar(erros) };

  const nome = campos.nome.trim();
  const cnpj = somenteDigitos(campos.cnpj);
  const contatoNome = campos.contatoNome.trim();
  const contatoEmail = campos.contatoEmail.trim();
  const telefone = telefoneParaEnviar(campos.contatoTelefone);
  const margemPadrao = numeros.margem!;
  const pisoSpreadPadrao = numeros.piso!;

  if (contexto.modo === "criar") {
    const dados: GeradorNovo = { nome, margemPadrao, pisoSpreadPadrao };
    if (cnpj) dados.cnpj = cnpj;
    if (contatoNome) dados.contatoNome = contatoNome;
    if (contatoEmail) dados.contatoEmail = contatoEmail;
    if (telefone) dados.contatoTelefone = telefone;
    return { erros, dados };
  }

  const o = contexto.original;
  const dados: GeradorUpdate = {};
  if (nome !== o.nome) dados.nome = nome;
  if (cnpj !== (o.cnpj ?? "")) dados.cnpj = cnpj === "" ? null : cnpj;
  if (contatoNome !== (o.contatoNome ?? "")) dados.contatoNome = contatoNome === "" ? null : contatoNome;
  if (contatoEmail !== (o.contatoEmail ?? "")) dados.contatoEmail = contatoEmail === "" ? null : contatoEmail;
  if (telefone !== telefoneParaEnviar(o.contatoTelefone ?? "")) dados.contatoTelefone = telefone === "" ? null : telefone;
  if (campos.situacao && campos.situacao !== o.situacao) dados.situacao = campos.situacao;
  if (margemPadrao !== o.margemPadrao) dados.margemPadrao = margemPadrao;
  if (pisoSpreadPadrao !== o.pisoSpreadPadrao) dados.pisoSpreadPadrao = pisoSpreadPadrao;
  return { erros, dados };
}

const ORDEM: readonly (keyof CamposDoGerador)[] = [
  "nome",
  "cnpj",
  "contatoNome",
  "contatoEmail",
  "contatoTelefone",
  "situacao",
  "margemPadrao",
  "pisoSpreadPadrao",
];

/** Os erros na ordem em que os campos aparecem (o primeiro recebe o foco). */
function ordenar(erros: ErrosDoGerador): ErrosDoGerador {
  return Object.fromEntries(ORDEM.filter((c) => erros[c]).map((c) => [c, erros[c]]));
}

export type AlvoDoGerador = keyof CamposDoGerador | "geral";

/** Onde a recusa do servidor aparece: margem e piso junto do piso, o CNPJ junto do CNPJ, o resto no topo. */
export function alvoDaRecusaDoGerador(codigo: string | null): AlvoDoGerador {
  if (codigo === "valores_invalidos") return "pisoSpreadPadrao";
  if (codigo === "documento_invalido" || codigo === "documento_em_uso") return "cnpj";
  return "geral";
}
