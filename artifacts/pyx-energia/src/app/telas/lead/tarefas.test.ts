import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ordenarTarefasAbertas,
  prazoPadrao,
  prazoParaIso,
  situacaoDoPrazo,
  textoDoPrazo,
  validarTarefa,
} from "./tarefas.ts";

// 02/12/2026 12:00 em Recife (UTC-3)
const AGORA = new Date("2026-12-02T15:00:00Z");

function tarefa(id: number, dueAt: string, completed = false) {
  return {
    id,
    leadId: 1,
    title: `t${id}`,
    dueAt,
    completed,
    completedAt: null,
    assignedTo: null,
    createdAt: "2026-11-30T10:00:00.000Z",
    updatedAt: "2026-11-30T10:00:00.000Z",
  };
}

describe("ordenarTarefasAbertas", () => {
  it("só as abertas, a mais próxima primeiro", () => {
    const lista = ordenarTarefasAbertas([
      tarefa(1, "2026-12-09T12:00:00Z"),
      tarefa(2, "2026-12-01T12:00:00Z"),
      tarefa(3, "2026-12-03T12:00:00Z", true),
      tarefa(4, "2026-12-05T12:00:00Z"),
    ]);
    assert.deepEqual(lista.map((t) => t.id), [2, 4, 1]);
  });
});

describe("situacaoDoPrazo e textoDoPrazo", () => {
  it("atrasada, hoje, amanhã e mais adiante", () => {
    assert.equal(situacaoDoPrazo("2026-12-01T12:00:00Z", AGORA), "atrasada");
    assert.equal(situacaoDoPrazo("2026-12-02T20:00:00Z", AGORA), "hoje");
    assert.equal(situacaoDoPrazo("2026-12-03T12:00:00Z", AGORA), "futura");
    assert.equal(textoDoPrazo("2026-12-01T12:00:00Z", AGORA), "atrasada (01/12/2026, 09:00)");
    assert.equal(textoDoPrazo("2026-12-02T20:00:00Z", AGORA), "hoje, 17:00");
    assert.equal(textoDoPrazo("2026-12-03T12:00:00Z", AGORA), "amanhã, 09:00");
    assert.equal(textoDoPrazo("2026-12-10T12:00:00Z", AGORA), "10/12/2026, 09:00");
  });

  it("hoje mas já passou da hora conta como atrasada", () => {
    assert.equal(situacaoDoPrazo("2026-12-02T13:00:00Z", AGORA), "atrasada");
    assert.equal(textoDoPrazo("2026-12-02T13:00:00Z", AGORA), "atrasada (02/12/2026, 10:00)");
  });
});

describe("prazoParaIso", () => {
  it("lê o campo de data e hora como horário de Recife (UTC-3)", () => {
    assert.equal(prazoParaIso("2026-12-05T09:00"), "2026-12-05T12:00:00.000Z");
  });
  it("vazio ou lixo dá null", () => {
    assert.equal(prazoParaIso(""), null);
    assert.equal(prazoParaIso("amanhã"), null);
  });
});

describe("prazoPadrao", () => {
  it("amanhã às 9h, no horário de Recife", () => {
    assert.equal(prazoPadrao(AGORA), "2026-12-03T09:00");
  });
  it("perto da meia-noite UTC ainda é o dia de Recife que vale", () => {
    // 03/12 01:00 UTC = 02/12 22:00 em Recife; amanhã (Recife) é 03/12
    assert.equal(prazoPadrao(new Date("2026-12-03T01:00:00Z")), "2026-12-03T09:00");
  });
});

describe("validarTarefa", () => {
  it("título e prazo válidos", () => {
    const r = validarTarefa({ titulo: "  Ligar para o dono ", prazo: "2026-12-05T09:00" });
    assert.deepEqual(r.erros, {});
    assert.deepEqual(r.dados, { title: "Ligar para o dono", dueAt: "2026-12-05T12:00:00.000Z" });
  });
  it("título vazio e prazo vazio", () => {
    const r = validarTarefa({ titulo: " ", prazo: "" });
    assert.equal(r.erros.titulo, "Diga o que precisa ser feito.");
    assert.equal(r.erros.prazo, "Escolha o dia e a hora.");
    assert.equal(r.dados, undefined);
  });
});
