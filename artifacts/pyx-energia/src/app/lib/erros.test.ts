import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { codigoDoErro, idDoLeadExistente, MENSAGEM_PADRAO, mensagemDoErro, statusDoErro } from "./erros.ts";

// Mesma forma do ApiError do cliente gerado: status e o corpo em `data`.
function erroDaApi(status: number, data: unknown) {
  return Object.assign(new Error(`HTTP ${status}`), { name: "ApiError", status, data });
}

describe("mensagemDoErro", () => {
  it("usa o `error` da resposta da API", () => {
    const erro = erroDaApi(409, { erro: "lead_ja_existe", error: "Já existe um lead com este telefone" });
    assert.equal(mensagemDoErro(erro), "Já existe um lead com este telefone");
  });

  it("erro de rede vira a mensagem padrão", () => {
    assert.equal(mensagemDoErro(new TypeError("Failed to fetch")), "Não foi possível concluir. Tente de novo.");
    assert.equal(MENSAGEM_PADRAO, "Não foi possível concluir. Tente de novo.");
  });

  it("corpo sem `error`, texto solto ou nada viram a mensagem padrão", () => {
    assert.equal(mensagemDoErro(erroDaApi(500, "<html>")), MENSAGEM_PADRAO);
    assert.equal(mensagemDoErro(erroDaApi(500, null)), MENSAGEM_PADRAO);
    assert.equal(mensagemDoErro(erroDaApi(400, { error: "   " })), MENSAGEM_PADRAO);
    assert.equal(mensagemDoErro(undefined), MENSAGEM_PADRAO);
    assert.equal(mensagemDoErro("falhou"), MENSAGEM_PADRAO);
  });
});

describe("codigoDoErro e statusDoErro", () => {
  it("lê o código `erro` da API", () => {
    assert.equal(codigoDoErro(erroDaApi(403, { erro: "empresa_suspensa", error: "x" })), "empresa_suspensa");
  });

  it("sem código devolve null", () => {
    assert.equal(codigoDoErro(erroDaApi(401, { error: "Autenticação necessária" })), null);
    assert.equal(codigoDoErro(new TypeError("Failed to fetch")), null);
    assert.equal(codigoDoErro(null), null);
  });

  it("status HTTP do erro da API, ou null", () => {
    assert.equal(statusDoErro(erroDaApi(401, null)), 401);
    assert.equal(statusDoErro(new TypeError("Failed to fetch")), null);
  });
});

describe("idDoLeadExistente", () => {
  it("o leadId que vem junto da recusa lead_ja_existe", () => {
    assert.equal(idDoLeadExistente(erroDaApi(409, { erro: "lead_ja_existe", leadId: 12 })), 12);
  });

  it("sem leadId, ou um que não é inteiro positivo, ou outro tipo de erro: null", () => {
    assert.equal(idDoLeadExistente(erroDaApi(409, { erro: "lead_ja_existe" })), null);
    assert.equal(idDoLeadExistente(erroDaApi(409, { leadId: "12" })), null);
    assert.equal(idDoLeadExistente(erroDaApi(409, { leadId: 0 })), null);
    assert.equal(idDoLeadExistente(erroDaApi(409, { leadId: 1.5 })), null);
    assert.equal(idDoLeadExistente(new TypeError("Failed to fetch")), null);
    assert.equal(idDoLeadExistente(null), null);
  });
});
