import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Configuracoes } from "@workspace/api-client-react";
import {
  adicionarItem,
  alternarEstado,
  camposDasConfiguracoes,
  mudouAsConfiguracoes,
  removerItem,
  validarConfiguracoes,
} from "./configuracoes.ts";

const SALVAS: Configuracoes = {
  estadosAtendidos: ["PE", "BA"],
  diasLeadParado: 3,
  origensLead: ["anúncio", "site"],
  motivosPerda: ["Preço", "Outro"],
  validadeConviteDias: 7,
};

describe("camposDasConfiguracoes", () => {
  it("copia as listas (editar não mexe no que veio da sessão) e põe os números como texto", () => {
    const c = camposDasConfiguracoes(SALVAS);
    assert.deepEqual(c, { estadosAtendidos: ["BA", "PE"], diasLeadParado: "3", origensLead: ["anúncio", "site"], motivosPerda: ["Preço", "Outro"], validadeConviteDias: "7" });
    c.origensLead.push("x");
    assert.equal(SALVAS.origensLead.length, 2);
  });
});

describe("adicionarItem", () => {
  it("apara o texto e põe no fim", () => {
    assert.deepEqual(adicionarItem(["a"], "  indicação de cliente  "), { lista: ["a", "indicação de cliente"] });
  });
  it("não aceita vazio", () => {
    const r = adicionarItem(["a"], "   ");
    assert.deepEqual(r.lista, ["a"]);
    assert.match(r.erro ?? "", /escreva/i);
  });
  it("não aceita repetido, sem olhar maiúsculas, minúsculas nem espaços das pontas", () => {
    const r = adicionarItem(["WhatsApp"], " whatsapp ");
    assert.deepEqual(r.lista, ["WhatsApp"]);
    assert.match(r.erro ?? "", /já está/i);
    assert.match(adicionarItem(["Preço"], "PREÇO").erro ?? "", /já está/i);
  });
  it("até 80 caracteres por item e 50 itens por lista", () => {
    assert.equal(adicionarItem([], "x".repeat(80)).erro, undefined);
    assert.match(adicionarItem([], "x".repeat(81)).erro ?? "", /80/);
    const cheia = Array.from({ length: 50 }, (_, i) => `item ${i}`);
    const r = adicionarItem(cheia, "mais um");
    assert.equal(r.lista.length, 50);
    assert.match(r.erro ?? "", /50/);
  });
  it("não muda a lista recebida", () => {
    const lista = ["a"];
    adicionarItem(lista, "b");
    assert.deepEqual(lista, ["a"]);
  });
});

describe("removerItem", () => {
  it("tira pelo índice e ignora índice que não existe", () => {
    assert.deepEqual(removerItem(["a", "b", "c"], 1), ["a", "c"]);
    assert.deepEqual(removerItem(["a"], 5), ["a"]);
    assert.deepEqual(removerItem(["a"], -1), ["a"]);
  });
});

describe("alternarEstado", () => {
  it("marca e desmarca, sempre em ordem alfabética", () => {
    assert.deepEqual(alternarEstado(["PE"], "BA"), ["BA", "PE"]);
    assert.deepEqual(alternarEstado(["BA", "PE"], "BA"), ["PE"]);
  });
  it("sigla que não existe não entra", () => {
    assert.deepEqual(alternarEstado(["PE"], "XX"), ["PE"]);
  });
});

