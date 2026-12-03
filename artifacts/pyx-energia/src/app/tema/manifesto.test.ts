import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { enderecoDoManifesto, manifestoDoApp, restauracaoDoManifesto } from "./manifesto.ts";

describe("enderecoDoManifesto", () => {
  it("aponta para a API na mesma origem", () => {
    assert.equal(enderecoDoManifesto("pyx"), "/api/manifesto?empresa=pyx");
  });

  it("respeita uma base de API diferente, sem barra duplicada", () => {
    assert.equal(enderecoDoManifesto("pyx", "https://api.exemplo.test/"), "https://api.exemplo.test/api/manifesto?empresa=pyx");
  });

  it("codifica o identificador", () => {
    assert.equal(enderecoDoManifesto("a&b=c"), "/api/manifesto?empresa=a%26b%3Dc");
  });
});

describe("manifestoDoApp", () => {
  it("devolve o endereço quando a empresa é conhecida", () => {
    assert.equal(manifestoDoApp("demonstracao"), "/api/manifesto?empresa=demonstracao");
  });

  it("não aponta nada sem empresa (entrada, estados de acesso)", () => {
    assert.equal(manifestoDoApp(undefined), null);
    assert.equal(manifestoDoApp(null), null);
    assert.equal(manifestoDoApp(""), null);
  });
});

describe("restauracaoDoManifesto", () => {
  it("remove o link que o app criou quando a página não tinha manifesto", () => {
    assert.deepEqual(restauracaoDoManifesto(null), { acao: "remover" });
  });

  it("devolve o endereço que havia antes", () => {
    assert.deepEqual(restauracaoDoManifesto("/site.webmanifest"), { acao: "definir", valor: "/site.webmanifest" });
  });
});
