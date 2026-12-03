import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buscaEhDocumento, escreverFiltros, FILTROS_PADRAO, lerFiltros, parametrosDaConsulta, type Filtros } from "./filtros.ts";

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
      // Pedaço de documento (não é CPF nem CNPJ inteiro) continua na URL.
      { busca: "123.456", situacao: "inativo" },
    ];
    for (const caso of casos) assert.deepEqual(lerFiltros(escreverFiltros(caso)), caso);
  });

  it("CPF ou CNPJ inteiro não vai para a URL (nem para o histórico do navegador); a situação vai", () => {
    assert.equal(escreverFiltros({ busca: "123.456.789-09", situacao: "todas" }), "");
    assert.equal(escreverFiltros({ busca: "12345678909", situacao: "ativo" }), "?situacao=ativo");
    assert.equal(escreverFiltros({ busca: "12.345.678/0001-90", situacao: "todas" }), "");
    assert.equal(escreverFiltros({ busca: " 12345678000190 ", situacao: "todas" }), "");
  });
});

describe("buscaEhDocumento", () => {
  it("só dígitos e pontuação, com 11 ou 14 dígitos", () => {
    for (const texto of ["123.456.789-09", "12345678909", "12.345.678/0001-90", "12345678000190", " 123 456 789 09 "]) {
      assert.equal(buscaEhDocumento(texto), true, texto);
    }
  });

  it("nome, pedaço de número ou número com letras não é documento", () => {
    for (const texto of ["", "Maria", "123.456", "1234567890", "123456789012", "Ana 12345678909", "123.456.789-0x"]) {
      assert.equal(buscaEhDocumento(texto), false, texto);
    }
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
