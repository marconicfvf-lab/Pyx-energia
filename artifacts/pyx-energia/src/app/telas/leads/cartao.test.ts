import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { situacaoDoPrazo } from "../lead/tarefas.ts";
import { linhasDoCartao, type DadosDoCartao } from "./cartao.ts";

const AGORA = new Date("2026-12-02T15:00:00Z");

function lead(extra: Partial<DadosDoCartao> = {}): DadosDoCartao {
  return {
    name: "Farmácia Boa Vista",
    phone: "5581999990001",
    company: null,
    origem: "Instagram",
    averageBill: null,
    diasParado: null,
    responsavelMembroId: 4,
    proximaAcao: null,
    ...extra,
  };
}
const ADMIN = { diasLeadParado: 3, administrador: true };
const VENDEDOR = { diasLeadParado: 3, administrador: false };

const textos = (l: ReturnType<typeof linhasDoCartao>) => l.etiquetas.map((e) => e.texto);

describe("linhasDoCartao", () => {
  it("título é o nome e o subtítulo é o telefone formatado", () => {
    const l = linhasDoCartao(lead(), AGORA, ADMIN);
    assert.equal(l.titulo, "Farmácia Boa Vista");
    assert.equal(l.subtitulo, "(81) 99999-0001");
  });

  it("com empresa, o subtítulo traz o telefone e a empresa", () => {
    const l = linhasDoCartao(lead({ company: "Rede Boa Vista Ltda" }), AGORA, ADMIN);
    assert.equal(l.subtitulo, "(81) 99999-0001 · Rede Boa Vista Ltda");
  });

  it("parado há 3 dias com limite 3: etiqueta âmbar", () => {
    const l = linhasDoCartao(lead({ diasParado: 3 }), AGORA, ADMIN);
    assert.deepEqual(l.etiquetas[0], { texto: "Parado há 3 dias", tom: "ambar" });
  });

  it("parado há 6 dias com limite 3 (o dobro): etiqueta vermelha; há 5, ainda âmbar", () => {
    assert.deepEqual(linhasDoCartao(lead({ diasParado: 6 }), AGORA, ADMIN).etiquetas[0], {
      texto: "Parado há 6 dias",
      tom: "vermelho",
    });
    assert.equal(linhasDoCartao(lead({ diasParado: 5 }), AGORA, ADMIN).etiquetas[0]?.tom, "ambar");
  });

  it("parado há 1 dia usa o singular", () => {
    assert.equal(linhasDoCartao(lead({ diasParado: 1 }), AGORA, { ...ADMIN, diasLeadParado: 1 }).etiquetas[0]?.texto, "Parado há 1 dia");
  });

  it("lead que não está parado não ganha a etiqueta", () => {
    assert.deepEqual(textos(linhasDoCartao(lead({ diasParado: null }), AGORA, ADMIN)), ["Instagram"]);
  });

  it("origem aparece em tom neutro", () => {
    assert.deepEqual(linhasDoCartao(lead(), AGORA, ADMIN).etiquetas, [{ texto: "Instagram", tom: "neutro" }]);
  });

  it("sem responsável: âmbar para o administrador", () => {
    const l = linhasDoCartao(lead({ responsavelMembroId: null }), AGORA, ADMIN);
    assert.ok(l.etiquetas.some((e) => e.texto === "Sem responsável" && e.tom === "ambar"));
  });

  it("sem responsável visto por vendedor não gera a etiqueta", () => {
    const l = linhasDoCartao(lead({ responsavelMembroId: null }), AGORA, VENDEDOR);
    assert.ok(!textos(l).includes("Sem responsável"));
  });

  it("valor da conta, quando houver, com vírgula e em reais", () => {
    const l = linhasDoCartao(lead({ averageBill: 1234.5 }), AGORA, ADMIN);
    assert.ok(textos(l).some((t) => /^Conta R\$\s1\.234,50$/.test(t)));
    assert.ok(!textos(linhasDoCartao(lead({ averageBill: null }), AGORA, ADMIN)).some((t) => t.startsWith("Conta")));
  });

  it("origem vazia não vira etiqueta vazia", () => {
    assert.deepEqual(textos(linhasDoCartao(lead({ origem: "  " }), AGORA, ADMIN)), []);
  });

  it("sem próxima ação: null", () => {
    assert.equal(linhasDoCartao(lead({ proximaAcao: null }), AGORA, ADMIN).proximaAcao, null);
  });

  it("próxima ação para hoje, amanhã, mais adiante e atrasada", () => {
    const acao = (em: string) => linhasDoCartao(lead({ proximaAcao: { titulo: "Ligar", em } }), AGORA, ADMIN).proximaAcao;
    assert.equal(acao("2026-12-02T20:00:00Z"), "Ligar · hoje");
    assert.equal(acao("2026-12-03T14:00:00Z"), "Ligar · amanhã");
    assert.equal(acao("2026-12-10T14:00:00Z"), "Ligar · 10/12/2026");
    assert.equal(acao("2026-11-30T14:00:00Z"), "Ligar · atrasada (30/11/2026)");
  });

  it("hoje, mas já passou da hora: atrasada, a mesma regra da ficha do lead", () => {
    const acao = (em: string) => linhasDoCartao(lead({ proximaAcao: { titulo: "Ligar", em } }), AGORA, ADMIN).proximaAcao;
    // AGORA é 02/12 12:00 em Recife; 09:00 de hoje já passou.
    assert.equal(acao("2026-12-02T12:00:00Z"), "Ligar · atrasada (02/12/2026)");
    assert.equal(situacaoDoPrazo("2026-12-02T12:00:00Z", AGORA), "atrasada");
  });

  it("o tom de parado vem daqui (âmbar; vermelho a partir do dobro do prazo; sem parado, nenhum)", () => {
    assert.equal(linhasDoCartao(lead({ diasParado: 3 }), AGORA, ADMIN).parado, "ambar");
    assert.equal(linhasDoCartao(lead({ diasParado: 5 }), AGORA, ADMIN).parado, "ambar");
    assert.equal(linhasDoCartao(lead({ diasParado: 6 }), AGORA, ADMIN).parado, "vermelho");
    assert.equal(linhasDoCartao(lead({ diasParado: null }), AGORA, ADMIN).parado, undefined);
  });

  it("compacto (quadro do computador): só telefone, Parado e Sem responsável; sem origem nem conta", () => {
    const l = linhasDoCartao(
      lead({ company: "Boa Vista Ltda", diasParado: 4, responsavelMembroId: null, averageBill: 850 }),
      AGORA,
      { ...ADMIN, compacto: true },
    );
    assert.equal(l.subtitulo, "(81) 99999-0001");
    assert.deepEqual(textos(l), ["Parado há 4 dias", "Sem responsável"]);
    assert.equal(l.parado, "ambar");
  });

  it("data de próxima ação inválida não derruba o cartão", () => {
    const l = linhasDoCartao(lead({ proximaAcao: { titulo: "Ligar", em: "lixo" } }), AGORA, ADMIN);
    assert.equal(l.proximaAcao, "Ligar");
  });
});
