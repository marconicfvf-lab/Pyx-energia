import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  acaoDeStatus,
  confirmacaoDaAcao,
  contagemPorSituacao,
  mensagemDaImportacao,
  mensagemDoDisparo,
  modeloPadrao,
  modelosProntos,
  motivoDeNaoDisparar,
  progressoDaCampanha,
  resumoDosLimites,
  situacaoDaCampanha,
  validarCampanha,
} from "./campanhas.ts";

const contatos = (...status: string[]) => status.map((s) => ({ status: s as never }));

describe("modelos", () => {
  it("o nome da empresa vem da marca, não do código", () => {
    for (const m of modelosProntos("Solar Demonstração")) {
      assert.ok(m.mensagem.includes("Solar Demonstração"), m.nome);
      assert.ok(!m.mensagem.includes("PYX"), m.nome);
    }
    assert.ok(!modeloPadrao("Solar Demonstração").includes("PYX"));
    assert.ok(modeloPadrao("PYX Energia").includes("PYX Energia"));
  });
  it("mantém os três segmentos e as variáveis do painel antigo", () => {
    const m = modelosProntos("X");
    assert.deepEqual(m.map((x) => x.nome), ["Farmácias", "Clínicas", "Mercadinhos"]);
    for (const x of m) for (const v of ["{{nome}}", "{{cidade}}", "{{negocio}}"]) assert.ok(x.mensagem.includes(v));
    assert.ok(modeloPadrao("X").includes("{{nome}}"));
  });
});

describe("modelos sem texto fixo de negócio", () => {
  it("nenhum modelo sugerido traz percentual nem o nome de uma persona (são configuração, não código)", () => {
    const textos = [modeloPadrao("Empresa X"), ...modelosProntos("Empresa X").map((m) => m.mensagem)];
    for (const t of textos) {
      assert.ok(!/\d\s*%/.test(t), `percentual fixo em: ${t}`);
      assert.ok(!/sofia/i.test(t), `persona fixa em: ${t}`);
    }
  });
});

describe("contagemPorSituacao", () => {
  it("só as situações que existem, na ordem do fluxo, com rótulo em português", () => {
    const c = contagemPorSituacao(contatos("enviado", "novo", "novo", "falhou", "optout", "respondeu", "enviado"));
    assert.deepEqual(
      c.map((x) => [x.situacao, x.rotulo, x.total]),
      [
        ["novo", "Na fila", 2],
        ["enviado", "Enviados", 2],
        ["respondeu", "Responderam", 1],
        ["falhou", "Falharam", 1],
        ["optout", "Saíram da lista (opt-out)", 1],
      ],
    );
  });
  it("sem contatos, vazio", () => {
    assert.deepEqual(contagemPorSituacao([]), []);
  });
});

describe("progressoDaCampanha", () => {
  it("fila, trabalhados e percentual", () => {
    assert.deepEqual(progressoDaCampanha(contatos("novo", "novo", "enviado", "respondeu")), {
      total: 4,
      trabalhados: 2,
      naFila: 2,
      percentual: 50,
    });
  });
  it("sem contatos, tudo zero (sem dividir por zero)", () => {
    assert.deepEqual(progressoDaCampanha([]), { total: 0, trabalhados: 0, naFila: 0, percentual: 0 });
  });
  it("arredonda para baixo: 2 de 3 é 66%, nunca 100% antes da hora", () => {
    assert.equal(progressoDaCampanha(contatos("novo", "enviado", "enviado")).percentual, 66);
    assert.equal(progressoDaCampanha(contatos("novo", ...Array(199).fill("enviado"))).percentual, 99);
  });
});

describe("situação e ação da campanha", () => {
  it("rótulos e tons", () => {
    assert.deepEqual(situacaoDaCampanha("ativa"), { rotulo: "Ativa", tom: "verde" });
    assert.deepEqual(situacaoDaCampanha("pausada"), { rotulo: "Pausada", tom: "ambar" });
    assert.deepEqual(situacaoDaCampanha("rascunho"), { rotulo: "Rascunho", tom: "neutro" });
    assert.deepEqual(situacaoDaCampanha("concluida"), { rotulo: "Concluída", tom: "neutro" });
  });
  it("ativa pausa; pausada retoma; rascunho ativa; concluída reativa", () => {
    assert.deepEqual(acaoDeStatus("ativa"), { tipo: "pausar", rotulo: "Pausar", novoStatus: "pausada" });
    assert.deepEqual(acaoDeStatus("pausada"), { tipo: "retomar", rotulo: "Retomar", novoStatus: "ativa" });
    assert.deepEqual(acaoDeStatus("rascunho"), { tipo: "ativar", rotulo: "Ativar", novoStatus: "ativa" });
    assert.deepEqual(acaoDeStatus("concluida"), { tipo: "reativar", rotulo: "Reativar", novoStatus: "ativa" });
  });
  it("limites em uma linha", () => {
    assert.equal(
      resumoDosLimites({ dailyLimit: 100, minIntervalSeconds: 60, windowStartHour: 8, windowEndHour: 18 }),
      "até 100 envios por dia · 1 a cada 60 s · das 8h às 18h",
    );
  });
});

