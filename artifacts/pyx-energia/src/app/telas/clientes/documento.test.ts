import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  documentoParaExibir,
  formatarDocumento,
  mascararDocumento,
  mascararEntrada,
  somenteDigitos,
} from "./documento.ts";

const CPF = "12345678909";
const CNPJ = "12345678000190";

describe("somenteDigitos", () => {
  it("tira tudo que não é dígito", () => {
    assert.equal(somenteDigitos("123.456.789-09"), "12345678909");
    assert.equal(somenteDigitos(" 12.345.678/0001-90 "), "12345678000190");
    assert.equal(somenteDigitos("abc"), "");
  });
});

describe("formatarDocumento", () => {
  it("CPF e CNPJ completos ganham a pontuação", () => {
    assert.equal(formatarDocumento(CPF), "123.456.789-09");
    assert.equal(formatarDocumento(CNPJ), "12.345.678/0001-90");
  });

  it("o que não tem 11 nem 14 dígitos volta como veio; vazio vira travessão", () => {
    assert.equal(formatarDocumento("1234"), "1234");
    assert.equal(formatarDocumento(""), "—");
  });
});

describe("mascararDocumento", () => {
  it("CPF: só os dígitos 4 a 9 ficam à vista", () => {
    assert.equal(mascararDocumento(CPF), "***.456.789-**");
  });

  it("CNPJ: só o miolo (sem a filial e o verificador) fica à vista", () => {
    assert.equal(mascararDocumento(CNPJ), "**.345.678/0001-**");
  });

  it("aceita o número já pontuado", () => {
    assert.equal(mascararDocumento("123.456.789-09"), "***.456.789-**");
  });

  it("forma estranha não mostra dígito nenhum; vazio vira travessão", () => {
    assert.equal(mascararDocumento("12345"), "***");
    assert.equal(mascararDocumento(""), "—");
  });

  it("o resultado nunca contém o número inteiro", () => {
    assert.ok(!mascararDocumento(CPF).includes("123"));
    assert.ok(!mascararDocumento(CPF).includes("09"));
    assert.ok(!mascararDocumento(CNPJ).includes("90"));
  });
});

describe("documentoParaExibir (quem vê o número inteiro)", () => {
  it("na lista, mascarado para todos", () => {
    assert.equal(documentoParaExibir(CPF, { onde: "lista", perfil: "administrador" }), "***.456.789-**");
    assert.equal(documentoParaExibir(CPF, { onde: "lista", perfil: "vendedor" }), "***.456.789-**");
  });

  it("na ficha, o administrador vê inteiro e formatado", () => {
    assert.equal(documentoParaExibir(CPF, { onde: "ficha", perfil: "administrador" }), "123.456.789-09");
    assert.equal(documentoParaExibir(CNPJ, { onde: "ficha", perfil: "administrador" }), "12.345.678/0001-90");
  });

  it("na ficha, quem não é administrador vê mascarado", () => {
    for (const perfil of ["vendedor", "gerador", "cliente"] as const) {
      assert.equal(documentoParaExibir(CPF, { onde: "ficha", perfil }), "***.456.789-**");
      assert.equal(documentoParaExibir(CNPJ, { onde: "ficha", perfil }), "**.345.678/0001-**");
    }
  });
});

describe("valor que já chega mascarado do servidor (vendedor)", () => {
  const CPF_MASCARADO = "***.456.789-**";
  const CNPJ_MASCARADO = "**.345.678/0001-**";

  it("mascararDocumento devolve como veio, sem estragar", () => {
    assert.equal(mascararDocumento(CPF_MASCARADO), CPF_MASCARADO);
    assert.equal(mascararDocumento(CNPJ_MASCARADO), CNPJ_MASCARADO);
  });

  it("formatarDocumento devolve como veio", () => {
    assert.equal(formatarDocumento(CPF_MASCARADO), CPF_MASCARADO);
    assert.equal(formatarDocumento(CNPJ_MASCARADO), CNPJ_MASCARADO);
  });

  it("documentoParaExibir mostra a mesma máscara na lista e na ficha, para qualquer perfil", () => {
    for (const perfil of ["administrador", "vendedor"] as const) {
      for (const onde of ["lista", "ficha"] as const) {
        assert.equal(documentoParaExibir(CPF_MASCARADO, { onde, perfil }), CPF_MASCARADO);
        assert.equal(documentoParaExibir(CNPJ_MASCARADO, { onde, perfil }), CNPJ_MASCARADO);
      }
    }
  });
});

describe("mascararEntrada (campo enquanto se digita)", () => {
  it("monta o CPF aos poucos", () => {
    assert.equal(mascararEntrada("123"), "123");
    assert.equal(mascararEntrada("1234"), "123.4");
    assert.equal(mascararEntrada("1234567"), "123.456.7");
    assert.equal(mascararEntrada("123456789"), "123.456.789");
    assert.equal(mascararEntrada("1234567890"), "123.456.789-0");
    assert.equal(mascararEntrada("12345678909"), "123.456.789-09");
  });

  it("passando de 11 dígitos vira CNPJ", () => {
    assert.equal(mascararEntrada("123456789012"), "12.345.678/9012");
    assert.equal(mascararEntrada("123456780001"), "12.345.678/0001");
    assert.equal(mascararEntrada("1234567800019"), "12.345.678/0001-9");
    assert.equal(mascararEntrada("12345678000190"), "12.345.678/0001-90");
  });

  it("ignora letras e corta no 14º dígito; vazio fica vazio", () => {
    assert.equal(mascararEntrada("12a3"), "123");
    assert.equal(mascararEntrada("123456780001909999"), "12.345.678/0001-90");
    assert.equal(mascararEntrada(""), "");
  });

  it("apagar o último caractere pontuado deixa o número consistente", () => {
    assert.equal(mascararEntrada("123.456.789-"), "123.456.789");
    assert.equal(mascararEntrada("123.456.789"), "123.456.789");
  });
});
