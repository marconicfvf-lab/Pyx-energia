// Lógica do formulário de novo lead: máscara de telefone, valor em reais e conferência dos campos
// antes de enviar (o servidor confere de novo; aqui só se evita a ida e volta com dados que ele
// recusaria por forma). Arquivo puro (sem React): testado com `node --test`.
import type { LeadCadastro } from "@workspace/api-client-react";
import { lerNumeroBr } from "../../lib/numeroBr.ts";

export interface CamposDoCadastro {
  nome: string;
  telefone: string;
  origem: string;
  /** "", "CPF" ou "CNPJ". */
  tipo: string;
  documento: string;
  empresa: string;
  uf: string;
  cidade: string;
  /** Como a pessoa digitou ("1.234,56"). */
  valorDaConta: string;
  observacao: string;
}

export type ErrosDoCadastro = Partial<Record<keyof CamposDoCadastro, string>>;

/** Dígitos do telefone no formato nacional (DDD + número), sem zero na frente nem +55. */
function digitosNacionais(texto: string): string {
  let digitos = texto.replace(/\D/g, "").replace(/^0+/, "");
  if (digitos.length > 11 && digitos.startsWith("55")) digitos = digitos.slice(2);
  return digitos.slice(0, 11);
}

/** O que aparece no campo enquanto se digita: `(81) 99999-0001` (ou `(81) 3222-1000`). */
export function mascararTelefone(texto: string): string {
  const d = digitosNacionais(texto);
  if (d.length === 0) return "";
  const ddd = d.slice(0, 2);
  const resto = d.slice(2);
  if (resto.length === 0) return `(${ddd}`;
  if (resto.length <= 4) return `(${ddd}) ${resto}`;
  const corte = resto.length === 9 ? 5 : 4;
  return `(${ddd}) ${resto.slice(0, corte)}-${resto.slice(corte)}`;
}

/** O que vai para a API: só dígitos, com DDD (o servidor põe o 55 e confere o número). */
export function telefoneParaEnviar(texto: string): string {
  return digitosNacionais(texto);
}

/**
 * Valor em reais como se digita no Brasil: `1.234,56`, `1234,56`, `R$ 850`, com a mesma regra de
 * número do app inteiro (`lib/numeroBr.ts`: ponto só de milhar, sem zero à esquerda — "0.500" não
 * é 500). Também aceita ponto decimal com até 2 casas (`1234.56`, teclado em outro idioma). Vazio
 * dá `undefined` (sem valor); o que não for valor dá `null`.
 */
export function lerValorEmReais(texto: string): number | null | undefined {
  const limpo = texto.replace(/R\$/gi, "").replace(/\s/g, "");
  if (limpo === "") return undefined;
  const lido = lerNumeroBr(limpo, 2);
  if (lido.ok) return Math.round(lido.valor * 100) / 100;
  if (lido.motivo === "formato" && /^[1-9]\d*\.\d{1,2}$/.test(limpo)) return Number(limpo);
  return null;
}

export interface ContextoDoCadastro {
  /** O vendedor não escolhe a origem: o servidor marca a dele. */
  administrador: boolean;
  /** As siglas de UF aceitas pela API. */
  ufsValidas: readonly string[];
}

export interface ResultadoDaValidacao {
  erros: ErrosDoCadastro;
  /** Presente só quando não há erro. */
  dados?: LeadCadastro;
}

function entre(texto: string, minimo: number, maximo: number): boolean {
  return texto.length >= minimo && texto.length <= maximo;
}

export function validarCadastro(campos: CamposDoCadastro, contexto: ContextoDoCadastro): ResultadoDaValidacao {
  const erros: ErrosDoCadastro = {};
  const nome = campos.nome.trim();
  const telefone = telefoneParaEnviar(campos.telefone);
  const origem = campos.origem.trim();
  const documento = campos.documento.trim();
  const empresa = campos.empresa.trim();
  const uf = campos.uf.trim().toUpperCase();
  const cidade = campos.cidade.trim();
  const observacao = campos.observacao.trim();
  const valor = lerValorEmReais(campos.valorDaConta);

  if (!entre(nome, 2, 200)) erros.nome = "Informe o nome do lead (pelo menos 2 letras).";
  if (telefone.length < 10) erros.telefone = "Informe o telefone com DDD, por exemplo (81) 99999-0001.";
  if (contexto.administrador && !origem) erros.origem = "Escolha a origem do lead.";
  if (documento && !entre(documento, 5, 30)) erros.documento = "Confira o CPF ou o CNPJ.";
  if (empresa && !entre(empresa, 2, 200)) erros.empresa = "O nome da empresa precisa de pelo menos 2 letras.";
  if (uf && !contexto.ufsValidas.includes(uf)) erros.uf = "UF inválida. Use a sigla do estado, por exemplo PE.";
  if (cidade && !entre(cidade, 2, 120)) erros.cidade = "A cidade precisa de pelo menos 2 letras.";
  if (valor === null) erros.valorDaConta = "Digite o valor da conta em reais, por exemplo 1.234,56.";
  if (observacao.length > 5000) erros.observacao = "A observação é grande demais (no máximo 5.000 caracteres).";

  if (Object.keys(erros).length > 0) return { erros };

  const dados: LeadCadastro = { name: nome, phone: telefone };
  if (contexto.administrador) dados.origem = origem;
  if (campos.tipo === "CPF" || campos.tipo === "CNPJ") dados.customerType = campos.tipo;
  if (documento) dados.cpfCnpj = documento;
  if (empresa) dados.company = empresa;
  if (uf) dados.state = uf as LeadCadastro["state"];
  if (cidade) dados.city = cidade;
  if (typeof valor === "number") dados.averageBill = valor;
  if (observacao) dados.notes = observacao;
  return { erros, dados };
}