describe("validarConfiguracoes", () => {
  it("monta o corpo completo da API (o servidor exige as cinco chaves)", () => {
    const r = validarConfiguracoes({ ...camposDasConfiguracoes(SALVAS), diasLeadParado: " 5 ", validadeConviteDias: "14" });
    assert.deepEqual(r.erros, {});
    assert.deepEqual(r.dados, { estadosAtendidos: ["BA", "PE"], diasLeadParado: 5, origensLead: ["anúncio", "site"], motivosPerda: ["Preço", "Outro"], validadeConviteDias: 14 });
  });
  it("sem nenhum estado marcado vale o Brasil todo: é aceito", () => {
    const r = validarConfiguracoes({ ...camposDasConfiguracoes(SALVAS), estadosAtendidos: [] });
    assert.deepEqual(r.dados?.estadosAtendidos, []);
  });
  it("dias para lead parado: inteiro de 1 a 365", () => {
    for (const ruim of ["", "0", "366", "2,5", "abc", "-1"]) {
      const r = validarConfiguracoes({ ...camposDasConfiguracoes(SALVAS), diasLeadParado: ruim });
      assert.match(r.erros.diasLeadParado ?? "", /1 a 365/, ruim);
      assert.equal(r.dados, undefined);
    }
    assert.equal(validarConfiguracoes({ ...camposDasConfiguracoes(SALVAS), diasLeadParado: "365" }).erros.diasLeadParado, undefined);
    assert.equal(validarConfiguracoes({ ...camposDasConfiguracoes(SALVAS), diasLeadParado: "1" }).erros.diasLeadParado, undefined);
  });
  it("validade do convite: inteiro de 1 a 90", () => {
    for (const ruim of ["", "0", "91", "7,5"]) {
      assert.match(validarConfiguracoes({ ...camposDasConfiguracoes(SALVAS), validadeConviteDias: ruim }).erros.validadeConviteDias ?? "", /1 a 90/, ruim);
    }
    assert.equal(validarConfiguracoes({ ...camposDasConfiguracoes(SALVAS), validadeConviteDias: "90" }).erros.validadeConviteDias, undefined);
  });
  it("origens e motivos: ao menos um (sem origem não se cadastra lead; sem motivo não se perde lead)", () => {
    const r = validarConfiguracoes({ ...camposDasConfiguracoes(SALVAS), origensLead: [], motivosPerda: [] });
    assert.match(r.erros.origensLead ?? "", /ao menos uma origem/i);
    assert.match(r.erros.motivosPerda ?? "", /ao menos um motivo/i);
  });
  it("limpa a lista ao montar o corpo: apara, tira vazios e repetidos (sem olhar a caixa), mantém a ordem", () => {
    const r = validarConfiguracoes({ ...camposDasConfiguracoes(SALVAS), origensLead: [" site ", "", "Site", "anúncio"], motivosPerda: ["Preço", "preço", "Outro"] });
    assert.deepEqual(r.dados?.origensLead, ["site", "anúncio"]);
    assert.deepEqual(r.dados?.motivosPerda, ["Preço", "Outro"]);
  });
  it("item acima de 80 caracteres ou lista acima de 50 é recusado", () => {
    assert.match(validarConfiguracoes({ ...camposDasConfiguracoes(SALVAS), origensLead: ["x".repeat(81)] }).erros.origensLead ?? "", /80/);
    const muitas = Array.from({ length: 51 }, (_, i) => `o${i}`);
    assert.match(validarConfiguracoes({ ...camposDasConfiguracoes(SALVAS), motivosPerda: muitas }).erros.motivosPerda ?? "", /50/);
  });
  it("estado fora da lista de siglas é recusado", () => {
    const r = validarConfiguracoes({ ...camposDasConfiguracoes(SALVAS), estadosAtendidos: ["PE", "XX"] });
    assert.match(r.erros.estadosAtendidos ?? "", /sigla/i);
  });
});

describe("mudouAsConfiguracoes", () => {
  it("só conta o que de fato difere (mesma lista em outra ordem de estados não é mudança; origem em outra ordem é)", () => {
    assert.equal(mudouAsConfiguracoes(camposDasConfiguracoes(SALVAS), SALVAS), false);
    assert.equal(mudouAsConfiguracoes({ ...camposDasConfiguracoes(SALVAS), estadosAtendidos: ["PE", "BA"] }, SALVAS), false);
    assert.equal(mudouAsConfiguracoes({ ...camposDasConfiguracoes(SALVAS), diasLeadParado: "4" }, SALVAS), true);
    assert.equal(mudouAsConfiguracoes({ ...camposDasConfiguracoes(SALVAS), origensLead: ["site", "anúncio"] }, SALVAS), true);
    assert.equal(mudouAsConfiguracoes({ ...camposDasConfiguracoes(SALVAS), motivosPerda: ["Preço"] }, SALVAS), true);
  });
});

describe("lerConfiguracoesCompletas", () => {
  it("aceita o objeto inteiro e recusa o que veio pela metade (vendedor) ou estranho", async () => {
    const { lerConfiguracoesCompletas } = await import("./configuracoes.ts");
    assert.deepEqual(lerConfiguracoesCompletas(SALVAS), SALVAS);
    assert.equal(lerConfiguracoesCompletas({ origensLead: ["a"], diasLeadParado: 3 }), null);
    assert.equal(lerConfiguracoesCompletas(undefined), null);
    assert.equal(lerConfiguracoesCompletas(null), null);
    assert.equal(lerConfiguracoesCompletas({ ...SALVAS, diasLeadParado: "3" }), null);
    assert.equal(lerConfiguracoesCompletas({ ...SALVAS, origensLead: "site" }), null);
  });
});
