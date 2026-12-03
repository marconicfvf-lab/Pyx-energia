import { describe, expect, it } from "vitest";
import { normalizarDocumento } from "../src/services/documento";
import { gerarCnpj, gerarCpf } from "./documentos-de-teste";

const trocarUltimo = (valor: string) => valor.slice(0, -1) + String((Number(valor.at(-1)) + 1) % 10);

const CPF = gerarCpf([1, 2, 3, 4, 5, 6, 7, 8, 9]);
const CNPJ = gerarCnpj([1, 2, 3, 4, 5, 6, 7, 8, 0, 0, 0, 1]);

describe("normalizarDocumento", () => {
  it("aceita CPF válido com e sem pontuação", () => {
    const pontuado = `${CPF.slice(0, 3)}.${CPF.slice(3, 6)}.${CPF.slice(6, 9)}-${CPF.slice(9)}`;
    expect(normalizarDocumento(CPF)).toEqual({ tipo: "fisica", digitos: CPF });
    expect(normalizarDocumento(pontuado)).toEqual({ tipo: "fisica", digitos: CPF });
  });

  it("aceita CNPJ válido com e sem pontuação", () => {
    const pontuado = `${CNPJ.slice(0, 2)}.${CNPJ.slice(2, 5)}.${CNPJ.slice(5, 8)}/${CNPJ.slice(8, 12)}-${CNPJ.slice(12)}`;
    expect(normalizarDocumento(CNPJ)).toEqual({ tipo: "juridica", digitos: CNPJ });
    expect(normalizarDocumento(pontuado)).toEqual({ tipo: "juridica", digitos: CNPJ });
  });

  it("recusa CPF e CNPJ com o último dígito trocado", () => {
    expect(normalizarDocumento(trocarUltimo(CPF))).toBeNull();
    expect(normalizarDocumento(trocarUltimo(CNPJ))).toBeNull();
  });

  it("recusa dígitos todos iguais, mesmo com verificadores que batem", () => {
    expect(normalizarDocumento("11111111111")).toBeNull();
    expect(normalizarDocumento("00000000000000")).toBeNull();
  });

  it("recusa quantidade de dígitos diferente de 11 ou 14, e texto sem dígitos", () => {
    expect(normalizarDocumento(CPF.slice(0, 10))).toBeNull();
    expect(normalizarDocumento(CNPJ + "0")).toBeNull();
    expect(normalizarDocumento("")).toBeNull();
    expect(normalizarDocumento("abc")).toBeNull();
  });
});
