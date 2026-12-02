import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { EntidadeFaturadora } from "@workspace/api-client-react";
import { alvoDaRecusaDaEntidade, camposDaEntidade, rotuloDoTipo, validarEntidade } from "./entidades.ts";

const PROPRIA: EntidadeFaturadora = { id: 1, nome: "PYX Energia", tipo: "propria", cnpj: null, criadoEm: "2026-12-01T00:00:00Z", atualizadoEm: "2026-12-01T00:00:00Z" };
const COOP: EntidadeFaturadora = { ...PROPRIA, id: 2, nome: "Cooperativa Sol", tipo: "cooperativa", cnpj: "11222333000181" };

describe("camposDaEntidade", () => {
  it("põe a máscara do CNPJ e deixa vazio quando não há", () => {
    assert.deepEqual(camposDaEntidade(COOP), { nome: "Cooperativa Sol", cnpj: "11.222.333/0001-81" });
    assert.deepEqual(camposDaEntidade(PROPRIA), { nome: "PYX Energia", cnpj: "" });
  });
});

describe("validarEntidade: criar", () => {
  it("só se cria cooperativa (a própria a empresa já tem); CNPJ vai só com dígitos", () => {
    const r = validarEntidade({ nome: "  Coop Nova ", cnpj: "11.222.333/0001-81" }, { modo: "criar" });
    assert.deepEqual(r.erros, {});
    assert.deepEqual(r.dados, { nome: "Coop Nova", tipo: "cooperativa", cnpj: "11222333000181" });
  });
  it("CNPJ é opcional: sem ele, o campo nem vai no corpo", () => {
    assert.deepEqual(validarEntidade({ nome: "Coop", cnpj: "" }, { modo: "criar" }).dados, { nome: "Coop", tipo: "cooperativa" });
  });
  it("nome de 2 a 120 caracteres", () => {
    assert.match(validarEntidade({ nome: "A", cnpj: "" }, { modo: "criar" }).erros.nome ?? "", /nome/i);
    assert.match(validarEntidade({ nome: "x".repeat(121), cnpj: "" }, { modo: "criar" }).erros.nome ?? "", /120/);
    assert.equal(validarEntidade({ nome: "x".repeat(120), cnpj: "" }, { modo: "criar" }).erros.nome, undefined);
  });
  it("CNPJ incompleto é recusado antes de ir ao servidor (os dígitos verificadores ficam com ele)", () => {
    const r = validarEntidade({ nome: "Coop", cnpj: "11.222.333" }, { modo: "criar" });
    assert.match(r.erros.cnpj ?? "", /14 dígitos/);
    assert.equal(r.dados, undefined);
  });
});

describe("validarEntidade: editar", () => {
  it("manda só o que mudou", () => {
    assert.deepEqual(validarEntidade({ nome: "Cooperativa Sol Nova", cnpj: "11.222.333/0001-81" }, { modo: "editar", original: COOP }).dados, { nome: "Cooperativa Sol Nova" });
    assert.deepEqual(validarEntidade({ nome: "Cooperativa Sol", cnpj: "11.222.333/0001-99" }, { modo: "editar", original: COOP }).dados, { cnpj: "11222333000199" });
  });
  it("nada mudou: corpo vazio (a tela só fecha)", () => {
    assert.deepEqual(validarEntidade(camposDaEntidade(COOP), { modo: "editar", original: COOP }).dados, {});
  });
  it("apagar o CNPJ manda null", () => {
    assert.deepEqual(validarEntidade({ nome: "Cooperativa Sol", cnpj: "" }, { modo: "editar", original: COOP }).dados, { cnpj: null });
  });
});

describe("alvoDaRecusaDaEntidade", () => {
  it("documento no CNPJ; o resto no topo", () => {
    assert.equal(alvoDaRecusaDaEntidade("documento_invalido"), "cnpj");
    assert.equal(alvoDaRecusaDaEntidade("documento_em_uso"), "cnpj");
    assert.equal(alvoDaRecusaDaEntidade("entidade_propria_existente"), "geral");
    assert.equal(alvoDaRecusaDaEntidade("nao_encontrado"), "geral");
    assert.equal(alvoDaRecusaDaEntidade(null), "geral");
  });
});

describe("rotuloDoTipo", () => {
  it("em palavras", () => {
    assert.equal(rotuloDoTipo("propria"), "Própria da empresa");
    assert.equal(rotuloDoTipo("cooperativa"), "Cooperativa");
    assert.equal(rotuloDoTipo("outra"), "outra");
  });
});
