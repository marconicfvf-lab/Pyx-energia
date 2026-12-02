// Histórico do lead: atividades da API e tarefas concluídas numa lista só, a mais nova primeiro.
// Arquivo puro (sem React): testado com `node --test`.
import type { Activity, FollowUpTask } from "@workspace/api-client-react";

export type TipoDoItem = "nota" | "ligacao" | "whatsapp" | "email" | "etapa" | "responsavel" | "tarefa";

export interface ItemDaLinhaDoTempo {
  /** Estável entre renders (`atividade-12`, `tarefa-3`). */
  chave: string;
  tipo: TipoDoItem;
  /** O tipo em português: "Nota", "Ligação", "Etapa", "Responsável", "Tarefa concluída". */
  rotulo: string;
  texto: string;
  /** ISO 8601. */
  em: string;
}

const DO_TIPO_DA_ATIVIDADE: Record<Activity["type"], { tipo: TipoDoItem; rotulo: string }> = {
  nota: { tipo: "nota", rotulo: "Nota" },
  ligacao: { tipo: "ligacao", rotulo: "Ligação" },
  whatsapp: { tipo: "whatsapp", rotulo: "WhatsApp" },
  email: { tipo: "email", rotulo: "E-mail" },
  mudanca_etapa: { tipo: "etapa", rotulo: "Etapa" },
  mudanca_responsavel: { tipo: "responsavel", rotulo: "Responsável" },
};

function instante(em: string): number {
  const t = new Date(em).getTime();
  return Number.isNaN(t) ? 0 : t;
}

interface Ordenavel {
  item: ItemDaLinhaDoTempo;
  t: number;
  /** 0 para atividade, 1 para tarefa (no mesmo instante, a atividade vem antes). */
  grupo: number;
  id: number;
}

export function montarLinhaDoTempo(
  atividades: readonly Activity[],
  tarefas: readonly FollowUpTask[],
): ItemDaLinhaDoTempo[] {
  const lista: Ordenavel[] = [];
  for (const a of atividades) {
    const tipo = DO_TIPO_DA_ATIVIDADE[a.type] ?? { tipo: "nota" as const, rotulo: a.type };
    lista.push({
      item: { chave: `atividade-${a.id}`, tipo: tipo.tipo, rotulo: tipo.rotulo, texto: a.content, em: a.createdAt },
      t: instante(a.createdAt),
      grupo: 0,
      id: a.id,
    });
  }
  for (const t of tarefas) {
    if (!t.completed) continue;
    const em = t.completedAt ?? t.updatedAt;
    lista.push({
      item: { chave: `tarefa-${t.id}`, tipo: "tarefa", rotulo: "Tarefa concluída", texto: t.title, em },
      t: instante(em),
      grupo: 1,
      id: t.id,
    });
  }
  lista.sort((a, b) => b.t - a.t || a.grupo - b.grupo || b.id - a.id);
  return lista.map((o) => o.item);
}
