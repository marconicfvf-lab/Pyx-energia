import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { UnidadeConsumidora } from "@workspace/api-client-react";
import {
  alvoDaRecusaDaUnidade,
  camposDaUnidade,
  CAMPOS_VAZIOS_DA_UNIDADE,
  mudarUf,
  validarUnidade,
  type CamposDaUnidade,
} from "./formularioDeUnidade.ts";

function preenchidos(parcial: Partial<CamposDaUnidade> = {}): CamposDaUnidade {
  return { ...CAMPOS_VAZIOS_DA_UNIDADE, numero: "7001234", uf: "PE", distribuidoraId: "1", cidade: "Recife", ...parcial };
}

const UNIDADE: UnidadeConsumidora = {
  id: 9,
  clienteId: 7,
  numero: "7001234",
  distribuidoraId: 1,
  uf: "PE",
  cidade: "Recife",
  endereco: "Rua das Flores, 10",
  classe: "Comercial",
  subgrupo: "B3",
  titularNome: "Maria da Silva",
  titularDocumento: "52998224725",
  situacao: "ativo",
  criadoEm: "2026-12-01T10:00:00.000Z",
  atualizadoEm: "2026-12-01T10:00:00.000Z",
};

describe("camposDaUnidade", () => {
  it("a edição começa com o que a unidade tem (documento do titular pontuado)", () => {
    assert.deepEqual(camposDaUnidade(UNIDADE), {
      numero: "7001234",
      uf: "PE",
      distribuidoraId: "1",
      cidade: "Recife",
      endereco: "Rua das Flores, 10",
      classe: "Comercial",
      subgrupo: "B3",
      titularNome: "Maria da Silva",
      titularDocumento: "529.982.247-25",
      situacao: "ativo",
    });
  });

  it("campos opcionais ausentes ficam vazios", () => {
    const c = camposDaUnidade({ ...UNIDADE, endereco: null, classe: null, subgrupo: null, titularNome: null, titularDocumento: null });
    assert.equal(c.endereco, "");
    assert.equal(c.titularDocumento, "");
  });
});

describe("mudarUf", () => {
  it("trocar a UF limpa a distribuidora escolhida", () => {
    const novo = mudarUf(preenchidos(), "CE");
    assert.equal(novo.uf, "CE");
    assert.equal(novo.distribuidoraId, "");
    assert.equal(novo.numero, "7001234");
  });

  it("escolher a mesma UF não limpa nada", () => {
    assert.deepEqual(mudarUf(preenchidos(), "PE"), preenchidos());
  });

  it("limpar a UF também limpa a distribuidora", () => {
    assert.equal(mudarUf(preenchidos(), "").distribuidoraId, "");
  });
});

