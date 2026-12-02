import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { alturaDoTeclado } from "./teclado.ts";

describe("alturaDoTeclado", () => {
  it("janela visível menor que a janela: a diferença é o teclado", () => {
    assert.equal(alturaDoTeclado({ alturaDaJanela: 800, alturaVisivel: 500, topoVisivel: 0 }), 300);
  });
  it("desconta a rolagem da janela visual (iOS empurra o topo)", () => {
    assert.equal(alturaDoTeclado({ alturaDaJanela: 800, alturaVisivel: 450, topoVisivel: 50 }), 300);
  });
  it("sem teclado, zero; diferenças pequenas (barra do navegador) não contam", () => {
    assert.equal(alturaDoTeclado({ alturaDaJanela: 800, alturaVisivel: 800, topoVisivel: 0 }), 0);
    assert.equal(alturaDoTeclado({ alturaDaJanela: 800, alturaVisivel: 740, topoVisivel: 0 }), 0);
  });
  it("nunca negativo", () => {
    assert.equal(alturaDoTeclado({ alturaDaJanela: 800, alturaVisivel: 820, topoVisivel: 0 }), 0);
  });
});
