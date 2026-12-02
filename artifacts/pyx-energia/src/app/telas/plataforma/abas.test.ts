import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ABAS, escreverPlataforma, lerPlataforma } from "./abas.ts";

describe("lerPlataforma", () => {
  it("sem nada na URL abre Empresas", () => {
    assert.deepEqual(lerPlataforma(""), { aba: "empresas", uf: "" });
    assert.deepEqual(lerPlataforma("?"), { aba: "empresas", uf: "" });
  });

  it("lê cada aba pelo nome", () => {
    assert.equal(lerPlataforma("?aba=planos").aba, "planos");
    assert.equal(lerPlataforma("?aba=distribuidoras").aba, "distribuidoras");
    assert.equal(lerPlataforma("aba=empresas").aba, "empresas");
  });

  it("aba desconhecida cai em Empresas", () => {
    assert.equal(lerPlataforma("?aba=usuarios").aba, "empresas");
    assert.equal(lerPlataforma("?aba=").aba, "empresas");
  });

  it("lê a UF só em maiúsculas e só se for uma UF de verdade", () => {
    assert.equal(lerPlataforma("?aba=distribuidoras&uf=PE").uf, "PE");
    assert.equal(lerPlataforma("?aba=distribuidoras&uf=pe").uf, "PE");
    assert.equal(lerPlataforma("?aba=distribuidoras&uf=XX").uf, "");
  });
});

describe("escreverPlataforma", () => {
  it("a aba padrão não aparece na URL", () => {
    assert.equal(escreverPlataforma({ aba: "empresas", uf: "" }), "");
  });

  it("escreve a aba e, nas distribuidoras, a UF", () => {
    assert.equal(escreverPlataforma({ aba: "planos", uf: "" }), "?aba=planos");
    assert.equal(escreverPlataforma({ aba: "distribuidoras", uf: "CE" }), "?aba=distribuidoras&uf=CE");
  });

  it("a UF não vai para a URL das outras abas", () => {
    assert.equal(escreverPlataforma({ aba: "planos", uf: "CE" }), "?aba=planos");
  });

  it("o que se escreve se lê de volta", () => {
    for (const aba of ABAS.map((a) => a.id)) {
      const f = { aba, uf: aba === "distribuidoras" ? ("BA" as const) : ("" as const) };
      assert.deepEqual(lerPlataforma(escreverPlataforma(f)), f);
    }
  });
});
