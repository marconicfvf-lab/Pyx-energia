// O que mudar de etapa pede, e o que o servidor recusa. Arquivo puro (sem React): testado com
// `node --test`. Usado pela folha de etapa (ficha do lead e menu do cartão da lista).
import type { EtapaInput, LeadEtapa } from "@workspace/api-client-react";
import { ETAPAS } from "../../lib/etapas.ts";
import type { Tom } from "../../componentes/Etiqueta.tsx";

export const TEXTO_CONVERTA_ANTES = "Converta em cliente antes";
export const LIMITE_DA_OBSERVACAO = 500;

export interface LeadParaEtapa {
  etapa: LeadEtapa;
  clienteId: number | null;
}

export type SituacaoDaEtapa = "feita" | "atual" | "proxima";

export interface OpcaoDeEtapa {
  id: LeadEtapa;
  rotulo: string;
  tom: Tom;
  atual: boolean;
  /** Antes da etapa atual, a atual, depois dela (para desenhar o passo). */
  situacao: SituacaoDaEtapa;
  /** Não dá para escolher: é a atual, ou é "Cliente ativo" sem cliente. */
  desabilitada: boolean;
  explicacao: string | null;
}

export function opcoesDeEtapa(lead: LeadParaEtapa): OpcaoDeEtapa[] {
  const posicaoAtual = ETAPAS.findIndex((e) => e.id === lead.etapa);
  return ETAPAS.map((e, i) => {
    const atual = e.id === lead.etapa;
    const semCliente = e.id === "cliente_ativo" && lead.clienteId === null && !atual;
    return {
      id: e.id,
      rotulo: e.rotulo,
      tom: e.tom,
      atual,
      // Lead perdido não "cumpriu" as etapas de antes: nenhuma ganha a marca de feita.
      situacao: atual ? "atual" : lead.etapa !== "perdido" && i < posicaoAtual ? "feita" : "proxima",
      desabilitada: atual || semCliente,
      explicacao: semCliente ? TEXTO_CONVERTA_ANTES : null,
    };
  });
}

export interface CamposDaMudanca {
  alvo: LeadEtapa;
  motivo: string;
  observacao: string;
}

export interface ErrosDaMudanca {
  motivo?: string;
  observacao?: string;
}

export interface ResultadoDaMudanca {
  erros: ErrosDaMudanca;
  /** Presente só quando não há erro. */
  dados?: EtapaInput;
}

export function validarMudancaDeEtapa(
  campos: CamposDaMudanca,
  contexto: { motivosPerda: readonly string[] },
): ResultadoDaMudanca {
  if (campos.alvo !== "perdido") return { erros: {}, dados: { etapa: campos.alvo } };

  const erros: ErrosDaMudanca = {};
  const motivo = campos.motivo.trim();
  const observacao = campos.observacao.trim();
  if (!motivo) erros.motivo = "Escolha o motivo da perda.";
  else if (!contexto.motivosPerda.includes(motivo)) erros.motivo = "Escolha um dos motivos da lista.";
  if (observacao.length > LIMITE_DA_OBSERVACAO) {
    erros.observacao = `A observação pode ter até ${LIMITE_DA_OBSERVACAO} caracteres.`;
  }
  if (Object.keys(erros).length > 0) return { erros };

  const dados: EtapaInput = { etapa: "perdido", motivoPerda: motivo };
  if (observacao) dados.observacaoPerda = observacao;
  return { erros, dados };
}

/** Onde a recusa do servidor aparece: junto do motivo, ou no topo da folha. */
export function alvoDaRecusaDaEtapa(codigo: string | null): "motivo" | "geral" {
  return codigo === "motivo_obrigatorio" || codigo === "motivo_invalido" ? "motivo" : "geral";
}
