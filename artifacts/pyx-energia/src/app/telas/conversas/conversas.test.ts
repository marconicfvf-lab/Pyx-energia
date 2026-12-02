import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Conversation } from "@workspace/api-client-react";
import {
  agruparPorDia,
  textoDaListaVazia,
  aguardandoResposta,
  alternancia,
  autorDaMensagem,
  canalDaConversa,
  controlesDaConversa,
  linhaDaConversa,
  mensagemDoEnvio,
  situacaoDaConversa,
  textoParaEnviar,
  tituloDaConversa,
} from "./conversas.ts";


// 02/12/2026 12:00 em Recife (UTC-3)
const AGORA = new Date("2026-12-02T15:00:00Z");

function conversa(extra: Partial<Conversation> = {}): Conversation {
  return {
    id: 1,
    leadId: 7,
    channel: "whatsapp",
    contactKey: "5581999990001",
    displayName: "Farmácia Boa Vista",
    status: "bot",
    botEnabled: true,
    lastInboundAt: "2026-12-02T14:00:00Z",
    lastOutboundAt: "2026-12-02T14:01:00Z",
    createdAt: "2026-12-01T10:00:00Z",
    updatedAt: "2026-12-02T14:01:00Z",
    ...extra,
  };
}

describe("título e canal", () => {
  it("usa o nome quando existe", () => {
    assert.equal(tituloDaConversa(conversa()), "Farmácia Boa Vista");
  });
  it("sem nome, o telefone formatado (WhatsApp)", () => {
    assert.equal(tituloDaConversa(conversa({ displayName: null })), "(81) 99999-0001");
    assert.equal(tituloDaConversa(conversa({ displayName: "  " })), "(81) 99999-0001");
  });
  it("sem nome no site, 'Visitante do site' (a chave do contato não é telefone)", () => {
    assert.equal(
      tituloDaConversa(conversa({ displayName: null, channel: "site", contactKey: "sess-abc123" })),
      "Visitante do site",
    );
  });
  it("canal por extenso", () => {
    assert.equal(canalDaConversa({ channel: "whatsapp" }), "WhatsApp");
    assert.equal(canalDaConversa({ channel: "site" }), "Chat do site");
  });
});

describe("situação e atenção", () => {
  it("robô verde, atendente âmbar, encerrada neutra", () => {
    assert.deepEqual(situacaoDaConversa("bot"), { rotulo: "Robô", tom: "verde" });
    assert.deepEqual(situacaoDaConversa("humano"), { rotulo: "Atendente", tom: "ambar" });
    assert.deepEqual(situacaoDaConversa("encerrada"), { rotulo: "Encerrada", tom: "neutro" });
  });
  it("aguarda resposta quando a última mensagem é do cliente", () => {
    assert.equal(
      aguardandoResposta(conversa({ lastInboundAt: "2026-12-02T14:05:00Z", lastOutboundAt: "2026-12-02T14:01:00Z" })),
      true,
    );
    assert.equal(aguardandoResposta(conversa({ lastInboundAt: "2026-12-02T14:05:00Z", lastOutboundAt: null })), true);
  });
  it("não aguarda quando respondemos depois, sem mensagem do cliente ou encerrada", () => {
    assert.equal(aguardandoResposta(conversa()), false);
    assert.equal(aguardandoResposta(conversa({ lastInboundAt: null })), false);
    assert.equal(
      aguardandoResposta(conversa({ status: "encerrada", lastInboundAt: "2026-12-02T14:05:00Z", lastOutboundAt: null })),
      false,
    );
  });
});

describe("linhaDaConversa", () => {
  it("título, canal com a última mensagem do cliente e situação", () => {
    const l = linhaDaConversa(conversa(), AGORA);
    assert.equal(l.titulo, "Farmácia Boa Vista");
    assert.equal(l.detalhe, "WhatsApp · há 1 hora");
    assert.deepEqual(l.situacao, { rotulo: "Robô", tom: "verde" });
    assert.equal(l.aguardando, false);
  });
  it("sem mensagem do cliente, só o canal", () => {
    assert.equal(linhaDaConversa(conversa({ lastInboundAt: null }), AGORA).detalhe, "WhatsApp");
    assert.equal(linhaDaConversa(conversa({ channel: "site", lastInboundAt: null }), AGORA).detalhe, "Chat do site");
  });
});

describe("autorDaMensagem", () => {
  it("entrada é do cliente, à esquerda", () => {
    assert.deepEqual(autorDaMensagem({ direction: "entrada", fromAgent: false }), {
      autor: "cliente",
      lado: "esquerda",
      rotulo: "Cliente",
    });
  });
  it("saída do robô e da equipe, à direita", () => {
    assert.deepEqual(autorDaMensagem({ direction: "saida", fromAgent: true }), {
      autor: "robo",
      lado: "direita",
      rotulo: "Robô",
    });
    assert.deepEqual(autorDaMensagem({ direction: "saida", fromAgent: false }), {
      autor: "equipe",
      lado: "direita",
      rotulo: "Equipe",
    });
  });
});

