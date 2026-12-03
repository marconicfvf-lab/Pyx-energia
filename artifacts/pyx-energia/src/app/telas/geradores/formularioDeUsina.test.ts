import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Usina } from "@workspace/api-client-react";
import { mudarUf } from "../clientes/formularioDeUnidade.ts";
import {
  alvoDaRecusaDaUsina,
  camposDaUsina,
  CAMPOS_VAZIOS_DA_USINA,
  validarUsina,
  type CamposDaUsina,
} from "./formularioDeUsina.ts";

const GERADOR = { margemPadrao: 30, pisoSpreadPadrao: 3 };

const USINA: Usina = {
  id: 1,
  geradorId: 1,
  nome: "Usina Conecta Petrolina",
  distribuidoraId: 6,
  uf: "PE",
  capacidadeKwp: 2500,
  geracaoPrevistaKwhMes: 380000,
  energiaLivreKwhMes: 120000,
  modalidade: "gd1",
  margemMaxima: null,
  pisoSpread: null,
  margemEfetiva: 30,
  pisoEfetivo: 3,
  situacao: "ativo",
  criadoEm: "2026-12-01T10:00:00.000Z",
  atualizadoEm: "2026-12-01T10:00:00.000Z",
};

function preenchidos(parcial: Partial<CamposDaUsina> = {}): CamposDaUsina {
  return {
    ...CAMPOS_VAZIOS_DA_USINA,
    nome: "Usina Norte",
    uf: "PE",
    distribuidoraId: "6",
    capacidadeKwp: "1.250,5",
    geracaoPrevistaKwhMes: "180.000",
    energiaLivreKwhMes: "60000",
    ...parcial,
  };
}

const criar = (parcial: Partial<CamposDaUsina> = {}, gerador = GERADOR) =>
  validarUsina(preenchidos(parcial), { modo: "criar", gerador });
const editar = (parcial: Partial<CamposDaUsina> = {}, original: Usina = USINA, gerador = GERADOR) =>
  validarUsina({ ...camposDaUsina(original), ...parcial }, { modo: "editar", original, gerador });

describe("camposDaUsina", () => {
  it("a edição começa com o que a usina tem; margem e piso próprios vazios quando herda", () => {
    assert.deepEqual(camposDaUsina(USINA), {
      nome: "Usina Conecta Petrolina",
      uf: "PE",
      distribuidoraId: "6",
      capacidadeKwp: "2500",
      geracaoPrevistaKwhMes: "380000",
      energiaLivreKwhMes: "120000",
      modalidade: "gd1",
      margemMaxima: "",
      pisoSpread: "",
      situacao: "ativo",
    });
    const propria = camposDaUsina({ ...USINA, margemMaxima: 25.5, pisoSpread: 0, capacidadeKwp: 1250.5 });
    assert.equal(propria.margemMaxima, "25,5");
    assert.equal(propria.pisoSpread, "0");
    assert.equal(propria.capacidadeKwp, "1250,5");
  });

  it("o cadastro novo começa em GD I, sem margem nem piso próprios", () => {
    assert.equal(CAMPOS_VAZIOS_DA_USINA.modalidade, "gd1");
    assert.equal(CAMPOS_VAZIOS_DA_USINA.margemMaxima, "");
  });
});

