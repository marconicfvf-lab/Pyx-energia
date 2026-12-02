import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { usoContraLimite } from "./uso.ts";

const CLIENTES = { singular: "cliente", plural: "clientes" };
const USUARIOS = { singular: "usuário", plural: "usuários" };

describe("usoContraLimite", () => {
  it("abaixo do limite: 'N de L' em tom neutro, com a barra proporcional", () => {
    const l = usoContraLimite(CLIENTES, 3, 5);
    assert.equal(l.texto, "3 de 5 clientes");
    assert.equal(l.tom, "neutro");
    assert.equal(l.percentual, 60);
  });

  it("no limite: tom de atenção e barra cheia", () => {
    const l = usoContraLimite(CLIENTES, 5, 5);
    assert.equal(l.texto, "5 de 5 clientes");
    assert.equal(l.tom, "ambar");
    assert.equal(l.percentual, 100);
  });

  it("acima do limite: tom de atenção, barra presa em 100% e o texto diz que passou", () => {
    const l = usoContraLimite(CLIENTES, 12, 5);
    assert.equal(l.texto, "12 de 5 clientes (acima do limite)");
    assert.equal(l.tom, "ambar");
    assert.equal(l.percentual, 100);
  });

  it("sem limite (nulo): só a contagem, sem barra", () => {
    const l = usoContraLimite(CLIENTES, 12, null);
    assert.equal(l.texto, "12 clientes · sem limite");
    assert.equal(l.tom, "neutro");
    assert.equal(l.percentual, null);
  });

  it("singular quando o número que acompanha a unidade é 1", () => {
    assert.equal(usoContraLimite(USUARIOS, 1, null).texto, "1 usuário · sem limite");
    assert.equal(usoContraLimite(USUARIOS, 1, 1).texto, "1 de 1 usuário");
    assert.equal(usoContraLimite(USUARIOS, 0, null).texto, "0 usuários · sem limite");
  });

  it("limite zero: nada cabe; vazio já está no limite", () => {
    const l = usoContraLimite(CLIENTES, 0, 0);
    assert.equal(l.texto, "0 de 0 clientes");
    assert.equal(l.tom, "ambar");
    assert.equal(l.percentual, 100);
  });

  it("arredonda a porcentagem para o inteiro mais próximo", () => {
    assert.equal(usoContraLimite(CLIENTES, 1, 3).percentual, 33);
    assert.equal(usoContraLimite(CLIENTES, 2, 3).percentual, 67);
  });
});
