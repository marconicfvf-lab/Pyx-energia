import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { montarLinhaDoTempo } from "./linhaDoTempo.ts";

type Atividade = Parameters<typeof montarLinhaDoTempo>[0][number];
type Tarefa = Parameters<typeof montarLinhaDoTempo>[1][number];

function atividade(extra: Partial<Atividade> & Pick<Atividade, "id" | "type">): Atividade {
  return { leadId: 1, content: `conteúdo ${extra.id}`, authorId: null, createdAt: "2026-12-01T10:00:00.000Z", ...extra };
}

function tarefa(extra: Partial<Tarefa> & Pick<Tarefa, "id">): Tarefa {
  return {
    leadId: 1,
    title: `tarefa ${extra.id}`,
    dueAt: "2026-12-05T12:00:00.000Z",
    completed: false,
    completedAt: null,
    assignedTo: null,
    createdAt: "2026-11-30T10:00:00.000Z",
    updatedAt: "2026-11-30T10:00:00.000Z",
    ...extra,
  };
}

describe("montarLinhaDoTempo", () => {
  it("traduz os cinco tipos do brief", () => {
    const itens = montarLinhaDoTempo(
      [
        atividade({ id: 1, type: "nota", createdAt: "2026-12-01T10:00:00.000Z" }),
        atividade({ id: 2, type: "ligacao", createdAt: "2026-12-01T11:00:00.000Z" }),
        atividade({ id: 3, type: "mudanca_etapa", createdAt: "2026-12-01T12:00:00.000Z" }),
        atividade({ id: 4, type: "mudanca_responsavel", createdAt: "2026-12-01T13:00:00.000Z" }),
      ],
      [tarefa({ id: 9, completed: true, completedAt: "2026-12-01T14:00:00.000Z" })],
    );
    assert.deepEqual(
      itens.map((i) => i.rotulo),
      ["Tarefa concluída", "Responsável", "Etapa", "Ligação", "Nota"],
    );
    assert.deepEqual(
      itens.map((i) => i.tipo),
      ["tarefa", "responsavel", "etapa", "ligacao", "nota"],
    );
  });

  it("WhatsApp e e-mail (que a API também registra) têm o rótulo certo", () => {
    const itens = montarLinhaDoTempo(
      [atividade({ id: 1, type: "whatsapp" }), atividade({ id: 2, type: "email", createdAt: "2026-12-01T09:00:00.000Z" })],
      [],
    );
    assert.deepEqual(itens.map((i) => i.rotulo), ["WhatsApp", "E-mail"]);
  });

  it("mais nova primeiro, misturando atividades e tarefas concluídas", () => {
    const itens = montarLinhaDoTempo(
      [
        atividade({ id: 1, type: "nota", createdAt: "2026-12-01T10:00:00.000Z" }),
        atividade({ id: 2, type: "nota", createdAt: "2026-12-03T10:00:00.000Z" }),
      ],
      [tarefa({ id: 5, completed: true, completedAt: "2026-12-02T10:00:00.000Z" })],
    );
    assert.deepEqual(itens.map((i) => i.chave), ["atividade-2", "tarefa-5", "atividade-1"]);
  });

  it("tarefa aberta não entra", () => {
    const itens = montarLinhaDoTempo([], [tarefa({ id: 1 }), tarefa({ id: 2, completed: true, completedAt: "2026-12-02T10:00:00.000Z" })]);
    assert.deepEqual(itens.map((i) => i.chave), ["tarefa-2"]);
  });

  it("tarefa concluída sem data de conclusão usa a última atualização", () => {
    const itens = montarLinhaDoTempo(
      [atividade({ id: 1, type: "nota", createdAt: "2026-12-01T10:00:00.000Z" })],
      [tarefa({ id: 2, completed: true, completedAt: null, updatedAt: "2026-12-04T10:00:00.000Z" })],
    );
    assert.equal(itens[0]?.chave, "tarefa-2");
    assert.equal(itens[0]?.em, "2026-12-04T10:00:00.000Z");
  });

  it("o texto da tarefa concluída é o título; o da atividade é o conteúdo", () => {
    const itens = montarLinhaDoTempo(
      [atividade({ id: 1, type: "nota", content: "Pediu proposta" })],
      [tarefa({ id: 2, title: "Ligar de volta", completed: true, completedAt: "2026-12-05T10:00:00.000Z" })],
    );
    assert.deepEqual(itens.map((i) => i.texto), ["Ligar de volta", "Pediu proposta"]);
  });

  it("no mesmo instante, o registro de id maior vem primeiro, e a atividade antes da tarefa", () => {
    const igual = "2026-12-01T10:00:00.000Z";
    const itens = montarLinhaDoTempo(
      [atividade({ id: 1, type: "nota", createdAt: igual }), atividade({ id: 2, type: "nota", createdAt: igual })],
      [tarefa({ id: 3, completed: true, completedAt: igual })],
    );
    assert.deepEqual(itens.map((i) => i.chave), ["atividade-2", "atividade-1", "tarefa-3"]);
  });

  it("não altera as listas recebidas e aceita listas vazias", () => {
    const atividades = [atividade({ id: 1, type: "nota", createdAt: "2026-12-01T10:00:00.000Z" }), atividade({ id: 2, type: "nota", createdAt: "2026-12-02T10:00:00.000Z" })];
    montarLinhaDoTempo(atividades, []);
    assert.deepEqual(atividades.map((a) => a.id), [1, 2]);
    assert.deepEqual(montarLinhaDoTempo([], []), []);
  });
});
