import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { caminhoDoLeadDoAviso, fraseDoAviso, nomeAcessivelComSelo, textoDoSelo } from "./avisos.ts";

describe("fraseDoAviso", () => {
  it("contato repetido: quem tentou e qual lead já é o contato", () => {
    assert.equal(
      fraseDoAviso({ tipo: "contato_repetido", leadId: 12, leadNome: "Maria Silva", solicitanteNome: "Vendedor Um" }),
      "Vendedor Um tentou cadastrar um contato que já é o lead Maria Silva",
    );
  });
  it("sem nome do solicitante ou sem o lead (excluído), a frase continua inteira", () => {
    assert.equal(
      fraseDoAviso({ tipo: "contato_repetido", leadId: 12, leadNome: "Maria Silva", solicitanteNome: null }),
      "Alguém tentou cadastrar um contato que já é o lead Maria Silva",
    );
    assert.equal(
      fraseDoAviso({ tipo: "contato_repetido", leadId: null, leadNome: null, solicitanteNome: "Vendedor Um" }),
      "Vendedor Um tentou cadastrar um contato de um lead que não existe mais",
    );
  });
  it("tipo que o app não conhece mostra o código, sem quebrar", () => {
    assert.equal(fraseDoAviso({ tipo: "coisa_nova", leadId: null, leadNome: null, solicitanteNome: null }), "Aviso: coisa_nova");
  });
});

describe("caminhoDoLeadDoAviso", () => {
  it("o caminho da ficha, ou null quando o lead não existe mais", () => {
    assert.equal(caminhoDoLeadDoAviso({ leadId: 12, leadNome: "Maria" }), "/leads/12");
    assert.equal(caminhoDoLeadDoAviso({ leadId: null, leadNome: null }), null);
  });
});

describe("selo de avisos abertos", () => {
  it("o número, até 99", () => {
    assert.equal(textoDoSelo(2), "2");
    assert.equal(textoDoSelo(99), "99");
    assert.equal(textoDoSelo(100), "99+");
  });
  it("o nome acessível diz quantos estão abertos", () => {
    assert.equal(nomeAcessivelComSelo("Avisos", 2), "Avisos, 2 abertos");
    assert.equal(nomeAcessivelComSelo("Avisos", 1), "Avisos, 1 aberto");
    assert.equal(nomeAcessivelComSelo("Avisos", 0), "Avisos");
    assert.equal(nomeAcessivelComSelo("Avisos", 150), "Avisos, 150 abertos");
  });
});
