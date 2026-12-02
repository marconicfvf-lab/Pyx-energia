import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { lerNumeroBr, mensagemDoNumero, textoDoNumero } from "./numeroBr.ts";

const valor = (texto: string, casas = 2) => {
  const lido = lerNumeroBr(texto, casas);
  return lido.ok ? lido.valor : lido.motivo;
};

describe("lerNumeroBr", () => {
  it("aceita inteiro, vírgula decimal e zeros à direita", () => {
    assert.equal(valor("30"), 30);
    assert.equal(valor("30,5"), 30.5);
    assert.equal(valor("30,50"), 30.5);
    assert.equal(valor("0,05"), 0.05);
    assert.equal(valor("0"), 0);
  });

  it("aceita espaços nas pontas e o ponto de milhar (opcional)", () => {
    assert.equal(valor("  30,5 "), 30.5);
    assert.equal(valor("1.250,5"), 1250.5);
    assert.equal(valor("1250,5"), 1250.5);
    assert.equal(valor("18.000", 0), 18000);
    assert.equal(valor("1.234.567"), 1234567);
  });

  it("recusa texto, ponto que não é de milhar e vírgulas demais", () => {
    for (const texto of ["abc", "30a", "30.5", "1.25.0", "12.34,5", "1,2,3", "30,", ",5", "--1", "1e3"]) {
      assert.equal(valor(texto), "formato", texto);
    }
  });

  it("recusa zero à esquerda (\"0.500\" não é 500 nem meio), com frase em português", () => {
    for (const texto of ["0.500", "00.500", "0.050", "0500", "05", "00", "00,5"]) {
      assert.equal(valor(texto, 2), "zero", texto);
    }
    assert.match(mensagemDoNumero("zero"), /zero/);
  });

  it("continua aceitando 0,5, 0, 1.000 e 1.250,5", () => {
    assert.equal(valor("0,5"), 0.5);
    assert.equal(valor("0"), 0);
    assert.equal(valor("1.000", 0), 1000);
    assert.equal(valor("1.250,5"), 1250.5);
  });

  it("recusa vazio e negativo", () => {
    assert.equal(valor(""), "vazio");
    assert.equal(valor("   "), "vazio");
    assert.equal(valor("-1"), "negativo");
    assert.equal(valor("-0,5"), "negativo");
  });

  it("recusa mais casas decimais do que o permitido", () => {
    assert.equal(valor("30,555"), "casas");
    assert.equal(valor("30,5", 0), "casas");
    assert.equal(valor("30,00", 0), "casas");
  });
});

describe("textoDoNumero", () => {
  it("volta ao que se digitaria no campo (vírgula, sem milhar)", () => {
    assert.equal(textoDoNumero(30), "30");
    assert.equal(textoDoNumero(30.5), "30,5");
    assert.equal(textoDoNumero(1250.5), "1250,5");
    assert.equal(textoDoNumero(0.05), "0,05");
  });
});

describe("mensagemDoNumero", () => {
  it("cada motivo tem uma frase em português", () => {
    assert.equal(mensagemDoNumero("vazio"), "Informe um valor.");
    assert.equal(mensagemDoNumero("formato"), "Use só números e vírgula nos decimais, por exemplo 30,5.");
    assert.equal(mensagemDoNumero("negativo"), "O valor não pode ser negativo.");
    assert.equal(mensagemDoNumero("casas", 2), "Use no máximo 2 casas decimais.");
    assert.equal(mensagemDoNumero("casas", 0), "Use um número inteiro, sem decimais.");
  });
});
