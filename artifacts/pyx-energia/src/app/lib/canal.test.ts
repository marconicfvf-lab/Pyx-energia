import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { criarRegistroDeCanal, ehCanalNaoConfigurado } from "./canal.ts";

const recusa = (status: number, erro: string) => ({ status, data: { erro, error: "texto" } });

describe("ehCanalNaoConfigurado", () => {
  it("só o 409 com o código do canal", () => {
    assert.equal(ehCanalNaoConfigurado(recusa(409, "canal_nao_configurado")), true);
    assert.equal(ehCanalNaoConfigurado(recusa(409, "outra_coisa")), false);
    assert.equal(ehCanalNaoConfigurado(recusa(403, "canal_nao_configurado")), false);
    assert.equal(ehCanalNaoConfigurado(new Error("rede")), false);
    assert.equal(ehCanalNaoConfigurado(null), false);
  });
});

describe("registro de canal", () => {
  it("marca por empresa e limpa", () => {
    const r = criarRegistroDeCanal();
    assert.equal(r.semCanal(1), false);
    r.marcarSemCanal(1);
    assert.equal(r.semCanal(1), true);
    assert.equal(r.semCanal(2), false);
    r.limpar(1);
    assert.equal(r.semCanal(1), false);
  });
  it("avisa quem assinou, só quando muda, e deixa cancelar", () => {
    const r = criarRegistroDeCanal();
    let avisos = 0;
    const cancelar = r.assinar(() => (avisos += 1));
    r.marcarSemCanal(1);
    r.marcarSemCanal(1);
    assert.equal(avisos, 1);
    r.limpar(2);
    assert.equal(avisos, 1);
    r.limpar(1);
    assert.equal(avisos, 2);
    cancelar();
    r.marcarSemCanal(1);
    assert.equal(avisos, 2);
  });
});
