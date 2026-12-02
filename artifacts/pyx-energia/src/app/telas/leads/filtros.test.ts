import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { escreverFiltros, FILTROS_PADRAO, lerFiltros, termoDeBusca, type Filtros } from "./filtros.ts";

describe("lerFiltros", () => {
  it("sem nada na URL: etapa Novo lead e os demais filtros abertos", () => {
    assert.deepEqual(lerFiltros(""), { etapa: "novo_lead", busca: "", responsavel: "todos", origem: "" });
    assert.deepEqual(lerFiltros("?"), FILTROS_PADRAO);
  });

  it("lê cada filtro, com ou sem o ponto de interrogação", () => {
    assert.equal(lerFiltros("?etapa=perdido").etapa, "perdido");
    assert.equal(lerFiltros("etapa=assinatura").etapa, "assinatura");
    assert.equal(lerFiltros("?busca=Maria%20Silva").busca, "Maria Silva");
    assert.equal(lerFiltros("?responsavel=sem").responsavel, "sem");
    assert.equal(lerFiltros("?responsavel=12").responsavel, 12);
    assert.equal(lerFiltros("?origem=Indica%C3%A7%C3%A3o").origem, "Indicação");
  });

  it("valor inválido na URL cai no padrão, sem derrubar os outros filtros", () => {
    assert.equal(lerFiltros("?etapa=inexistente").etapa, "novo_lead");
    assert.equal(lerFiltros("?etapa=").etapa, "novo_lead");
    assert.equal(lerFiltros("?responsavel=abc").responsavel, "todos");
    assert.equal(lerFiltros("?responsavel=0").responsavel, "todos");
    assert.equal(lerFiltros("?responsavel=-3").responsavel, "todos");
    assert.equal(lerFiltros("?responsavel=1.5").responsavel, "todos");
    assert.equal(lerFiltros("?responsavel=99999999999").responsavel, "todos");
    const f = lerFiltros("?etapa=xx&busca=ana&responsavel=%25&origem=Site");
    assert.deepEqual(f, { etapa: "novo_lead", busca: "ana", responsavel: "todos", origem: "Site" });
  });

  it("busca e origem muito longas são cortadas ao limite da API", () => {
    assert.equal(lerFiltros(`?origem=${"a".repeat(200)}`).origem.length, 80);
    assert.equal(lerFiltros(`?busca=${"b".repeat(500)}`).busca.length, 100);
  });
});

describe("escreverFiltros", () => {
  it("tudo no padrão: URL limpa", () => {
    assert.equal(escreverFiltros(FILTROS_PADRAO), "");
  });

  it("escreve só o que difere do padrão", () => {
    assert.equal(escreverFiltros({ ...FILTROS_PADRAO, etapa: "perdido" }), "?etapa=perdido");
    assert.equal(escreverFiltros({ ...FILTROS_PADRAO, responsavel: "sem" }), "?responsavel=sem");
  });

  it("ida e volta de cada filtro e de todos juntos", () => {
    const casos: Filtros[] = [
      { ...FILTROS_PADRAO, etapa: "fatura_recebida" },
      { ...FILTROS_PADRAO, etapa: "cliente_ativo" },
      { ...FILTROS_PADRAO, busca: "João & Cia (ação) 50%" },
      { ...FILTROS_PADRAO, responsavel: "sem" },
      { ...FILTROS_PADRAO, responsavel: 7 },
      { ...FILTROS_PADRAO, origem: "Indicação" },
      { etapa: "proposta_enviada", busca: "ana", responsavel: 3, origem: "Site" },
    ];
    for (const caso of casos) assert.deepEqual(lerFiltros(escreverFiltros(caso)), caso);
  });
});

describe("termoDeBusca", () => {
  it("nome vai como foi digitado, sem espaços nas pontas", () => {
    assert.equal(termoDeBusca("  Maria Silva "), "Maria Silva");
    assert.equal(termoDeBusca(""), undefined);
    assert.equal(termoDeBusca("   "), undefined);
  });

  it("telefone digitado com máscara vira só dígitos (o telefone fica guardado sem máscara)", () => {
    assert.equal(termoDeBusca("(81) 99999-0001"), "81999990001");
    assert.equal(termoDeBusca("81 9999"), "819999");
  });

  it("poucos dígitos soltos continuam como texto", () => {
    assert.equal(termoDeBusca("12"), "12");
  });
});
