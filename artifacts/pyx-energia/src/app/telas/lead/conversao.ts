// Converter lead em cliente: quando pode, o que o formulário pede e onde cada recusa aparece.
// Arquivo puro (sem React): testado com `node --test`. A tela de cliente reaproveita estas funções.
import type { ConversaoInput, Lead } from "@workspace/api-client-react";

export type LeadParaConversao = Pick<Lead, "etapa" | "clienteId">;

export function podeConverter(lead: LeadParaConversao): boolean {
  return lead.clienteId === null && (lead.etapa === "proposta_enviada" || lead.etapa === "assinatura");
}

/** Por que o botão não aparece (para explicar na ficha); null quando dá para converter. */
export function motivoDeNaoConverter(lead: LeadParaConversao): string | null {
  if (podeConverter(lead)) return null;
  if (lead.clienteId !== null) return "Este lead já virou cliente.";
  if (lead.etapa === "perdido") return "Um lead perdido não vira cliente. Mova-o para Proposta enviada ou Assinatura antes.";
  return "A conversão fica disponível a partir de Proposta enviada.";
}

export interface CamposDaConversao {
  nome: string;
  cpfCnpj: string;
  email: string;
  /** Id da entidade faturadora escolhida; vazio = a da própria empresa (o servidor escolhe). */
  entidadeId: string;
}

export type ErrosDaConversao = Partial<Record<keyof CamposDaConversao, string>>;

export function camposIniciaisDaConversao(lead: Pick<Lead, "name" | "cpfCnpj">): CamposDaConversao {
  return { nome: lead.name, cpfCnpj: lead.cpfCnpj ?? "", email: "", entidadeId: "" };
}

export interface ResultadoDaConversao {
  erros: ErrosDaConversao;
  /** Presente só quando não há erro. */
  dados?: ConversaoInput;
}

const FORMA_DE_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * `documentoDoLead` é o que a ficha recebeu do servidor: para o vendedor vem mascarado
 * (`***.456.789-**`). Mascarado e intocado, o campo não é um valor novo: não conta como erro e não
 * vai no pedido, e o servidor usa o documento guardado no lead ("o que fica de fora vem do lead").
 */
export function validarConversao(campos: CamposDaConversao, documentoDoLead?: string | null): ResultadoDaConversao {
  const erros: ErrosDaConversao = {};
  const nome = campos.nome.trim();
  const cpfCnpj = campos.cpfCnpj.trim();
  const email = campos.email.trim();
  const digitos = cpfCnpj.replace(/\D/g, "");
  const doLead = (documentoDoLead ?? "").trim();
  const mascaraIntocada = doLead.includes("*") && cpfCnpj === doLead;

  if (nome.length < 2) erros.nome = "O nome precisa de pelo menos 2 letras.";
  else if (nome.length > 120) erros.nome = "O nome pode ter até 120 letras.";
  if (mascaraIntocada) {
    // Sem erro: o documento do lead segue como está.
  } else if (digitos.length !== 11 && digitos.length !== 14) erros.cpfCnpj = "Informe o CPF (11 dígitos) ou o CNPJ (14 dígitos).";
  else if (cpfCnpj.length > 30) erros.cpfCnpj = "Confira o CPF ou o CNPJ.";
  if (email && (email.length > 254 || !FORMA_DE_EMAIL.test(email))) erros.email = "Confira o e-mail (nome@empresa.com.br).";

  if (Object.keys(erros).length > 0) return { erros };
  const dados: ConversaoInput = mascaraIntocada ? { nome } : { nome, cpfCnpj };
  if (email) dados.email = email;
  if (campos.entidadeId) dados.entidadeFaturadoraId = Number(campos.entidadeId);
  return { erros, dados };
}

/**
 * Onde a recusa do servidor aparece: no campo certo, ou no topo da folha (o limite do plano, por
 * exemplo). A entidade só tem campo quando o seletor está na tela; sem ele a mensagem vai ao topo.
 */
export function alvoDaRecusaDaConversao(
  codigo: string | null,
  tela: { seletorDeEntidade: boolean },
): "cpfCnpj" | "entidadeId" | "geral" {
  if (codigo === "documento_invalido" || codigo === "documento_em_uso") return "cpfCnpj";
  if (codigo === "entidade_invalida" && tela.seletorDeEntidade) return "entidadeId";
  return "geral";
}
