import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Marca } from "@workspace/api-client-react";
import { contraste, MARCA_PADRAO, textoSobre, variaveisDaMarca } from "../../tema/tema.ts";
import {
  avisosDeContraste,
  camposDaMarca,
  marcaCandidata,
  mudouAMarca,
  normalizarCor,
  validarMarca,
} from "./marca.ts";

const PYX: Marca = { nomeExibicao: "PYX Energia", corPrimaria: "#0E2A22", corFundo: "#F6F4EC", corDestaque: "#F2A93B", feitoComPyx: false };

describe("normalizarCor", () => {
  it("aceita #RRGGBB digitado em qualquer caixa, com ou sem #, e devolve em maiúsculas", () => {
    assert.equal(normalizarCor("#0e2a22"), "#0E2A22");
    assert.equal(normalizarCor("0E2A22"), "#0E2A22");
    assert.equal(normalizarCor("  #f2a93b "), "#F2A93B");
  });
  it("recusa o que não é #RRGGBB", () => {
    for (const ruim of ["", "#fff", "#12345", "#1234567", "#GGGGGG", "azul", "rgb(1,2,3)", "#12 456"]) {
      assert.equal(normalizarCor(ruim), null, ruim);
    }
  });
});

describe("validarMarca", () => {
  it("devolve a marca pronta para a API (cores em maiúsculas, nome aparado) e preserva o feitoComPyx", () => {
    const r = validarMarca({ ...camposDaMarca(PYX), nomeExibicao: "  PYX Solar  ", corDestaque: "#aabbcc", feitoComPyx: true });
    assert.deepEqual(r.erros, {});
    assert.deepEqual(r.dados, { nomeExibicao: "PYX Solar", corPrimaria: "#0E2A22", corFundo: "#F6F4EC", corDestaque: "#AABBCC", feitoComPyx: true });
  });
  it("nome vazio ou acima de 120 caracteres", () => {
    assert.match(validarMarca({ ...camposDaMarca(PYX), nomeExibicao: "   " }).erros.nomeExibicao ?? "", /nome/i);
    assert.match(validarMarca({ ...camposDaMarca(PYX), nomeExibicao: "x".repeat(121) }).erros.nomeExibicao ?? "", /120/);
    assert.equal(validarMarca({ ...camposDaMarca(PYX), nomeExibicao: "x".repeat(120) }).erros.nomeExibicao, undefined);
  });
  it("cada cor inválida recebe a sua mensagem, e não há dados", () => {
    const r = validarMarca({ ...camposDaMarca(PYX), corPrimaria: "verde", corFundo: "#12", corDestaque: "#F2A93B" });
    assert.match(r.erros.corPrimaria ?? "", /#RRGGBB/);
    assert.match(r.erros.corFundo ?? "", /#RRGGBB/);
    assert.equal(r.erros.corDestaque, undefined);
    assert.equal(r.dados, undefined);
  });
});

describe("marcaCandidata (a prévia)", () => {
  it("cor ainda inválida na digitação mantém a cor salva naquele campo, e as válidas já valem", () => {
    const m = marcaCandidata({ ...camposDaMarca(PYX), corPrimaria: "#12", corDestaque: "#aabbcc", nomeExibicao: "Outra" }, PYX);
    assert.equal(m.corPrimaria, PYX.corPrimaria);
    assert.equal(m.corDestaque, "#AABBCC");
    assert.equal(m.nomeExibicao, "Outra");
  });
  it("nome vazio na prévia usa o nome salvo", () => {
    assert.equal(marcaCandidata({ ...camposDaMarca(PYX), nomeExibicao: "  " }, PYX).nomeExibicao, PYX.nomeExibicao);
  });
});

describe("mudouAMarca", () => {
  it("compara depois de normalizar", () => {
    assert.equal(mudouAMarca(camposDaMarca(PYX), PYX), false);
    assert.equal(mudouAMarca({ ...camposDaMarca(PYX), corFundo: "#f6f4ec" }, PYX), false);
    assert.equal(mudouAMarca({ ...camposDaMarca(PYX), nomeExibicao: "PYX Energia " }, PYX), false);
    assert.equal(mudouAMarca({ ...camposDaMarca(PYX), corFundo: "#FFFFFF" }, PYX), true);
    assert.equal(mudouAMarca({ ...camposDaMarca(PYX), feitoComPyx: true }, PYX), true);
  });
});

describe("avisosDeContraste", () => {
  it("a marca da PYX e a da Demonstração não geram aviso", () => {
    assert.deepEqual(avisosDeContraste(PYX), []);
    assert.deepEqual(avisosDeContraste({ ...MARCA_PADRAO }), []);
    assert.deepEqual(
      avisosDeContraste({ nomeExibicao: "Demonstração", corPrimaria: "#4C1D95", corFundo: "#FFFFFF", corDestaque: "#FFF3B0", feitoComPyx: false }),
      [],
    );
  });
  it("cor principal parecida com o fundo", () => {
    const avisos = avisosDeContraste({ ...PYX, corPrimaria: "#E8E4D4", corDestaque: "#0E2A22" });
    assert.equal(avisos.length, 1);
    assert.equal(avisos[0].id, "principal-fundo");
    assert.match(avisos[0].texto, /cor principal/);
    assert.match(avisos[0].texto, /cor de fundo/);
    const razao = contraste("#E8E4D4", PYX.corFundo).toFixed(1).replace(".", ",");
    assert.ok(avisos[0].texto.includes(`${razao}:1`), avisos[0].texto);
    assert.match(avisos[0].texto, /4,5:1/);
  });
  it("o texto diz o que se perde (separação entre áreas), sem prometer que o texto fica ilegível", () => {
    const todos = avisosDeContraste({ nomeExibicao: "x", corPrimaria: "#777777", corFundo: "#808080", corDestaque: "#707070", feitoComPyx: false });
    for (const a of todos) {
      assert.match(a.texto, /misturar/);
      assert.doesNotMatch(a.texto, /apagad|ilegív/i);
    }
  });
  it("destaque parecido com a cor principal", () => {
    const avisos = avisosDeContraste({ ...PYX, corDestaque: "#1B3B30" });
    assert.deepEqual(avisos.map((a) => a.id), ["destaque-principal"]);
    assert.match(avisos[0].texto, /cor de destaque/);
  });
  it("os dois pares", () => {
    const avisos = avisosDeContraste({ nomeExibicao: "x", corPrimaria: "#777777", corFundo: "#808080", corDestaque: "#707070", feitoComPyx: false });
    assert.deepEqual(avisos.map((a) => a.id), ["principal-fundo", "destaque-principal"]);
  });
});

describe("a prévia usa as contas do tema", () => {
  it("o texto sobre cada cor, na prévia, é o calculado por textoSobre e legível", () => {
    const m: Marca = { nomeExibicao: "x", corPrimaria: "#F2A93B", corFundo: "#FFFFFF", corDestaque: "#FFF3B0", feitoComPyx: false };
    const v = variaveisDaMarca(marcaCandidata(camposDaMarca(m), PYX));
    assert.equal(v["--app-sobre-destaque"] === textoSobre("#FFF3B0") || contraste(v["--app-sobre-destaque"], "#FFF3B0") >= 4.5, true);
    assert.ok(contraste(v["--app-sobre-primaria"], "#F2A93B") >= 4.5);
  });
});
