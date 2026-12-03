import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Marca } from "@workspace/api-client-react";
import { contraste, MARCA_PADRAO, misturar, textoSobre, variaveisDaMarca } from "./tema.ts";

const PYX: Marca = {
  nomeExibicao: "PYX Energia",
  corPrimaria: "#0E2A22",
  corFundo: "#F6F4EC",
  corDestaque: "#F2A93B",
  feitoComPyx: false,
};

// Review Focus 1: destaque claro sobre fundo claro (a marca "Demonstração" dos dados de exemplo).
const DESTAQUE_CLARO: Marca = {
  nomeExibicao: "Demonstração",
  corPrimaria: "#7A1F5C",
  corFundo: "#FFFFFF",
  corDestaque: "#FFF3B0",
  feitoComPyx: true,
};

// E o caso ainda pior: primária também clara.
const TUDO_CLARO: Marca = { ...DESTAQUE_CLARO, nomeExibicao: "Tudo claro", corPrimaria: "#F0E68C" };

// Fundo escuro: o texto tem de virar claro.
const FUNDO_ESCURO: Marca = {
  nomeExibicao: "Noite",
  corPrimaria: "#1A1A2E",
  corFundo: "#111111",
  corDestaque: "#FFD166",
  feitoComPyx: false,
};

// Primária verde média: o texto cheio passa (4,6:1), a versão suave misturada não passaria.
const VERDE_MEDIO: Marca = { ...PYX, nomeExibicao: "Verde médio", corPrimaria: "#2E7D32" };

// Fundo de tom médio: o texto cheio mal passa, o secundário misturado não passaria.
const FUNDO_MEDIO: Marca = { ...PYX, nomeExibicao: "Fundo médio", corFundo: "#767676" };

/**
 * Os pares texto/fundo devolvidos: cada `--app-sobre-x` (e a versão `--app-sobre-x-suave`,
 * texto secundário) com o seu `--app-x`.
 */
function pares(variaveis: Record<string, string>): Array<[string, string, string]> {
  return Object.entries(variaveis)
    .filter(([nome]) => nome.startsWith("--app-sobre-"))
    .map(([nome, texto]) => {
      const fundo = `--app-${nome.slice("--app-sobre-".length).replace(/-suave$/, "")}`;
      assert.ok(variaveis[fundo], `${nome} sem o fundo ${fundo}`);
      return [fundo, texto, variaveis[fundo]];
    });
}

/** O que o app.css deriva das variáveis (mesmas proporções do color-mix de lá). */
function derivadas(v: Record<string, string>) {
  return {
    superficie: misturar(v["--app-claro"], v["--app-destaque"], 0.96),
    secundario: v["--app-sobre-fundo-suave"],
  };
}

describe("contraste", () => {
  it("preto sobre branco é 21:1", () => {
    assert.ok(Math.abs(contraste("#000000", "#FFFFFF") - 21) < 0.01);
  });

  it("é simétrico e 1:1 para a mesma cor", () => {
    assert.equal(contraste("#F2A93B", "#0E2A22"), contraste("#0E2A22", "#F2A93B"));
    assert.equal(contraste("#7A1F5C", "#7A1F5C"), 1);
  });
});

describe("textoSobre", () => {
  it("âmbar pede texto escuro: o quase-preto neutro de reserva (não o verde de uma empresa)", () => {
    assert.equal(textoSobre("#F2A93B"), "#1A1A1A");
  });

  it("marca de outra empresa com primária clara: nenhum texto sai no verde da PYX", () => {
    const v = variaveisDaMarca(TUDO_CLARO);
    for (const [nome, valor] of Object.entries(v)) {
      if (nome.startsWith("--app-sobre-")) assert.notEqual(valor, "#0E2A22", nome);
    }
  });

  it("verde escuro pede texto claro", () => {
    assert.equal(textoSobre("#0E2A22"), "#FFFFFF");
  });

  it("cinza médio, onde nem verde escuro nem branco chegam a 4,5, ainda devolve texto legível", () => {
    for (const cor of ["#777777", "#808080", "#6B6B6B"]) {
      assert.ok(contraste(textoSobre(cor), cor) >= 4.5, cor);
    }
  });
});

describe("misturar (espelho do color-mix em srgb)", () => {
  it("nos extremos devolve as próprias cores", () => {
    assert.equal(misturar("#0E2A22", "#F6F4EC", 1), "#0E2A22");
    assert.equal(misturar("#0E2A22", "#F6F4EC", 0), "#F6F4EC");
  });
});

