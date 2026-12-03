// Edição dos dados do lead: campos do formulário, o que mudou e onde cada recusa aparece.
// Arquivo puro (sem React): testado com `node --test`. Reaproveita a máscara de telefone e o valor
// em reais do cadastro.
import type { BrazilState, Lead, LeadUpdate } from "@workspace/api-client-react";
import { lerValorEmReais, mascararTelefone, telefoneParaEnviar } from "../leads/formulario.ts";

export type LeadParaEdicao = Pick<
  Lead,
  "name" | "phone" | "customerType" | "cpfCnpj" | "company" | "state" | "city" | "distributor" | "averageBill" | "notes"
>;

export interface CamposDoLead {
  nome: string;
  telefone: string;
  /** "", "CPF" ou "CNPJ". */
  tipo: string;
  documento: string;
  empresa: string;
  uf: string;
  cidade: string;
  distribuidora: string;
  /** Como a pessoa digita ("1.234,56"). */
  valorDaConta: string;
  observacoes: string;
}

export type ErrosDoLead = Partial<Record<keyof CamposDoLead, string>>;

export function camposDoLead(lead: LeadParaEdicao): CamposDoLead {
  return {
    nome: lead.name,
    telefone: mascararTelefone(lead.phone),
    tipo: lead.customerType ?? "",
    documento: lead.cpfCnpj ?? "",
    empresa: lead.company ?? "",
    uf: lead.state ?? "",
    cidade: lead.city ?? "",
    distribuidora: lead.distributor ?? "",
    valorDaConta: lead.averageBill === null || lead.averageBill === undefined ? "" : lead.averageBill.toFixed(2).replace(".", ","),
    observacoes: lead.notes ?? "",
  };
}

/** O número do CPF/CNPJ como está no lead, ou null quando não há (o tipo de pessoa é outro dado). */
export function documentoParaExibir(lead: Pick<Lead, "cpfCnpj">): string | null {
  return lead.cpfCnpj?.trim() || null;
}

/** O servidor devolve o documento mascarado (`***.456.789-**`) a quem não é administrador. */
function estaMascarado(documento: string): boolean {
  return documento.includes("*");
}

export interface ResultadoDaEdicao {
  erros: ErrosDoLead;
  /** Presente só quando não há erro; só traz o que mudou (vazio = nada mudou). */
  dados?: LeadUpdate;
}

function entre(texto: string, minimo: number, maximo: number): boolean {
  return texto.length >= minimo && texto.length <= maximo;
}

/** Texto opcional: vazio vira null; só entra em `dados` se for diferente do que o lead já tem. */
function opcional(
  dados: Record<string, unknown>,
  chave: string,
  novo: string,
  atual: string | null | undefined,
): void {
  const valor = novo === "" ? null : novo;
  if (valor !== (atual ?? null)) dados[chave] = valor;
}

export function validarEdicao(
  campos: CamposDoLead,
  original: LeadParaEdicao,
  contexto: { ufsValidas: readonly string[] },
): ResultadoDaEdicao {
  const erros: ErrosDoLead = {};
  const nome = campos.nome.trim();
  const telefone = telefoneParaEnviar(campos.telefone);
  const documento = campos.documento.trim();
  const empresa = campos.empresa.trim();
  const uf = campos.uf.trim().toUpperCase();
  const cidade = campos.cidade.trim();
  const distribuidora = campos.distribuidora.trim();
  const observacoes = campos.observacoes.trim();
  const valor = lerValorEmReais(campos.valorDaConta);

  if (!entre(nome, 2, 200)) erros.nome = "O nome precisa de pelo menos 2 letras.";
  if (telefone.length < 10) erros.telefone = "Informe o telefone com DDD, por exemplo (81) 99999-0001.";
  // Documento mascarado só passa como está (intocado, e então nem é enviado): a máscara nunca vira valor novo.
  const mascaraIntocada = estaMascarado(documento) && documento === (original.cpfCnpj ?? "").trim();
  if (estaMascarado(documento) && !mascaraIntocada) {
    erros.documento = "Digite o CPF ou o CNPJ inteiro, ou deixe o campo como está.";
  } else if (documento && !entre(documento, 5, 30)) {
    erros.documento = "Confira o CPF ou o CNPJ.";
  }
  if (empresa && !entre(empresa, 2, 200)) erros.empresa = "O nome da empresa precisa de pelo menos 2 letras.";
  if (uf && !contexto.ufsValidas.includes(uf)) erros.uf = "UF inválida. Use a sigla do estado, por exemplo PE.";
  if (cidade && !entre(cidade, 2, 120)) erros.cidade = "A cidade precisa de pelo menos 2 letras.";
  if (distribuidora.length > 120) erros.distribuidora = "A distribuidora pode ter até 120 letras.";
  if (valor === null) erros.valorDaConta = "Digite o valor da conta em reais, por exemplo 1.234,56.";
  if (observacoes.length > 5000) erros.observacoes = "As observações são grandes demais (no máximo 5.000 caracteres).";

  if (Object.keys(erros).length > 0) return { erros };

  const dados: Record<string, unknown> = {};
  if (nome !== original.name) dados.name = nome;
  if (telefone !== telefoneParaEnviar(original.phone)) dados.phone = telefone;
  const tipo = campos.tipo === "CPF" || campos.tipo === "CNPJ" ? campos.tipo : null;
  if (tipo !== (original.customerType ?? null)) dados.customerType = tipo;
  if (!mascaraIntocada) opcional(dados, "cpfCnpj", documento, original.cpfCnpj);
  opcional(dados, "company", empresa, original.company);
  const ufNova = (uf || null) as BrazilState | null;
  if (ufNova !== (original.state ?? null)) dados.state = ufNova;
  opcional(dados, "city", cidade, original.city);
  opcional(dados, "distributor", distribuidora, original.distributor);
  const conta = typeof valor === "number" ? valor : null;
  if (conta !== (original.averageBill ?? null)) dados.averageBill = conta;
  opcional(dados, "notes", observacoes, original.notes);
  return { erros, dados: dados as LeadUpdate };
}

/** Onde a recusa do servidor aparece: junto do telefone (inválido ou repetido), ou no topo da folha. */
export function alvoDaRecusaDaEdicao(codigo: string | null): "telefone" | "geral" {
  return codigo === "telefone_invalido" || codigo === "lead_ja_existe" || codigo === "contato_em_atendimento"
    ? "telefone"
    : "geral";
}
