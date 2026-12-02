import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { descricaoDoDocumento, nomeParaBaixar, nomeDoDocumento, rotuloDoTipo } from "./documentos.ts";

const DOC = {
  id: 4,
  kind: "fatura",
  mimeType: "application/pdf",
  fileName: "fatura-novembro.pdf",
  caption: null,
  createdAt: "2026-12-01T15:00:00.000Z",
} as const;

describe("documentos", () => {
  it("rótulo do tipo", () => {
    assert.equal(rotuloDoTipo("fatura"), "Fatura");
    assert.equal(rotuloDoTipo("documento"), "Documento");
    assert.equal(rotuloDoTipo("outro"), "Outro");
  });

  it("nome: o arquivo, senão a legenda, senão o tipo com o número", () => {
    assert.equal(nomeDoDocumento(DOC), "fatura-novembro.pdf");
    assert.equal(nomeDoDocumento({ ...DOC, fileName: null, caption: "Conta de luz" }), "Conta de luz");
    assert.equal(nomeDoDocumento({ ...DOC, fileName: null, caption: null }), "Fatura 4");
    assert.equal(nomeDoDocumento({ ...DOC, fileName: "  ", caption: null }), "Fatura 4");
  });

  it("descrição: tipo, formato e data", () => {
    assert.equal(descricaoDoDocumento(DOC), "Fatura · PDF · 01/12/2026");
    assert.equal(descricaoDoDocumento({ ...DOC, mimeType: "image/png" }), "Fatura · Imagem PNG · 01/12/2026");
    assert.equal(descricaoDoDocumento({ ...DOC, kind: "outro", mimeType: "application/zip" }), "Outro · application/zip · 01/12/2026");
  });

  it("nome para baixar: o do arquivo, ou um montado com a extensão do formato", () => {
    assert.equal(nomeParaBaixar(DOC), "fatura-novembro.pdf");
    assert.equal(nomeParaBaixar({ ...DOC, fileName: null }), "fatura-4.pdf");
    assert.equal(nomeParaBaixar({ ...DOC, fileName: null, mimeType: "image/jpeg" }), "fatura-4.jpg");
    assert.equal(nomeParaBaixar({ ...DOC, fileName: null, mimeType: "application/zip" }), "fatura-4");
  });
});
