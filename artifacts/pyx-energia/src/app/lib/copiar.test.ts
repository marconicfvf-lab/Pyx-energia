import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { copiarComPlanoB } from "./copiar.ts";

describe("copiarComPlanoB", () => {
  it("com a área de transferência: copia o texto e não mexe na seleção", async () => {
    const escritos: string[] = [];
    let selecoes = 0;
    const r = await copiarComPlanoB("https://exemplo.test/x", {
      escrever: async (t) => void escritos.push(t),
      selecionar: () => void (selecoes += 1),
    });
    assert.equal(r, "copiado");
    assert.deepEqual(escritos, ["https://exemplo.test/x"]);
    assert.equal(selecoes, 0);
  });
  it("sem a API (navegador antigo ou página sem HTTPS): seleciona o texto", async () => {
    let selecoes = 0;
    const r = await copiarComPlanoB("x", { selecionar: () => void (selecoes += 1) });
    assert.equal(r, "selecionado");
    assert.equal(selecoes, 1);
  });
  it("com a API recusando (permissão negada): seleciona o texto, sem estourar", async () => {
    let selecoes = 0;
    const r = await copiarComPlanoB("x", {
      escrever: async () => {
        throw new Error("NotAllowedError");
      },
      selecionar: () => void (selecoes += 1),
    });
    assert.equal(r, "selecionado");
    assert.equal(selecoes, 1);
  });
  it("com a API lançando antes de devolver a Promise: também cai no plano B", async () => {
    let selecoes = 0;
    const r = await copiarComPlanoB("x", {
      escrever: (() => {
        throw new Error("síncrono");
      }) as () => Promise<void>,
      selecionar: () => void (selecoes += 1),
    });
    assert.equal(r, "selecionado");
    assert.equal(selecoes, 1);
  });
});
