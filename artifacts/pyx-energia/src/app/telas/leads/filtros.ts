// Os filtros da tela de leads, guardados na URL (`?etapa=perdido&responsavel=sem`): o botão
// "voltar" do celular devolve a mesma aba e os mesmos filtros. Arquivo puro (sem React):
// testado com `node --test`.
import type { LeadEtapa } from "@workspace/api-client-react";
import { ETAPAS } from "../../lib/etapas.ts";

/** "todos", "sem" (leads sem responsável) ou o id do membro responsável. */
export type FiltroDeResponsavel = "todos" | "sem" | number;

export interface Filtros {
  etapa: LeadEtapa;
  busca: string;
  responsavel: FiltroDeResponsavel;
  /** Vazio = todas as origens. */
  origem: string;
}

export const ETAPA_PADRAO: LeadEtapa = "novo_lead";

export const FILTROS_PADRAO: Filtros = { etapa: ETAPA_PADRAO, busca: "", responsavel: "todos", origem: "" };

// Limites do contrato da API (`origem` até 80 caracteres); a busca não passa de 100.
const MAXIMO_ORIGEM = 80;
const MAXIMO_BUSCA = 100;
const MAIOR_ID = 2_147_483_647;

function lerEtapa(valor: string | null): LeadEtapa {
  return ETAPAS.find((e) => e.id === valor)?.id ?? ETAPA_PADRAO;
}

function lerResponsavel(valor: string | null): FiltroDeResponsavel {
  if (valor === "sem") return "sem";
  if (valor !== null && /^[1-9]\d{0,9}$/.test(valor)) {
    const id = Number(valor);
    if (id <= MAIOR_ID) return id;
  }
  return "todos";
}

/** Lê os filtros da query string (com ou sem o `?`). O que for inválido cai no padrão. */
export function lerFiltros(search: string): Filtros {
  const params = new URLSearchParams(search);
  return {
    etapa: lerEtapa(params.get("etapa")),
    busca: (params.get("busca") ?? "").slice(0, MAXIMO_BUSCA),
    responsavel: lerResponsavel(params.get("responsavel")),
    origem: (params.get("origem") ?? "").slice(0, MAXIMO_ORIGEM),
  };
}

/** A query string dos filtros (com `?`), só com o que difere do padrão; vazia se tudo é padrão. */
export function escreverFiltros(f: Filtros): string {
  const params = new URLSearchParams();
  if (f.etapa !== ETAPA_PADRAO) params.set("etapa", f.etapa);
  if (f.busca) params.set("busca", f.busca);
  if (f.responsavel !== "todos") params.set("responsavel", String(f.responsavel));
  if (f.origem) params.set("origem", f.origem);
  const texto = params.toString();
  return texto ? `?${texto}` : "";
}

/**
 * O termo que vai para a busca da API (nome ou telefone). O telefone é guardado só com dígitos:
 * quem digita "(81) 99999-0001" busca por "81999990001". Poucos dígitos soltos ("12") seguem
 * como texto. Vazio vira `undefined` (sem filtro).
 */
export function termoDeBusca(busca: string): string | undefined {
  const texto = busca.trim();
  if (!texto) return undefined;
  if (/^[\d\s().+-]+$/.test(texto)) {
    const digitos = texto.replace(/\D/g, "");
    if (digitos.length >= 3) return digitos;
  }
  return texto;
}

/** Algum filtro além da aba de etapa (busca, responsável ou origem). */
export function filtrando(f: Filtros): boolean {
  return f.busca.trim() !== "" || f.responsavel !== FILTROS_PADRAO.responsavel || f.origem !== "";
}

/**
 * Se a lista vem só da etapa da aba. No celular sem filtro, sim (as contagens das abas vêm do
 * resumo). Com qualquer filtro, ou no quadro do computador, não: vêm todas as etapas, agrupadas
 * aqui, e as contagens das abas saem da lista filtrada.
 */
export function consultaComEtapa(f: Filtros, grande: boolean): boolean {
  return !grande && !filtrando(f);
}

/**
 * Os leads que a aba mostra: sempre só os da etapa dela, venha a lista de uma etapa só ou de todas.
 * Ao trocar de aba a lista da etapa anterior fica na tela até a nova chegar; sem este filtro os
 * cartões dela apareceriam sob o nome da etapa nova.
 */
export function leadsDaAba<T extends { etapa: LeadEtapa }>(leads: readonly T[], etapa: LeadEtapa): T[] {
  return leads.filter((l) => l.etapa === etapa);
}

/** Quantos leads da lista há em cada etapa (zero nas que não têm). */
export function contarPorEtapa(leads: readonly { etapa: LeadEtapa }[]): Record<LeadEtapa, number> {
  const contagens = Object.fromEntries(ETAPAS.map((e) => [e.id, 0])) as Record<LeadEtapa, number>;
  for (const lead of leads) if (lead.etapa in contagens) contagens[lead.etapa] += 1;
  return contagens;
}

/** A aba atual, se tem resultado; senão a primeira etapa do funil que tem; senão a atual. */
export function etapaComResultado(atual: LeadEtapa, contagens: Record<LeadEtapa, number>): LeadEtapa {
  if ((contagens[atual] ?? 0) > 0) return atual;
  return ETAPAS.find((e) => (contagens[e.id] ?? 0) > 0)?.id ?? atual;
}
