import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { addAgentCode, agentCodeFromSearch, isStatementPath, readStoredCode } from "./agent.ts";

const DAY = 24 * 60 * 60 * 1000;

describe("código do agente no site", () => {
  it("lê o código do link, sem diferenciar maiúsculas", () => {
    assert.equal(agentCodeFromSearch("?utm_source=x&ag=bcdfgh"), "BCDFGH");
    assert.equal(agentCodeFromSearch("?ag=GERADO"), null);
    assert.equal(agentCodeFromSearch(""), null);
  });

  it("esquece o código depois de 90 dias", () => {
    const stored = JSON.stringify({ code: "BCDFGH", at: 1000 });
    assert.equal(readStoredCode(stored, 1000 + 89 * DAY), "BCDFGH");
    assert.equal(readStoredCode(stored, 1000 + 91 * DAY), null);
  });

  it("ignora um valor guardado que não é válido", () => {
    assert.equal(readStoredCode("{", 0), null);
    assert.equal(readStoredCode("null", 0), null);
    assert.equal(readStoredCode(null, 0), null);
  });

  it("acrescenta o código à mensagem do WhatsApp só quando existe", () => {
    assert.equal(addAgentCode("Olá!", "BCDFGH"), "Olá! Código do agente: BCDFGH.");
    assert.equal(addAgentCode(undefined, "BCDFGH"), "Olá! Código do agente: BCDFGH.");
    assert.equal(addAgentCode("Olá!", null), "Olá!");
    assert.equal(addAgentCode(undefined, null), undefined);
  });

  it("reconhece a página do extrato", () => {
    assert.equal(isStatementPath("/extrato"), true);
    assert.equal(isStatementPath("/extrato/"), true);
    assert.equal(isStatementPath("/parceiros"), false);
  });
});
