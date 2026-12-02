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
