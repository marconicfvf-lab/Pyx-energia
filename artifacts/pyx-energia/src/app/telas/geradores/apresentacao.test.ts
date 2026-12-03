import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { razaoDaEnergiaLivre, rotuloDaBarra, rotuloDaModalidade, rotuloDeUsinas, situacaoDoCadastro } from "./apresentacao.ts";

describe("razaoDaEnergiaLivre", () => {
  it("é a fatia da geração prevista que está livre", () => {
    assert.equal(razaoDaEnergiaLivre(120000, 380000), 120000 / 380000);
    assert.equal(razaoDaEnergiaLivre(0, 1000), 0);
    assert.equal(razaoDaEnergiaLivre(1000, 1000), 1);
  });

  it("geração prevista zero, vazia ou inválida não divide por zero", () => {
    assert.equal(razaoDaEnergiaLivre(500, 0), 0);
    assert.equal(razaoDaEnergiaLivre(0, 0), 0);
    assert.equal(razaoDaEnergiaLivre(500, -10), 0);
    assert.equal(razaoDaEnergiaLivre(500, Number.NaN), 0);
    assert.equal(razaoDaEnergiaLivre(Number.NaN, 1000), 0);
  });

  it("passa de 100% vira 100% (a barra não estoura); negativo vira 0", () => {
    assert.equal(razaoDaEnergiaLivre(2000, 1000), 1);
    assert.equal(razaoDaEnergiaLivre(-5, 1000), 0);
  });
});

describe("rotuloDaBarra", () => {
  it("diz quanto da geração prevista está livre", () => {
    assert.equal(rotuloDaBarra(120000, 380000), "32% da geração prevista");
    assert.equal(rotuloDaBarra(1000, 1000), "100% da geração prevista");
    assert.equal(rotuloDaBarra(0, 1000), "0% da geração prevista");
  });

  it("sem geração prevista, não inventa porcentagem", () => {
    assert.equal(rotuloDaBarra(0, 0), "Sem geração prevista");
  });
});

describe("rótulos", () => {
  it("modalidade", () => {
    assert.equal(rotuloDaModalidade("gd1"), "GD I");
    assert.equal(rotuloDaModalidade("gd2"), "GD II");
  });

  it("situação, no gênero do cadastro", () => {
    assert.deepEqual(situacaoDoCadastro("ativo", "gerador"), { rotulo: "Ativo", tom: "verde" });
    assert.deepEqual(situacaoDoCadastro("inativo", "gerador"), { rotulo: "Inativo", tom: "neutro" });
    assert.deepEqual(situacaoDoCadastro("ativo", "usina"), { rotulo: "Ativa", tom: "verde" });
    assert.deepEqual(situacaoDoCadastro("inativo", "usina"), { rotulo: "Inativa", tom: "neutro" });
  });

  it("quantidade de usinas", () => {
    assert.equal(rotuloDeUsinas(0), "Nenhuma usina");
    assert.equal(rotuloDeUsinas(1), "1 usina");
    assert.equal(rotuloDeUsinas(3), "3 usinas");
  });
});
