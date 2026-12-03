import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  LIMITE_DA_OBSERVACAO,
  TEXTO_CONVERTA_ANTES,
  alvoDaRecusaDaEtapa,
  opcoesDeEtapa,
  validarMudancaDeEtapa,
} from "./etapaDoLead.ts";

const MOTIVOS = ["Sem resposta", "Preço", "Outro"];

describe("opcoesDeEtapa", () => {
  it("lista as 6 etapas na ordem do funil e marca a atual", () => {
    const opcoes = opcoesDeEtapa({ etapa: "fatura_recebida", clienteId: null });
    assert.deepEqual(
      opcoes.map((o) => o.id),
      ["novo_lead", "fatura_recebida", "proposta_enviada", "assinatura", "cliente_ativo", "perdido"],
    );
    assert.deepEqual(
      opcoes.filter((o) => o.atual).map((o) => o.id),
      ["fatura_recebida"],
    );
  });

  it("antes da atual, depois da atual", () => {
    const opcoes = opcoesDeEtapa({ etapa: "proposta_enviada", clienteId: null });
    assert.deepEqual(
      opcoes.map((o) => o.situacao),
      ["feita", "feita", "atual", "proxima", "proxima", "proxima"],
    );
  });

  it("lead perdido: só Perdido é a atual, as outras não contam como feitas", () => {
    const opcoes = opcoesDeEtapa({ etapa: "perdido", clienteId: null });
    assert.deepEqual(
      opcoes.map((o) => o.situacao),
      ["proxima", "proxima", "proxima", "proxima", "proxima", "atual"],
    );
  });

  it("Cliente ativo sem cliente fica desabilitada, com a explicação", () => {
    const cliente = opcoesDeEtapa({ etapa: "assinatura", clienteId: null }).find((o) => o.id === "cliente_ativo");
    assert.equal(cliente?.desabilitada, true);
    assert.equal(cliente?.explicacao, "Converta em cliente antes");
    assert.equal(TEXTO_CONVERTA_ANTES, "Converta em cliente antes");
  });

  it("Cliente ativo com cliente vinculado fica liberada", () => {
    const cliente = opcoesDeEtapa({ etapa: "assinatura", clienteId: 7 }).find((o) => o.id === "cliente_ativo");
    assert.equal(cliente?.desabilitada, false);
    assert.equal(cliente?.explicacao, null);
  });

  it("a etapa atual não pode ser escolhida de novo; as outras sim", () => {
    const opcoes = opcoesDeEtapa({ etapa: "novo_lead", clienteId: null });
    assert.equal(opcoes.find((o) => o.id === "novo_lead")?.desabilitada, true);
    assert.equal(opcoes.find((o) => o.id === "perdido")?.desabilitada, false);
  });

  it("lead perdido pode voltar para as etapas abertas", () => {
    const opcoes = opcoesDeEtapa({ etapa: "perdido", clienteId: null });
    assert.equal(opcoes.find((o) => o.id === "novo_lead")?.desabilitada, false);
  });
});

describe("validarMudancaDeEtapa", () => {
  it("etapa comum não pede mais nada", () => {
    const r = validarMudancaDeEtapa({ alvo: "assinatura", motivo: "", observacao: "" }, { motivosPerda: MOTIVOS });
    assert.deepEqual(r.erros, {});
    assert.deepEqual(r.dados, { etapa: "assinatura" });
  });

  it("etapa comum ignora motivo e observação que sobraram", () => {
    const r = validarMudancaDeEtapa({ alvo: "assinatura", motivo: "Preço", observacao: "x" }, { motivosPerda: MOTIVOS });
    assert.deepEqual(r.dados, { etapa: "assinatura" });
  });

  it("Perdido sem motivo: erro no campo do motivo e nada a enviar", () => {
    const r = validarMudancaDeEtapa({ alvo: "perdido", motivo: "", observacao: "" }, { motivosPerda: MOTIVOS });
    assert.equal(r.erros.motivo, "Escolha o motivo da perda.");
    assert.equal(r.dados, undefined);
  });

  it("Perdido com motivo fora da lista da empresa", () => {
    const r = validarMudancaDeEtapa({ alvo: "perdido", motivo: "Inventado", observacao: "" }, { motivosPerda: MOTIVOS });
    assert.equal(r.erros.motivo, "Escolha um dos motivos da lista.");
  });

  it("Perdido com motivo: envia o motivo e a observação sem espaços nas pontas", () => {
    const r = validarMudancaDeEtapa({ alvo: "perdido", motivo: "Preço", observacao: "  achou caro  " }, { motivosPerda: MOTIVOS });
    assert.deepEqual(r.dados, { etapa: "perdido", motivoPerda: "Preço", observacaoPerda: "achou caro" });
  });

  it("Perdido com observação vazia não manda a observação", () => {
    const r = validarMudancaDeEtapa({ alvo: "perdido", motivo: "Preço", observacao: "   " }, { motivosPerda: MOTIVOS });
    assert.deepEqual(r.dados, { etapa: "perdido", motivoPerda: "Preço" });
  });

  it("observação acima de 500 caracteres é recusada; 500 passa", () => {
    assert.equal(LIMITE_DA_OBSERVACAO, 500);
    const grande = validarMudancaDeEtapa({ alvo: "perdido", motivo: "Preço", observacao: "a".repeat(501) }, { motivosPerda: MOTIVOS });
    assert.match(grande.erros.observacao ?? "", /500/);
    assert.equal(grande.dados, undefined);
    const ok = validarMudancaDeEtapa({ alvo: "perdido", motivo: "Preço", observacao: "a".repeat(500) }, { motivosPerda: MOTIVOS });
    assert.deepEqual(ok.erros, {});
  });
});

describe("alvoDaRecusaDaEtapa", () => {
  it("motivo vai para o campo do motivo; o resto fica no topo da folha", () => {
    assert.equal(alvoDaRecusaDaEtapa("motivo_obrigatorio"), "motivo");
    assert.equal(alvoDaRecusaDaEtapa("motivo_invalido"), "motivo");
    assert.equal(alvoDaRecusaDaEtapa("cliente_obrigatorio"), "geral");
    assert.equal(alvoDaRecusaDaEtapa("limite_de_clientes"), "geral");
    assert.equal(alvoDaRecusaDaEtapa(null), "geral");
    assert.equal(alvoDaRecusaDaEtapa("outra_coisa"), "geral");
  });
});
