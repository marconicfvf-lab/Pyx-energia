import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseSiteSummary } from "./siteSummary.ts";

const triagem = (nome: string, cidade: string, tipo: string, distribuidora: string) =>
  `Olá! Sou ${nome}, de ${cidade}. Falei com o PYX no site: ${tipo}, conta média de R$ 1200, sou quem decide, quero começar neste mês. ` +
  `Distribuidora: ${distribuidora}. Pode me mandar a proposta? Sei que para a proposta preciso enviar aqui a foto/PDF da minha última conta de luz.`;

describe("resumo da triagem do site", () => {
  it("aproveita nome, cidade, estado, tipo e distribuidora", () => {
    assert.deepEqual(parseSiteSummary(triagem("Maria Teste", "Recife", "Casa", "Neoenergia Pernambuco")), {
      name: "Maria Teste",
      city: "Recife",
      state: "PE",
      customerType: "CPF",
      distributor: "Neoenergia Pernambuco",
    });
  });

  it("separa a sigla da cidade e entende empresa com várias unidades", () => {
    const lido = parseSiteSummary(
      triagem("João", "Feira de Santana, BA", "Empresa com várias unidades", "Neoenergia Coelba"),
    );
    assert.equal(lido?.city, "Feira de Santana");
    assert.equal(lido?.state, "BA");
    assert.equal(lido?.customerType, "CNPJ");
  });

  it("lê também o texto do simulador", () => {
    assert.deepEqual(
      parseSiteSummary(
        "Olá! Sou Ana, de Natal/RN. Meu WhatsApp é (84) 99999-0000. Minha conta de luz é de aproximadamente R$ 900 por mês e a simulação mostrou uma economia de cerca de R$ 144 por mês (20% sobre a parte compensável).",
      ),
      { name: "Ana", city: "Natal", state: "RN" },
    );
  });

  it("lê a triagem do Piauí, em espera", () => {
    assert.deepEqual(
      parseSiteSummary(
        "Olá! Sou Ana, de Teresina. Falei com o PYX no site: quero saber quando a PYX começar a atender o Piauí. Distribuidora: Equatorial Piauí.",
      ),
      { name: "Ana", city: "Teresina", state: "PI", distributor: "Equatorial Piauí" },
    );
  });

  it("mensagem comum não é resumo", () => {
    assert.equal(parseSiteSummary("Olá! Sou a Maria, quero economizar"), null);
    assert.equal(parseSiteSummary("oi"), null);
  });
});
