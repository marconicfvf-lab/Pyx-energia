import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  descricaoDoEfetivo,
  efetivo,
  LIMITES,
  lerPercentual,
  margemDaUsinaPassaDoTeto,
  mensagemDaUsinaAcimaDoGerador,
  mensagemDoGeradorAbaixoDaUsina,
  mensagemDoPisoAcimaDaMargem,
} from "./margens.ts";

const lido = (texto: string) => {
  const r = lerPercentual(texto);
  return r.ok ? r.valor : r.erro;
};

describe("LIMITES", () => {
  it("são os do banco: percentual de 0 a 100 com 2 casas, capacidade positiva", () => {
    assert.equal(LIMITES.percentualMaximo, 100);
    assert.equal(LIMITES.percentualMinimo, 0);
    assert.equal(LIMITES.casasDoPercentual, 2);
    assert.equal(LIMITES.capacidadeMinimaKwp, 0.01);
  });
});

describe("lerPercentual", () => {
  it("30, 30,5 e 30,50 viram número", () => {
    assert.equal(lido("30"), 30);
    assert.equal(lido("30,5"), 30.5);
    assert.equal(lido("30,50"), 30.5);
    assert.equal(lido("0"), 0);
    assert.equal(lido("100"), 100);
    assert.equal(lido("100,00"), 100);
    assert.equal(lido(" 30% "), 30);
  });

  it("recusa texto, negativo, mais de duas casas e acima de 100, com a frase certa", () => {
    assert.equal(lido("abc"), "Use só números e vírgula nos decimais, por exemplo 30,5.");
    assert.equal(lido("-1"), "O valor não pode ser negativo.");
    assert.equal(lido("30,555"), "Use no máximo 2 casas decimais.");
    assert.equal(lido("100,01"), "O valor não pode passar de 100%.");
    assert.equal(lido("101"), "O valor não pode passar de 100%.");
    assert.equal(lido(""), "Informe um valor.");
  });

  it("recusa \"0.050\" (não é 50%) e os outros zeros à esquerda; aceita 0,5 e 0", () => {
    for (const texto of ["0.500", "00.500", "0.050", "0500"]) {
      const r = lerPercentual(texto);
      assert.equal(r.ok, false, texto);
      assert.match(r.ok ? "" : r.erro, /zero/, texto);
    }
    assert.equal(lido("0,5"), 0.5);
    assert.equal(lido("0"), 0);
  });
});

describe("efetivo", () => {
  it("vazio herda o padrão do gerador; valor próprio vale, até o zero", () => {
    assert.deepEqual(efetivo(null, 30), { valor: 30, herdado: true });
    assert.deepEqual(efetivo(45, 30), { valor: 45, herdado: false });
    assert.deepEqual(efetivo(0, 30), { valor: 0, herdado: false });
  });
});

describe("descricaoDoEfetivo", () => {
  it("mostra o valor que vale e de onde ele vem", () => {
    assert.equal(descricaoDoEfetivo(null, 30), "30% (herda do gerador)");
    assert.equal(descricaoDoEfetivo(12.25, 30), "12,25% (valor próprio)");
  });
});

describe("mensagemDoPisoAcimaDaMargem", () => {
  it("só reclama quando o piso passa da margem (igual está bem)", () => {
    assert.equal(mensagemDoPisoAcimaDaMargem(30, 3), null);
    assert.equal(mensagemDoPisoAcimaDaMargem(3, 3), null);
    assert.equal(mensagemDoPisoAcimaDaMargem(3, 5), "O piso de spread (5%) não pode ser maior que a margem (3%).");
  });
});

describe("teto da margem da usina (decisão do dono, migração 0008)", () => {
  it("a margem própria passa do teto só quando é maior que a do gerador (igual vale)", () => {
    assert.equal(margemDaUsinaPassaDoTeto(40, 40), false);
    assert.equal(margemDaUsinaPassaDoTeto(35, 40), false);
    assert.equal(margemDaUsinaPassaDoTeto(0, 0), false);
    assert.equal(margemDaUsinaPassaDoTeto(40.01, 40), true);
  });

  it("as frases dizem a regra e o valor do gerador", () => {
    assert.equal(mensagemDaUsinaAcimaDoGerador(40), "A margem da usina não pode passar da margem do gerador (40%).");
    assert.equal(
      mensagemDoGeradorAbaixoDaUsina("Usina Mossoró", 40, 35),
      'A usina "Usina Mossoró" tem margem própria (40%) acima da margem do gerador (35%).',
    );
  });
});
