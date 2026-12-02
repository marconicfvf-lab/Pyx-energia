import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { itemDaRota, itensPara } from "./itens.ts";

const rotulos = (itens: Array<{ rotulo: string }>) => itens.map((i) => i.rotulo);

describe("itensPara", () => {
  it("administrador: Leads, Clientes e Conversas embaixo; o resto em Mais", () => {
    const { principais, mais } = itensPara("administrador", false);
    assert.deepEqual(rotulos(principais), ["Leads", "Clientes", "Conversas"]);
    assert.deepEqual(rotulos(mais), ["Campanhas", "Geradores", "Equipe", "Empresa", "Avisos", "Auditoria"]);
  });

  it("administrador super administrador ganha Plataforma no fim de Mais", () => {
    const { mais } = itensPara("administrador", true);
    assert.deepEqual(rotulos(mais), [
      "Campanhas",
      "Geradores",
      "Equipe",
      "Empresa",
      "Avisos",
      "Auditoria",
      "Plataforma",
    ]);
  });

  it("vendedor: Leads, Clientes e Conversas; Mais sem telas (só sair e trocar de empresa)", () => {
    const { principais, mais } = itensPara("vendedor", false);
    assert.deepEqual(rotulos(principais), ["Leads", "Clientes", "Conversas"]);
    assert.deepEqual(mais, []);
  });

  it("vendedor não tem Geradores, Equipe, Auditoria nem Campanhas", () => {
    const { principais, mais } = itensPara("vendedor", false);
    const todos = rotulos([...principais, ...mais]);
    for (const proibido of ["Geradores", "Equipe", "Auditoria", "Campanhas", "Empresa", "Avisos", "Plataforma"]) {
      assert.ok(!todos.includes(proibido), proibido);
    }
  });

  for (const perfil of ["gerador", "cliente"] as const) {
    it(`${perfil}: nenhuma tela de dados`, () => {
      assert.deepEqual(itensPara(perfil, false), { principais: [], mais: [] });
    });
  }

  it("os caminhos são relativos a /painel", () => {
    const { principais, mais } = itensPara("administrador", true);
    for (const item of [...principais, ...mais]) assert.match(item.caminho, /^\/[a-z]+$/);
  });
});

describe("itemDaRota", () => {
  it("acha o item pela primeira parte do caminho", () => {
    assert.equal(itemDaRota("/leads"), "leads");
    assert.equal(itemDaRota("/leads/novo"), "leads");
    assert.equal(itemDaRota("/geradores/12"), "geradores");
    assert.equal(itemDaRota("/plataforma"), "plataforma");
  });

  it("rota desconhecida não é de item nenhum", () => {
    assert.equal(itemDaRota("/qualquer"), null);
    assert.equal(itemDaRota("/"), null);
  });
});