describe("agruparPorDia", () => {
  const m = (id: number, createdAt: string) => ({ id, createdAt });
  it("Hoje, Ontem e a data, na ordem em que vieram", () => {
    const grupos = agruparPorDia(
      [
        m(1, "2026-11-30T13:00:00Z"),
        m(2, "2026-12-01T13:00:00Z"),
        m(3, "2026-12-01T20:00:00Z"),
        m(4, "2026-12-02T13:00:00Z"),
      ],
      AGORA,
    );
    assert.deepEqual(
      grupos.map((g) => [g.rotulo, g.mensagens.map((x) => x.id)]),
      [
        ["30/11/2026", [1]],
        ["Ontem", [2, 3]],
        ["Hoje", [4]],
      ],
    );
  });
  it("o dia é o de Recife: 01h UTC ainda é o dia anterior", () => {
    const grupos = agruparPorDia([m(1, "2026-12-02T01:00:00Z"), m(2, "2026-12-02T03:30:00Z")], AGORA);
    assert.deepEqual(
      grupos.map((g) => g.rotulo),
      ["Ontem", "Hoje"],
    );
  });
  it("sem mensagens, sem grupos; data inválida não quebra", () => {
    assert.deepEqual(agruparPorDia([], AGORA), []);
    assert.equal(agruparPorDia([m(1, "lixo")], AGORA)[0]?.rotulo, "—");
  });
});

describe("controlesDaConversa", () => {
  it("administrador vê o campo e a alternância", () => {
    assert.deepEqual(controlesDaConversa("administrador", false), {
      mostrarCampo: true,
      mostrarAlternar: true,
      desabilitar: false,
    });
  });
  it("administrador em somente leitura vê os dois, desabilitados", () => {
    assert.deepEqual(controlesDaConversa("administrador", true), {
      mostrarCampo: true,
      mostrarAlternar: true,
      desabilitar: true,
    });
  });
  it("vendedor não vê nenhum dos dois (ausentes, não desabilitados)", () => {
    for (const leitura of [false, true]) {
      const c = controlesDaConversa("vendedor", leitura);
      assert.equal(c.mostrarCampo, false);
      assert.equal(c.mostrarAlternar, false);
    }
  });
  it("gerador e cliente também não", () => {
    assert.equal(controlesDaConversa("gerador", false).mostrarCampo, false);
    assert.equal(controlesDaConversa("cliente", false).mostrarAlternar, false);
  });
});

describe("alternancia", () => {
  it("com o robô ligado, assumir: robô desligado e situação humano", () => {
    assert.deepEqual(alternancia({ botEnabled: true }), {
      rotulo: "Assumir conversa",
      corpo: { botEnabled: false, status: "humano" },
    });
  });
  it("com o atendente, devolver ao robô", () => {
    assert.deepEqual(alternancia({ botEnabled: false }), {
      rotulo: "Devolver ao robô",
      corpo: { botEnabled: true, status: "bot" },
    });
  });
});

describe("textoParaEnviar", () => {
  it("apara as pontas e recusa vazio", () => {
    assert.equal(textoParaEnviar("  oi  "), "oi");
    assert.equal(textoParaEnviar("   \n "), null);
    assert.equal(textoParaEnviar(""), null);
  });
  it("mantém as quebras de linha do meio", () => {
    assert.equal(textoParaEnviar("a\nb"), "a\nb");
  });
});

describe("mensagemDoEnvio", () => {
  it("sem canal: o texto do aviso", () => {
    assert.match(
      mensagemDoEnvio({ status: 409, data: { erro: "canal_nao_configurado", error: "x" } }),
      /número de WhatsApp/,
    );
  });
  it("502 do provedor: texto próprio, sem jargão, dizendo que o texto continua no campo", () => {
    const m = mensagemDoEnvio({ status: 502, data: { error: "Cloud API 400: {...}" } });
    assert.match(m, /WhatsApp não aceitou/);
    assert.match(m, /continua no campo/);
    assert.ok(!m.includes("Cloud API"));
  });
  it("as demais recusas: a mensagem da API, ou a padrão", () => {
    assert.equal(mensagemDoEnvio({ status: 403, data: { erro: "assinatura_vencida", error: "A assinatura venceu" } }), "A assinatura venceu");
    assert.equal(mensagemDoEnvio(new Error("rede")), "Não foi possível concluir. Tente de novo.");
  });
});

describe("textoDaListaVazia", () => {
  it("administrador: as conversas chegam pelo site e pelo WhatsApp", () => {
    assert.match(textoDaListaVazia("administrador"), /site ou no WhatsApp/);
  });

  it("vendedor: só as dos leads da carteira dele (lead novo nasce sem responsável)", () => {
    const t = textoDaListaVazia("vendedor");
    assert.match(t, /carteira/);
    assert.doesNotMatch(t, /assim que alguém falar/);
  });
});