describe("variaveisDaMarca", () => {
  it("PYX: primária #0E2A22 e texto sobre o destaque com contraste de pelo menos 4,5", () => {
    const v = variaveisDaMarca(PYX);
    assert.equal(v["--app-primaria"], "#0E2A22");
    assert.equal(v["--app-fundo"], "#F6F4EC");
    assert.equal(v["--app-destaque"], "#F2A93B");
    assert.ok(contraste(v["--app-sobre-destaque"], "#F2A93B") >= 4.5);
  });

  it("PYX: o texto é o verde da marca e, sobre o verde, o papel do fundo (como na maquete)", () => {
    const v = variaveisDaMarca(PYX);
    assert.equal(v["--app-sobre-fundo"], "#0E2A22");
    assert.equal(v["--app-sobre-primaria"], "#F6F4EC");
    assert.equal(v["--app-sobre-destaque"], "#0E2A22");
  });

  it("PYX: superfície e texto secundário derivados caem nos valores da maquete", () => {
    const { superficie, secundario } = derivadas(variaveisDaMarca(PYX));
    const perto = (a: string, b: string) => {
      const ca = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
      const cb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
      return ca.every((c, i) => Math.abs(c - cb[i]) <= 6);
    };
    assert.ok(perto(superficie, "#FFFDF6"), `superfície ${superficie}`);
    assert.ok(perto(secundario, "#46544E"), `secundário ${secundario}`);
  });

  it("as versões suaves (texto secundário) vêm calculadas, para o fundo e para a primária", () => {
    for (const marca of [PYX, VERDE_MEDIO, FUNDO_MEDIO]) {
      const v = variaveisDaMarca(marca);
      assert.ok(v["--app-sobre-fundo-suave"], `${marca.nomeExibicao} sem --app-sobre-fundo-suave`);
      assert.ok(v["--app-sobre-primaria-suave"], `${marca.nomeExibicao} sem --app-sobre-primaria-suave`);
    }
  });

  it("PYX: as versões suaves ficam onde a mistura as põe (sem cair no texto cheio)", () => {
    const v = variaveisDaMarca(PYX);
    assert.equal(v["--app-sobre-fundo-suave"], misturar("#0E2A22", "#F6F4EC", 0.78));
    assert.equal(v["--app-sobre-primaria-suave"], misturar("#F6F4EC", "#0E2A22", 0.72));
  });

  it("verde médio (#2E7D32): o texto suave sobre a primária volta ao texto cheio", () => {
    const v = variaveisDaMarca(VERDE_MEDIO);
    assert.ok(contraste(v["--app-sobre-primaria-suave"], "#2E7D32") >= 4.5);
  });

  it("fundo médio (#767676): o texto secundário volta ao texto cheio", () => {
    const v = variaveisDaMarca(FUNDO_MEDIO);
    assert.ok(contraste(v["--app-sobre-fundo-suave"], "#767676") >= 4.5);
  });

  for (const marca of [PYX, DESTAQUE_CLARO, TUDO_CLARO, FUNDO_ESCURO, VERDE_MEDIO, FUNDO_MEDIO]) {
    it(`${marca.nomeExibicao}: todo par texto/fundo devolvido tem contraste de pelo menos 4,5`, () => {
      const v = variaveisDaMarca(marca);
      const lista = pares(v);
      assert.ok(lista.length >= 3, "esperava ao menos fundo, primária e destaque");
      for (const [fundo, texto, cor] of lista) {
        const razao = contraste(texto, cor);
        assert.ok(razao >= 4.5, `${fundo}: ${texto} sobre ${cor} dá ${razao.toFixed(2)}`);
      }
    });

    it(`${marca.nomeExibicao}: texto principal e secundário legíveis também na superfície derivada`, () => {
      const v = variaveisDaMarca(marca);
      const { superficie, secundario } = derivadas(v);
      for (const [texto, fundo] of [
        [v["--app-sobre-fundo"], superficie],
        [secundario, v["--app-fundo"]],
        [secundario, superficie],
      ]) {
        const razao = contraste(texto, fundo);
        assert.ok(razao >= 4.5, `${texto} sobre ${fundo} dá ${razao.toFixed(2)}`);
      }
    });
  }

  it("Review Focus 1, destaque claro sobre fundo claro: o texto sobre o destaque não usa o branco", () => {
    const v = variaveisDaMarca(DESTAQUE_CLARO);
    assert.notEqual(v["--app-sobre-destaque"], "#FFFFFF");
    assert.ok(contraste(v["--app-sobre-destaque"], "#FFF3B0") >= 4.5);
  });

  it("nome da marca sobre a primária: o destaque quando é legível (âmbar sobre verde), senão o texto calculado", () => {
    assert.equal(variaveisDaMarca(PYX)["--app-marca-sobre-primaria"], "#F2A93B");
    const apagado = variaveisDaMarca({ ...PYX, corDestaque: "#1F3D33" });
    assert.equal(apagado["--app-marca-sobre-primaria"], apagado["--app-sobre-primaria"]);
    for (const marca of [DESTAQUE_CLARO, TUDO_CLARO, FUNDO_ESCURO]) {
      const v = variaveisDaMarca(marca);
      assert.ok(contraste(v["--app-marca-sobre-primaria"], v["--app-primaria"]) >= 4.5, marca.nomeExibicao);
    }
  });

  it("primária clara não vira cor de texto", () => {
    const v = variaveisDaMarca(TUDO_CLARO);
    assert.notEqual(v["--app-sobre-fundo"], "#F0E68C");
    assert.ok(contraste(v["--app-sobre-fundo"], "#FFFFFF") >= 4.5);
  });

  it("todas as chaves começam com --app- e cor inválida cai na marca padrão", () => {
    const v = variaveisDaMarca({ ...PYX, corDestaque: "laranja" });
    for (const nome of Object.keys(v)) assert.match(nome, /^--app-/);
    assert.equal(v["--app-destaque"], MARCA_PADRAO.corDestaque);
  });
});