describe("validarUsina: cadastro", () => {
  it("monta o corpo; margem e piso vazios vão como null (herdam do gerador)", () => {
    const r = criar();
    assert.deepEqual(r.erros, {});
    assert.deepEqual(r.dados, {
      nome: "Usina Norte",
      uf: "PE",
      distribuidoraId: 6,
      capacidadeKwp: 1250.5,
      geracaoPrevistaKwhMes: 180000,
      energiaLivreKwhMes: 60000,
      modalidade: "gd1",
      margemMaxima: null,
      pisoSpread: null,
    });
  });

  it("com valores próprios, manda os números (vírgula decimal)", () => {
    const r = criar({ modalidade: "gd2", margemMaxima: "25,5", pisoSpread: "2" });
    assert.equal(r.dados?.modalidade, "gd2");
    assert.equal(r.dados?.margemMaxima, 25.5);
    assert.equal(r.dados?.pisoSpread, 2);
  });

  it("o que falta é pedido na ordem da tela", () => {
    const r = validarUsina(CAMPOS_VAZIOS_DA_USINA, { modo: "criar", gerador: GERADOR });
    assert.equal(r.dados, undefined);
    assert.deepEqual(Object.keys(r.erros), ["nome", "uf", "capacidadeKwp", "geracaoPrevistaKwhMes", "energiaLivreKwhMes"]);
    assert.equal(r.erros.nome, "Informe o nome da usina.");
    assert.equal(r.erros.uf, "Escolha a UF.");
    assert.equal(r.erros.capacidadeKwp, "Informe a capacidade em kWp.");
    assert.equal(r.erros.geracaoPrevistaKwhMes, "Informe a geração prevista em kWh por mês.");
    assert.equal(r.erros.energiaLivreKwhMes, "Informe a energia livre em kWh por mês.");
  });

  it("com a UF escolhida, falta a distribuidora", () => {
    assert.equal(criar({ distribuidoraId: "" }).erros.distribuidoraId, "Escolha a distribuidora.");
  });

  it("capacidade tem de ser maior que zero e energia livre não passa da geração prevista", () => {
    assert.equal(criar({ capacidadeKwp: "0" }).erros.capacidadeKwp, "A capacidade deve ser maior que zero.");
    assert.equal(criar({ capacidadeKwp: "abc" }).erros.capacidadeKwp, "Use só números e vírgula nos decimais, por exemplo 30,5.");
    assert.equal(criar({ geracaoPrevistaKwhMes: "-5" }).erros.geracaoPrevistaKwhMes, "O valor não pode ser negativo.");
    const r = criar({ energiaLivreKwhMes: "180.001" });
    assert.equal(r.erros.energiaLivreKwhMes, "A energia livre não pode passar da geração prevista (180.000 kWh/mês).");
    assert.deepEqual(criar({ energiaLivreKwhMes: "180.000" }).erros, {});
    assert.deepEqual(criar({ energiaLivreKwhMes: "0" }).erros, {});
  });

  it("números grandes demais para a coluna são recusados antes de ir", () => {
    assert.equal(criar({ capacidadeKwp: "10.000.000.000" }).erros.capacidadeKwp, "A capacidade é grande demais.");
    assert.equal(criar({ geracaoPrevistaKwhMes: "1.000.000.000.000" }).erros.geracaoPrevistaKwhMes, "O valor é grande demais.");
  });

  it("margem e piso próprios seguem as regras de percentual", () => {
    assert.equal(criar({ margemMaxima: "101" }).erros.margemMaxima, "O valor não pode passar de 100%.");
    assert.equal(criar({ pisoSpread: "-2" }).erros.pisoSpread, "O valor não pode ser negativo.");
    assert.equal(criar({ pisoSpread: "2,555" }).erros.pisoSpread, "Use no máximo 2 casas decimais.");
  });

  it("piso próprio acima da margem própria é recusado junto do piso", () => {
    const r = criar({ margemMaxima: "10", pisoSpread: "12" });
    assert.deepEqual(r.erros, { pisoSpread: "O piso de spread (12%) não pode ser maior que a margem (10%)." });
  });

  it("só o piso próprio: vale o limite da margem do gerador", () => {
    const r = criar({ pisoSpread: "35" });
    assert.deepEqual(r.erros, { pisoSpread: "O piso de spread (35%) ficaria acima da margem herdada do gerador (30%)." });
    assert.deepEqual(criar({ pisoSpread: "30" }).erros, {});
  });

  it("só a margem própria: não pode ficar abaixo do piso do gerador", () => {
    const r = criar({ margemMaxima: "2" });
    assert.deepEqual(r.erros, { margemMaxima: "A margem (2%) ficaria abaixo do piso de spread herdado do gerador (3%)." });
    assert.deepEqual(criar({ margemMaxima: "3" }).erros, {});
  });

  it("margem própria acima da margem do gerador é recusada junto do campo da margem (teto, migração 0008)", () => {
    const r = criar({ margemMaxima: "45" });
    assert.deepEqual(r.erros, { margemMaxima: "A margem da usina não pode passar da margem do gerador (30%)." });
    assert.equal(r.dados, undefined);
    assert.equal(criar({ margemMaxima: "30,01" }).erros.margemMaxima, "A margem da usina não pode passar da margem do gerador (30%).");
  });

  it("margem própria igual à do gerador, menor, ou vazia (herda) é aceita", () => {
    assert.deepEqual(criar({ margemMaxima: "30" }).erros, {});
    assert.deepEqual(criar({ margemMaxima: "29,99" }).erros, {});
    assert.deepEqual(criar({ margemMaxima: "" }).erros, {});
  });

  it("o teto usa a margem do gerador desta tela (Altis 40%)", () => {
    const altis = { margemPadrao: 40, pisoSpreadPadrao: 5 };
    assert.equal(
      validarUsina(preenchidos({ margemMaxima: "45" }), { modo: "criar", gerador: altis }).erros.margemMaxima,
      "A margem da usina não pode passar da margem do gerador (40%).",
    );
    assert.deepEqual(validarUsina(preenchidos({ margemMaxima: "40" }), { modo: "criar", gerador: altis }).erros, {});
  });
});

