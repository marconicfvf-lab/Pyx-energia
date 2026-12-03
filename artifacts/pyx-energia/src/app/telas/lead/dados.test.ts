import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { alvoDaRecusaDaEdicao, camposDoLead, documentoParaExibir, validarEdicao, type LeadParaEdicao } from "./dados.ts";

const LEAD: LeadParaEdicao = {
  name: "Padaria Pão Dourado",
  phone: "5581999990001",
  customerType: "CNPJ",
  cpfCnpj: null,
  company: "Padaria Pão Dourado",
  state: "PE",
  city: "Recife",
  distributor: null,
  averageBill: 2400,
  notes: null,
};
const CONTEXTO = { ufsValidas: ["PE", "CE", "BA"] };

describe("camposDoLead", () => {
  it("monta os campos do formulário: telefone com máscara, valor em reais, vazios como texto vazio", () => {
    assert.deepEqual(camposDoLead(LEAD), {
      nome: "Padaria Pão Dourado",
      telefone: "(81) 99999-0001",
      tipo: "CNPJ",
      documento: "",
      empresa: "Padaria Pão Dourado",
      uf: "PE",
      cidade: "Recife",
      distribuidora: "",
      valorDaConta: "2400,00",
      observacoes: "",
    });
  });
});

describe("validarEdicao", () => {
  it("sem mudança nada é enviado", () => {
    const r = validarEdicao(camposDoLead(LEAD), LEAD, CONTEXTO);
    assert.deepEqual(r.erros, {});
    assert.deepEqual(r.dados, {});
  });

  it("manda só o que mudou", () => {
    const campos = { ...camposDoLead(LEAD), cidade: "Olinda", valorDaConta: "3.100,50" };
    assert.deepEqual(validarEdicao(campos, LEAD, CONTEXTO).dados, { city: "Olinda", averageBill: 3100.5 });
  });

  it("telefone digitado de outro jeito mas igual não conta como mudança", () => {
    const campos = { ...camposDoLead(LEAD), telefone: "81 99999-0001" };
    assert.deepEqual(validarEdicao(campos, LEAD, CONTEXTO).dados, {});
  });

  it("telefone novo vai só com dígitos e DDD", () => {
    const campos = { ...camposDoLead(LEAD), telefone: "(81) 98888-7777" };
    assert.deepEqual(validarEdicao(campos, LEAD, CONTEXTO).dados, { phone: "81988887777" });
  });

  it("campo apagado vira null; campo que já era vazio e continua vazio não é enviado", () => {
    const campos = { ...camposDoLead(LEAD), empresa: "", valorDaConta: "", distribuidora: "" };
    assert.deepEqual(validarEdicao(campos, LEAD, CONTEXTO).dados, { company: null, averageBill: null });
  });

  it("tipo de cliente escolhido e UF em minúsculas", () => {
    const campos = { ...camposDoLead(LEAD), tipo: "CPF", uf: "ce" };
    assert.deepEqual(validarEdicao(campos, LEAD, CONTEXTO).dados, { customerType: "CPF", state: "CE" });
  });

  it("nome curto, telefone curto, UF fora da lista, valor inválido e observação enorme", () => {
    const campos = {
      ...camposDoLead(LEAD),
      nome: "A",
      telefone: "123",
      uf: "XX",
      valorDaConta: "abc",
      observacoes: "a".repeat(5001),
    };
    const r = validarEdicao(campos, LEAD, CONTEXTO);
    assert.equal(r.dados, undefined);
    assert.deepEqual(Object.keys(r.erros).sort(), ["nome", "observacoes", "telefone", "uf", "valorDaConta"]);
  });

  it("observações novas vão; observações apagadas viram null", () => {
    const campos = { ...camposDoLead({ ...LEAD, notes: "antiga" }), observacoes: "nova" };
    assert.deepEqual(validarEdicao(campos, { ...LEAD, notes: "antiga" }, CONTEXTO).dados, { notes: "nova" });
    assert.deepEqual(validarEdicao({ ...campos, observacoes: "" }, { ...LEAD, notes: "antiga" }, CONTEXTO).dados, { notes: null });
  });
});

describe("alvoDaRecusaDaEdicao", () => {
  it("telefone e repetidos vão para o telefone; o resto, ao topo", () => {
    assert.equal(alvoDaRecusaDaEdicao("telefone_invalido"), "telefone");
    assert.equal(alvoDaRecusaDaEdicao("lead_ja_existe"), "telefone");
    assert.equal(alvoDaRecusaDaEdicao("contato_em_atendimento"), "telefone");
    assert.equal(alvoDaRecusaDaEdicao("corpo_invalido"), "geral");
    assert.equal(alvoDaRecusaDaEdicao(null), "geral");
  });
});

describe("documentoParaExibir", () => {
  it("mostra o número do documento; sem número, nada (a tela põe o travessão), nunca o tipo", () => {
    assert.equal(documentoParaExibir({ cpfCnpj: "12.345.678/0001-95" }), "12.345.678/0001-95");
    assert.equal(documentoParaExibir({ cpfCnpj: null }), null);
    assert.equal(documentoParaExibir({ cpfCnpj: "  " }), null);
  });
});

describe("documento mascarado (o vendedor lê o documento do lead com asteriscos)", () => {
  const MASCARADO: LeadParaEdicao = { ...LEAD, cpfCnpj: "***.456.789-**" };

  it("campo do documento intocado: a máscara não vai de volta, mesmo com outra mudança junto", () => {
    const campos = { ...camposDoLead(MASCARADO), cidade: "Olinda" };
    assert.equal(campos.documento, "***.456.789-**");
    const r = validarEdicao(campos, MASCARADO, CONTEXTO);
    assert.deepEqual(r.erros, {});
    assert.deepEqual(r.dados, { city: "Olinda" });
  });

  it("documento novo digitado por cima da máscara vai como valor novo", () => {
    const campos = { ...camposDoLead(MASCARADO), documento: "52998224725" };
    assert.deepEqual(validarEdicao(campos, MASCARADO, CONTEXTO).dados, { cpfCnpj: "52998224725" });
  });

  it("campo apagado limpa o documento (null)", () => {
    const campos = { ...camposDoLead(MASCARADO), documento: "" };
    assert.deepEqual(validarEdicao(campos, MASCARADO, CONTEXTO).dados, { cpfCnpj: null });
  });

  it("máscara mexida pela metade não vai: pede o documento inteiro ou o campo como estava", () => {
    const campos = { ...camposDoLead(MASCARADO), documento: "***.456.789-*" };
    const r = validarEdicao(campos, MASCARADO, CONTEXTO);
    assert.equal(r.dados, undefined);
    assert.match(r.erros.documento ?? "", /inteiro/);
  });
});