describe("motivoDeNaoDisparar", () => {
  it("só dispara campanha ativa com contato na fila", () => {
    assert.equal(motivoDeNaoDisparar("ativa", 3), null);
    assert.match(motivoDeNaoDisparar("pausada", 3) ?? "", /Retome/);
    assert.match(motivoDeNaoDisparar("rascunho", 3) ?? "", /Ative/);
    assert.match(motivoDeNaoDisparar("concluida", 0) ?? "", /concluída/);
    assert.match(motivoDeNaoDisparar("ativa", 0) ?? "", /Importe/);
  });
});

describe("confirmacaoDaAcao", () => {
  it("disparar diz que sai uma mensagem, para o próximo da fila, e quantos esperam", () => {
    const c = confirmacaoDaAcao("disparar", "Farmácias", 12);
    assert.equal(c.rotuloConfirmar, "Disparar agora");
    assert.match(c.texto, /1 mensagem/);
    // O servidor pode não enviar (horário, limite diário, intervalo): a frase não promete.
    assert.match(c.texto, /tenta enviar 1 mensagem agora/i);
    assert.doesNotMatch(c.texto, /Sai 1 mensagem/);
    assert.match(c.texto, /12 contatos/);
    assert.match(c.texto, /horário/);
    // No disparo o resultado volta na hora, com o motivo: ali a frase cabe.
    assert.match(c.texto, /nada sai e o motivo aparece aqui/);
  });
  it("retomar e ativar dizem para quantos o envio automático vai", () => {
    for (const tipo of ["retomar", "ativar", "reativar"] as const) {
      const c = confirmacaoDaAcao(tipo, "Farmácias", 12);
      assert.match(c.texto, /12 contatos/);
      assert.match(c.texto, /automátic/);
    }
    assert.equal(confirmacaoDaAcao("retomar", "X", 1).rotuloConfirmar, "Retomar campanha");
    assert.match(confirmacaoDaAcao("ativar", "X", 1).texto, /1 contato /);
  });
  it("ativar, retomar e reativar não prometem 'o motivo aparece aqui': os envios são do agendador e o motivo não aparece nessa folha", () => {
    for (const tipo of ["retomar", "ativar", "reativar"] as const) {
      const c = confirmacaoDaAcao(tipo, "Farmácias", 12);
      assert.doesNotMatch(c.texto, /nada sai/i, tipo);
      assert.doesNotMatch(c.texto, /motivo/i, tipo);
      assert.doesNotMatch(c.texto, /horário comercial/i, tipo);
    }
  });
  it("pausar diz que a fila fica esperando", () => {
    const c = confirmacaoDaAcao("pausar", "Farmácias", 5);
    assert.equal(c.rotuloConfirmar, "Pausar campanha");
    assert.match(c.texto, /5 contatos/);
    assert.match(c.texto, /Nenhuma mensagem/);
  });
  it("o título traz o nome da campanha", () => {
    assert.match(confirmacaoDaAcao("disparar", "Clínicas", 2).titulo, /Clínicas/);
  });
});

describe("mensagens do resultado", () => {
  it("disparo: enviada, com o que resta", () => {
    assert.equal(
      mensagemDoDisparo({ sent: 1, skipped: 0, remaining: 4, reason: null }),
      "Mensagem enviada. Restam 4 contatos na fila.",
    );
    assert.equal(
      mensagemDoDisparo({ sent: 1, skipped: 0, remaining: 1, reason: null }),
      "Mensagem enviada. Resta 1 contato na fila.",
    );
    assert.equal(
      mensagemDoDisparo({ sent: 1, skipped: 0, remaining: 0, reason: null }),
      "Mensagem enviada. Não há mais contatos na fila.",
    );
  });
  it("disparo: nada enviado mostra o motivo do servidor, ou o padrão", () => {
    assert.equal(
      mensagemDoDisparo({ sent: 0, skipped: 0, remaining: 4, reason: "Limite diário atingido" }),
      "Nada foi enviado: Limite diário atingido.",
    );
    assert.equal(mensagemDoDisparo({ sent: 0, skipped: 1, remaining: 3, reason: null }), "Nada a enviar agora.");
  });
  it("importação: os quatro números", () => {
    assert.equal(
      mensagemDaImportacao({ imported: 3, duplicates: 1, invalid: 2, optedOut: 1 }),
      "3 importados · 1 duplicado · 2 inválidos · 1 em opt-out.",
    );
    assert.equal(
      mensagemDaImportacao({ imported: 0, duplicates: 0, invalid: 0, optedOut: 0 }),
      "0 importados · 0 duplicados · 0 inválidos · 0 em opt-out.",
    );
  });
});

describe("validarCampanha", () => {
  it("nome de 2+ letras e mensagem de 10+ (como o servidor)", () => {
    assert.deepEqual(validarCampanha({ nome: "Farmácias", modelo: "Oi {{nome}}, tudo bem?" }), {});
    assert.match(validarCampanha({ nome: " a ", modelo: "Oi {{nome}}, tudo bem?" }).nome ?? "", /nome/i);
    assert.match(validarCampanha({ nome: "Ok", modelo: "curta" }).modelo ?? "", /10/);
    assert.deepEqual(Object.keys(validarCampanha({ nome: "", modelo: "" })).sort(), ["modelo", "nome"]);
  });
});