describe("validarUnidade: cadastro", () => {
  it("campos certos viram o corpo; opcionais em branco não vão", () => {
    const r = validarUnidade(preenchidos(), { modo: "criar" });
    assert.deepEqual(r.erros, {});
    assert.deepEqual(r.dados, { numero: "7001234", distribuidoraId: 1, uf: "PE", cidade: "Recife" });
  });

  it("opcionais preenchidos vão aparados; documento do titular só com dígitos", () => {
    const r = validarUnidade(
      preenchidos({ endereco: " Rua A ", classe: "Residencial", subgrupo: "B1", titularNome: "João", titularDocumento: "529.982.247-25" }),
      { modo: "criar" },
    );
    assert.deepEqual(r.dados, {
      numero: "7001234",
      distribuidoraId: 1,
      uf: "PE",
      cidade: "Recife",
      endereco: "Rua A",
      classe: "Residencial",
      subgrupo: "B1",
      titularNome: "João",
      titularDocumento: "52998224725",
    });
  });

  it("o que é obrigatório: número, UF, distribuidora e cidade", () => {
    const r = validarUnidade({ ...CAMPOS_VAZIOS_DA_UNIDADE }, { modo: "criar" });
    assert.equal(r.dados, undefined);
    assert.ok(r.erros.numero);
    assert.ok(r.erros.uf);
    assert.ok(r.erros.cidade);
    // sem UF, a distribuidora ainda nem pode ser escolhida: o erro vai na UF
    assert.equal(r.erros.distribuidoraId, undefined);
  });

  it("com a UF escolhida e sem distribuidora, o erro é da distribuidora", () => {
    const r = validarUnidade(preenchidos({ distribuidoraId: "" }), { modo: "criar" });
    assert.match(r.erros.distribuidoraId ?? "", /distribuidora/i);
  });

  it("limites do contrato", () => {
    assert.match(validarUnidade(preenchidos({ numero: "1".repeat(41) }), { modo: "criar" }).erros.numero ?? "", /40/);
    assert.match(validarUnidade(preenchidos({ cidade: "c".repeat(121) }), { modo: "criar" }).erros.cidade ?? "", /120/);
    assert.match(validarUnidade(preenchidos({ endereco: "e".repeat(301) }), { modo: "criar" }).erros.endereco ?? "", /300/);
    assert.match(validarUnidade(preenchidos({ classe: "c".repeat(61) }), { modo: "criar" }).erros.classe ?? "", /60/);
    assert.match(validarUnidade(preenchidos({ subgrupo: "s".repeat(61) }), { modo: "criar" }).erros.subgrupo ?? "", /60/);
    assert.match(validarUnidade(preenchidos({ titularNome: "t".repeat(121) }), { modo: "criar" }).erros.titularNome ?? "", /120/);
  });

  it("documento do titular com tamanho que não é CPF nem CNPJ", () => {
    assert.match(validarUnidade(preenchidos({ titularDocumento: "123" }), { modo: "criar" }).erros.titularDocumento ?? "", /11 dígitos/);
  });
});

describe("validarUnidade: edição", () => {
  it("nada mudou: corpo vazio", () => {
    const r = validarUnidade(camposDaUnidade(UNIDADE), { modo: "editar", original: UNIDADE });
    assert.deepEqual(r.dados, {});
  });

  it("só vão as chaves que mudaram", () => {
    const campos = { ...camposDaUnidade(UNIDADE), cidade: "Olinda", situacao: "inativo" as const };
    assert.deepEqual(validarUnidade(campos, { modo: "editar", original: UNIDADE }).dados, { cidade: "Olinda", situacao: "inativo" });
  });

  it("trocar UF e distribuidora juntas", () => {
    const campos = mudarUf(camposDaUnidade(UNIDADE), "CE");
    const r = validarUnidade({ ...campos, distribuidoraId: "5", cidade: "Fortaleza" }, { modo: "editar", original: UNIDADE });
    assert.deepEqual(r.dados, { uf: "CE", distribuidoraId: 5, cidade: "Fortaleza" });
  });

  it("trocar a UF sem escolher a distribuidora nova não passa", () => {
    const r = validarUnidade(mudarUf(camposDaUnidade(UNIDADE), "CE"), { modo: "editar", original: UNIDADE });
    assert.equal(r.dados, undefined);
    assert.ok(r.erros.distribuidoraId);
  });

  it("apagar opcionais manda null", () => {
    const campos = { ...camposDaUnidade(UNIDADE), endereco: "", classe: "", subgrupo: "", titularNome: "", titularDocumento: "" };
    assert.deepEqual(validarUnidade(campos, { modo: "editar", original: UNIDADE }).dados, {
      endereco: null,
      classe: null,
      subgrupo: null,
      titularNome: null,
      titularDocumento: null,
    });
  });
});

describe("alvoDaRecusaDaUnidade", () => {
  it("unidade repetida fica junto do número", () => {
    assert.equal(alvoDaRecusaDaUnidade("unidade_em_uso"), "numero");
  });

  it("documento do titular inválido fica no campo do documento", () => {
    assert.equal(alvoDaRecusaDaUnidade("documento_invalido"), "titularDocumento");
  });

  it("qualquer outro código, ou nenhum, vai ao topo", () => {
    assert.equal(alvoDaRecusaDaUnidade("corpo_invalido"), "geral");
    assert.equal(alvoDaRecusaDaUnidade(null), "geral");
  });
});