describe("validarUsina: edição", () => {
  it("sem mudança, o corpo é vazio", () => {
    assert.deepEqual(editar().erros, {});
    assert.deepEqual(editar().dados, {});
  });

  it("manda só o que mudou; 2.500 e 2500,00 são o mesmo valor", () => {
    const r = editar({ nome: "Usina Petrolina II", capacidadeKwp: "2.500,00", energiaLivreKwhMes: "100.000", modalidade: "gd2" });
    assert.deepEqual(r.dados, { nome: "Usina Petrolina II", energiaLivreKwhMes: 100000, modalidade: "gd2" });
  });

  it("passar a ter valor próprio manda o número; voltar a herdar manda null", () => {
    assert.deepEqual(editar({ margemMaxima: "25" }).dados, { margemMaxima: 25 });
    const propria: Usina = { ...USINA, margemMaxima: 25, pisoSpread: 2, margemEfetiva: 25, pisoEfetivo: 2 };
    assert.deepEqual(editar({ margemMaxima: "", pisoSpread: "" }, propria).dados, { margemMaxima: null, pisoSpread: null });
    assert.deepEqual(editar({}, propria).dados, {});
  });

  it("situação mudada vai; trocar de UF e distribuidora vai junto", () => {
    assert.deepEqual(editar({ situacao: "inativo" }).dados, { situacao: "inativo" });
    assert.deepEqual(editar({ uf: "CE", distribuidoraId: "3" }).dados, { uf: "CE", distribuidoraId: 3 });
    assert.equal(editar({ uf: "CE", distribuidoraId: "" }).erros.distribuidoraId, "Escolha a distribuidora.");
  });

  it("a energia livre é conferida com a geração nova, mesmo sem mexer nela", () => {
    const r = editar({ geracaoPrevistaKwhMes: "100.000" });
    assert.equal(r.erros.energiaLivreKwhMes, "A energia livre não pode passar da geração prevista (100.000 kWh/mês).");
  });
});

describe("mudarUf com os campos da usina", () => {
  it("trocar a UF limpa a distribuidora (mesma regra da unidade consumidora)", () => {
    const novo = mudarUf(preenchidos(), "CE");
    assert.equal(novo.uf, "CE");
    assert.equal(novo.distribuidoraId, "");
    assert.equal(novo.nome, "Usina Norte");
    assert.equal(mudarUf(preenchidos(), "PE").distribuidoraId, "6");
  });
});

describe("alvoDaRecusaDaUsina", () => {
  it("margem e piso junto do piso; o resto no topo", () => {
    assert.equal(alvoDaRecusaDaUsina("valores_invalidos"), "pisoSpread");
    assert.equal(alvoDaRecusaDaUsina("corpo_invalido"), "geral");
    assert.equal(alvoDaRecusaDaUsina("nao_encontrado"), "geral");
    assert.equal(alvoDaRecusaDaUsina(null), "geral");
  });
});
