import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  agentCodeFromText,
  buildAgentStatement,
  canLinkAutomatically,
  commissionCents,
  generateAgentCode,
  normalizeAgentCode,
  isRealDate,
  payCommissionBy,
  statementClientName,
} from "./agentRules.ts";

describe("código do agente", () => {
  it("gera 6 consoantes, sem formar palavras nem parecer valor ou telefone para o robô", () => {
    for (let i = 0; i < 200; i++) assert.match(generateAgentCode(), /^[BCDFGHJKMNPQRSTVWXYZ]{6}$/);
  });

  it("aceita o código digitado com minúsculas e espaços em volta", () => {
    assert.equal(normalizeAgentCode("  bcdfgh "), "BCDFGH");
  });

  it("recusa o que não tem o formato de um código", () => {
    for (const raw of ["", "ABC23", "BCDFGH5", "ABC10O", "'; drop", undefined, null, 123456]) {
      assert.equal(normalizeAgentCode(raw), null);
    }
  });

  it("lê o código no texto que o site manda para o WhatsApp", () => {
    assert.equal(agentCodeFromText("Olá! Quero a proposta. Código do agente: BCDFGH."), "BCDFGH");
  });

  it("não confunde uma palavra qualquer de 6 letras com um código", () => {
    assert.equal(agentCodeFromText("Quero energia barata, sou GERENTE"), null);
  });
});

describe("vale o primeiro cadastro", () => {
  it("liga sozinho o cliente que acabou de ser cadastrado", () => {
    assert.equal(canLinkAutomatically({ isNewLead: true, source: "calculator" }), true);
  });

  it("não liga sozinho um cliente que a PYX já tinha", () => {
    assert.equal(canLinkAutomatically({ isNewLead: false, source: "calculator" }), false);
  });

  it("não liga quem se cadastrou como parceiro", () => {
    assert.equal(canLinkAutomatically({ isNewLead: true, source: "parceiros:agente" }), false);
  });
});

describe("comissão", () => {
  it("é 20% do que a PYX recebeu, em centavos inteiros", () => {
    assert.equal(commissionCents(10_000), 2_000);
    assert.equal(commissionCents(12_343), 2_469);
  });

  it("vence no dia 15 do mês seguinte ao pagamento do cliente", () => {
    assert.equal(payCommissionBy("2026-11-30"), "2026-12-15");
    assert.equal(payCommissionBy("2026-12-01"), "2027-01-15");
  });
});

describe("datas", () => {
  it("recusa um dia que não existe no calendário", () => {
    assert.equal(isRealDate("2026-02-28"), true);
    assert.equal(isRealDate("2026-02-31"), false);
    assert.equal(isRealDate("2026-13-01"), false);
  });
});

describe("extrato do agente", () => {
  const statement = buildAgentStatement({
    agent: { name: "Ana Souza", code: "BCDFGH" },
    clients: [
      { id: 1, name: "Carlos Alberto Lima", linkedAt: new Date("2026-10-02T12:00:00Z") },
      { id: 2, name: "Bia Melo", linkedAt: new Date("2026-11-02T12:00:00Z") },
    ],
    commissions: [
      { agentClientId: 1, referenceMonth: "2026-10", commissionCents: 2000, clientPaidOn: "2026-11-05", paidOn: "2026-12-10" },
      { agentClientId: 1, referenceMonth: "2026-11", commissionCents: 2500, clientPaidOn: "2026-12-05", paidOn: null },
    ],
  });

  it("separa o que já foi pago do que falta pagar", () => {
    assert.equal(statement.paidCents, 2000);
    assert.equal(statement.pendingCents, 2500);
  });

  it("mostra quantos dos 24 meses de cada cliente já contaram", () => {
    assert.deepEqual(
      statement.clients.map((c) => [c.name, c.months, c.maxMonths]),
      [["Carlos L.", 2, 24], ["Bia M.", 0, 24]],
    );
  });

  it("lista o mês mais novo primeiro, com a data limite do Pix", () => {
    assert.deepEqual(statement.entries[0], {
      client: "Carlos L.",
      referenceMonth: "2026-11",
      commissionCents: 2500,
      payBy: "2027-01-15",
      paidOn: null,
    });
  });

  it("abrevia o nome do cliente e protege quem não informou nome", () => {
    assert.equal(statementClientName("Carlos Alberto Lima"), "Carlos L.");
    assert.equal(statementClientName("Padaria"), "Padaria");
    assert.equal(statementClientName("Contato sem nome"), "Cliente");
    assert.equal(statementClientName("81999990000"), "Cliente");
    assert.equal(statementClientName("  "), "Cliente");
  });
});
