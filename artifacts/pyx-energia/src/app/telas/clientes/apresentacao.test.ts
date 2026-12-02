import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  descricaoDoTipoDePessoa,
  localDaUnidade,
  nomeDaDistribuidora,
  nomeDoResponsavel,
  rotuloDeUnidades,
  SITUACOES_DO_CLIENTE,
  situacaoDoCliente,
} from "./apresentacao.ts";

describe("situacaoDoCliente", () => {
  it("em adesão âmbar, ativo verde, inativo neutra", () => {
    assert.deepEqual(situacaoDoCliente("em_adesao"), { id: "em_adesao", rotulo: "Em adesão", tom: "ambar" });
    assert.deepEqual(situacaoDoCliente("ativo"), { id: "ativo", rotulo: "Ativo", tom: "verde" });
    assert.deepEqual(situacaoDoCliente("inativo"), { id: "inativo", rotulo: "Inativo", tom: "neutro" });
  });

  it("a lista de situações segue a ordem do funil do cliente", () => {
    assert.deepEqual(
      SITUACOES_DO_CLIENTE.map((s) => s.id),
      ["em_adesao", "ativo", "inativo"],
    );
  });
});

describe("nomeDoResponsavel", () => {
  const membros = [
    { id: 3, nome: "Ana Souza", email: "ana@exemplo.test" },
    { id: 4, nome: null, email: "sem-nome@exemplo.test" },
  ];

  it("sem responsável", () => {
    assert.equal(nomeDoResponsavel(null, { perfil: "administrador", membros }), "Sem responsável");
    assert.equal(nomeDoResponsavel(null, { perfil: "vendedor" }), "Sem responsável");
  });

  it("administrador: o nome do membro, ou o e-mail quando não tem nome", () => {
    assert.equal(nomeDoResponsavel(3, { perfil: "administrador", membros }), "Ana Souza");
    assert.equal(nomeDoResponsavel(4, { perfil: "administrador", membros }), "sem-nome@exemplo.test");
  });

  it("administrador: membro que não está na lista, e lista ainda carregando", () => {
    assert.equal(nomeDoResponsavel(99, { perfil: "administrador", membros }), "Responsável não encontrado");
    assert.equal(nomeDoResponsavel(3, { perfil: "administrador" }), "…");
  });

  it("vendedor só enxerga os clientes dele: o responsável é ele mesmo", () => {
    assert.equal(nomeDoResponsavel(3, { perfil: "vendedor" }), "Você");
    assert.equal(nomeDoResponsavel(3, { perfil: "vendedor", nomeDoUsuario: "Vendedor Um" }), "Vendedor Um");
  });
});

describe("rotuloDeUnidades", () => {
  it("singular, plural e nenhuma", () => {
    assert.equal(rotuloDeUnidades(0), "Nenhuma unidade");
    assert.equal(rotuloDeUnidades(1), "1 unidade");
    assert.equal(rotuloDeUnidades(12), "12 unidades");
  });
});

describe("unidade", () => {
  it("cidade/UF", () => {
    assert.equal(localDaUnidade({ cidade: "Recife", uf: "PE" }), "Recife/PE");
  });

  it("nome da distribuidora pelo id; sem a lista (ou sem o id), um texto neutro", () => {
    const lista = [{ id: 1, nome: "Neoenergia Pernambuco", uf: "PE" as const }];
    assert.equal(nomeDaDistribuidora(1, lista), "Neoenergia Pernambuco");
    assert.equal(nomeDaDistribuidora(2, lista), "Distribuidora não encontrada");
    assert.equal(nomeDaDistribuidora(1, undefined), "…");
  });
});

describe("descricaoDoTipoDePessoa", () => {
  it("pessoa física e jurídica", () => {
    assert.equal(descricaoDoTipoDePessoa("fisica"), "Pessoa física (CPF)");
    assert.equal(descricaoDoTipoDePessoa("juridica"), "Pessoa jurídica (CNPJ)");
  });
});
