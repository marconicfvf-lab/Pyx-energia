// Tarefas (próxima ação) do lead: ordem, prazo em palavras e leitura do formulário.
// Arquivo puro (sem React): testado com `node --test`. Os prazos são lidos e mostrados no horário
// de Recife (UTC-3, sem horário de verão), como o resto do app.
import type { FollowUpTask, FollowUpTaskInput } from "@workspace/api-client-react";
import { data, horaDoDia } from "../../lib/formato.ts";
import type { Tom } from "../../componentes/Etiqueta.tsx";

const DIA_MS = 86_400_000;
const RECIFE_MS = 3 * 3_600_000;

/** As tarefas em aberto, a que vence primeiro no topo. */
export function ordenarTarefasAbertas(tarefas: readonly FollowUpTask[]): FollowUpTask[] {
  return tarefas
    .filter((t) => !t.completed)
    .sort((a, b) => new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime() || a.id - b.id);
}

export type SituacaoDoPrazo = "atrasada" | "hoje" | "futura";

export function situacaoDoPrazo(dueAt: string, agora: Date): SituacaoDoPrazo {
  const prazo = new Date(dueAt);
  if (Number.isNaN(prazo.getTime())) return "futura";
  if (prazo.getTime() < agora.getTime()) return "atrasada";
  return data(prazo) === data(agora) ? "hoje" : "futura";
}

export function tomDoPrazo(dueAt: string, agora: Date): Tom {
  const situacao = situacaoDoPrazo(dueAt, agora);
  return situacao === "atrasada" ? "vermelho" : situacao === "hoje" ? "ambar" : "neutro";
}

/** `hoje, 17:00`, `amanhã, 09:00`, `10/12/2026, 09:00` ou `atrasada (01/12/2026, 09:00)`. */
export function textoDoPrazo(dueAt: string, agora: Date): string {
  const prazo = new Date(dueAt);
  if (Number.isNaN(prazo.getTime())) return "—";
  const quando = `${data(prazo)}, ${horaDoDia(prazo)}`;
  const situacao = situacaoDoPrazo(dueAt, agora);
  if (situacao === "atrasada") return `atrasada (${quando})`;
  if (situacao === "hoje") return `hoje, ${horaDoDia(prazo)}`;
  if (data(prazo) === data(new Date(agora.getTime() + DIA_MS))) return `amanhã, ${horaDoDia(prazo)}`;
  return quando;
}

const FORMA_DO_PRAZO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

/** O valor do campo `datetime-local` ("2026-12-05T09:00", horário de Recife) em ISO; null se não for data. */
export function prazoParaIso(valor: string): string | null {
  if (!FORMA_DO_PRAZO.test(valor)) return null;
  const prazo = new Date(`${valor}:00-03:00`);
  return Number.isNaN(prazo.getTime()) ? null : prazo.toISOString();
}

function doisDigitos(n: number): string {
  return String(n).padStart(2, "0");
}

/** Amanhã às 9h (horário de Recife), no formato do campo `datetime-local`. */
export function prazoPadrao(agora: Date): string {
  const recife = new Date(agora.getTime() - RECIFE_MS);
  const amanha = new Date(Date.UTC(recife.getUTCFullYear(), recife.getUTCMonth(), recife.getUTCDate() + 1));
  return `${amanha.getUTCFullYear()}-${doisDigitos(amanha.getUTCMonth() + 1)}-${doisDigitos(amanha.getUTCDate())}T09:00`;
}

export interface ErrosDaTarefa {
  titulo?: string;
  prazo?: string;
}

export function validarTarefa(campos: { titulo: string; prazo: string }): {
  erros: ErrosDaTarefa;
  dados?: FollowUpTaskInput;
} {
  const erros: ErrosDaTarefa = {};
  const titulo = campos.titulo.trim();
  const prazo = prazoParaIso(campos.prazo);
  if (!titulo) erros.titulo = "Diga o que precisa ser feito.";
  if (!prazo) erros.prazo = "Escolha o dia e a hora.";
  if (Object.keys(erros).length > 0 || !prazo) return { erros };
  return { erros, dados: { title: titulo, dueAt: prazo } };
}
