import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { escreverFiltros, FILTROS_PADRAO, lerFiltros, parametrosDaConsulta, type Filtros } from "./filtros.ts";

describe("lerFiltros", () => {
  it("sem nada na URL: sem busca e todas as situações", () => {
    assert.deepEqual(lerFiltros(""), { busca: "", situacao: "todas" });
    assert.deepEqual(lerFiltros("?"), FILTROS_PADRAO);
  });

  it("lê busca e situação, com ou sem o ponto de interrogação", () => {
    assert.equal(lerFiltros("?busca=Maria%20Silva").busca, "Maria Silva");
    assert.equal(lerFiltros("busca=Ana").busca, "Ana");
    assert.equal(lerFiltros("?situacao=em_adesao").situacao, "em_adesao");
    assert.equal(lerFiltros("?situacao=ativo").situacao, "ativo");
    assert.equal(lerFiltros("?situacao=inativo").situacao, "inativo");
  });

  it("situação inválida cai em todas, sem derrubar a busca", () => {
    assert.deepEqual(lerFiltros("?situacao=xx&busca=ana"), { busca: "ana", situacao: "todas" });
    assert.equal(lerFiltros("?situacao=").situacao, "todas");
    assert.equal(lerFiltros("?situacao=todas").situacao, "todas");
  });

  it("busca muito longa é cortada ao limite da API (120)", () => {
    assert.equal(lerFiltros(`?busca=${"b".repeat(500)}`).busca.length, 120);
  });
});

describe("escreverFiltros", () => {
  it("tudo no padrão: URL limpa", () => {
    assert.equal(escreverFiltros(FILTROS_PADRAO), "");
  });

  it("escreve só o que difere do padrão", () => {
    assert.equal(escreverFiltros({ busca: "", situacao: "ativo" }), "?situacao=ativo");
    assert.equal(escreverFiltros({ busca: "ana", situacao: "todas" }), "?busca=ana");
  });

  it("ida e volta", () => {
    const casos: Filtros[] = [
      { busca: "", situacao: "em_adesao" },
      { busca: "João & Cia (ação) 50%", situacao: "todas" },
      { busca: "123.456.789-09", situacao: "inativo" },
    ];
    for (const caso of casos) assert.deepEqual(lerFiltros(escreverFiltros(caso)), caso);
  });
});

describe("parametrosDaConsulta", () => {
  it("sem filtros, sem parâmetros", () => {
    assert.deepEqual(parametrosDaConsulta(FILTROS_PADRAO), {});
  });

  it("a busca vai aparada e a situação só quando escolhida", () => {
    assert.deepEqual(parametrosDaConsulta({ busca: "  Maria ", situacao: "ativo" }), { search: "Maria", situacao: "ativo" });
    assert.deepEqual(parametrosDaConsulta({ busca: "   ", situacao: "todas" }), {});
  });

  it("documento digitado com pontuação vai como foi digitado (o servidor tira a pontuação)", () => {
    assert.deepEqual(parametrosDaConsulta({ busca: "123.456", situacao: "todas" }), { search: "123.456" });
  });
});
