// O que o cartão de lead mostra, calculado a partir do lead da API. Arquivo puro (sem React):
// testado com `node --test`.
import type { Lead } from "@workspace/api-client-react";
import type { Tom } from "../../componentes/Etiqueta.tsx";
import { dinheiro, data, telefone } from "../../lib/formato.ts";

export type DadosDoCartao = Pick<
  Lead,
  "name" | "phone" | "company" | "origem" | "averageBill" | "diasParado" | "responsavelMembroId" | "proximaAcao"
>;

export interface ContextoDoCartao {
  /** Dias sem movimentação a partir dos quais o lead é "parado" (configuração da empresa). */
  diasLeadParado: number;
  /** Só o administrador vê "Sem responsável" (para o vendedor todo lead é dele). */
  administrador: boolean;
}

export interface LinhasDoCartao {
  titulo: string;
  subtitulo: string;
  etiquetas: { texto: string; tom: Tom }[];
  proximaAcao: string | null;
}

const DIA_MS = 86_400_000;

function quando(em: string, agora: Date): string | null {
  const dia = new Date(em);
  if (Number.isNaN(dia.getTime())) return null;
  if (data(dia) === data(agora)) return "hoje";
  if (dia.getTime() < agora.getTime()) return `atrasada (${data(dia)})`;
  if (data(dia) === data(new Date(agora.getTime() + DIA_MS))) return "amanhã";
  return data(dia);
}

export function linhasDoCartao(lead: DadosDoCartao, agora: Date, contexto: ContextoDoCartao): LinhasDoCartao {
  const etiquetas: LinhasDoCartao["etiquetas"] = [];

  if (lead.diasParado !== null && lead.diasParado !== undefined) {
    const dias = lead.diasParado;
    etiquetas.push({
      texto: `Parado há ${dias} ${dias === 1 ? "dia" : "dias"}`,
      tom: dias >= contexto.diasLeadParado * 2 ? "vermelho" : "ambar",
    });
  }
  if (lead.origem.trim()) etiquetas.push({ texto: lead.origem.trim(), tom: "neutro" });
  if (contexto.administrador && lead.responsavelMembroId === null) {
    etiquetas.push({ texto: "Sem responsável", tom: "ambar" });
  }
  if (lead.averageBill !== null && lead.averageBill !== undefined) {
    etiquetas.push({ texto: `Conta ${dinheiro(lead.averageBill)}`, tom: "neutro" });
  }

  let proximaAcao: string | null = null;
  if (lead.proximaAcao) {
    const quandoFica = quando(lead.proximaAcao.em, agora);
    proximaAcao = quandoFica ? `${lead.proximaAcao.titulo} · ${quandoFica}` : lead.proximaAcao.titulo;
  }

  const empresa = lead.company?.trim();
  const fone = telefone(lead.phone);
  return {
    titulo: lead.name,
    subtitulo: empresa ? `${fone} · ${empresa}` : fone,
    etiquetas,
    proximaAcao,
  };
}
