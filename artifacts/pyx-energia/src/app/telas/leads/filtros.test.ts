import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  consultaComEtapa,
  contarPorEtapa,
  escreverFiltros,
  etapaComResultado,
  FILTROS_PADRAO,
  filtrando,
  lerFiltros,
  leadsDaAba,
  termoDeBusca,
  type Filtros,
} from "./filtros.ts";

describe("lerFiltros", () => {
  it("sem nada na URL: etapa Novo lead e os demais filtros abertos", () => {
    assert.deepEqual(lerFiltros(""), { etapa: "novo_lead", busca: "", responsavel: "todos", origem: "" });
    assert.deepEqual(lerFiltros("?"), FILTROS_PADRAO);
  });

  it("lê cada filtro, com ou sem o ponto de interrogação", () => {
    assert.equal(lerFiltros("?etapa=perdido").etapa, "perdido");
    assert.equal(lerFiltros("etapa=assinatura").etapa, "assinatura");
    assert.equal(lerFiltros("?busca=Maria%20Silva").busca, "Maria Silva");
    assert.equal(lerFiltros("?responsavel=sem").responsavel, "sem");
    assert.equal(lerFiltros("?responsavel=12").responsavel, 12);
    assert.equal(lerFiltros("?origem=Indica%C3%A7%C3%A3o").origem, "Indicação");
  });

  it("valor inválido na URL cai no padrão, sem derrubar os outros filtros", () => {
    assert.equal(lerFiltros("?etapa=inexistente").etapa, "novo_lead");
    assert.equal(lerFiltros("?etapa=").etapa, "novo_lead");
    assert.equal(lerFiltros("?responsavel=abc").responsavel, "todos");
    assert.equal(lerFiltros("?responsavel=0").responsavel, "todos");
    assert.equal(lerFiltros("?responsavel=-3").responsavel, "todos");
    assert.equal(lerFiltros("?responsavel=1.5").responsavel, "todos");
    assert.equal(lerFiltros("?responsavel=99999999999").responsavel, "todos");
    const f = lerFiltros("?etapa=xx&busca=ana&responsavel=%25&origem=Site");
    assert.deepEqual(f, { etapa: "novo_lead", busca: "ana", responsavel: "todos", origem: "Site" });
  });

  it("busca e origem muito longas são cortadas ao limite da API", () => {
    assert.equal(lerFiltros(`?origem=${"a".repeat(200)}`).origem.length, 80);
    assert.equal(lerFiltros(`?busca=${"b".repeat(500)}`).busca.length, 100);
  });
});

describe("escreverFiltros", () => {
  it("tudo no padrão: URL limpa", () => {
    assert.equal(escreverFiltros(FILTROS_PADRAO), "");
  });

  it("escreve só o que difere do padrão", () => {
    assert.equal(escreverFiltros({ ...FILTROS_PADRAO, etapa: "perdido" }), "?etapa=perdido");
    assert.equal(escreverFiltros({ ...FILTROS_PADRAO, responsavel: "sem" }), "?responsavel=sem");
  });

  it("ida e volta de cada filtro e de todos juntos", () => {
    const casos: Filtros[] = [
      { ...FILTROS_PADRAO, etapa: "fatura_recebida" },
      { ...FILTROS_PADRAO, etapa: "cliente_ativo" },
      { ...FILTROS_PADRAO, busca: "João & Cia (ação) 50%" },
      { ...FILTROS_PADRAO, responsavel: "sem" },
      { ...FILTROS_PADRAO, responsavel: 7 },
      { ...FILTROS_PADRAO, origem: "Indicação" },
      { etapa: "proposta_enviada", busca: "ana", responsavel: 3, origem: "Site" },
    ];
    for (const caso of casos) assert.deepEqual(lerFiltros(escreverFiltros(caso)), caso);
  });
});

describe("termoDeBusca", () => {
  it("nome vai como foi digitado, sem espaços nas pontas", () => {
    assert.equal(termoDeBusca("  Maria Silva "), "Maria Silva");
    assert.equal(termoDeBusca(""), undefined);
    assert.equal(termoDeBusca("   "), undefined);
  });

  it("telefone digitado com máscara vira só dígitos (o telefone fica guardado sem máscara)", () => {
    assert.equal(termoDeBusca("(81) 99999-0001"), "81999990001");
    assert.equal(termoDeBusca("81 9999"), "819999");
  });

  it("poucos dígitos soltos continuam como texto", () => {
    assert.equal(termoDeBusca("12"), "12");
  });
});

describe("filtrando", () => {
  it("só a etapa não é filtro; busca, responsável e origem são", () => {
    assert.equal(filtrando(FILTROS_PADRAO), false);
    assert.equal(filtrando({ ...FILTROS_PADRAO, etapa: "perdido" }), false);
    assert.equal(filtrando({ ...FILTROS_PADRAO, busca: "ana" }), true);
    assert.equal(filtrando({ ...FILTROS_PADRAO, busca: "   " }), false);
    assert.equal(filtrando({ ...FILTROS_PADRAO, responsavel: "sem" }), true);
    assert.equal(filtrando({ ...FILTROS_PADRAO, responsavel: 7 }), true);
    assert.equal(filtrando({ ...FILTROS_PADRAO, origem: "site" }), true);
  });
});

describe("consultaComEtapa (celular, quadro e filtros)", () => {
  it("celular sem filtro: busca só a etapa da aba (como antes)", () => {
    assert.equal(consultaComEtapa(FILTROS_PADRAO, false), true);
  });

  it("celular com qualquer filtro: busca todas as etapas, como o quadro", () => {
    assert.equal(consultaComEtapa({ ...FILTROS_PADRAO, responsavel: "sem" }, false), false);
    assert.equal(consultaComEtapa({ ...FILTROS_PADRAO, busca: "ana" }, false), false);
  });

  it("computador: sempre todas as etapas", () => {
    assert.equal(consultaComEtapa(FILTROS_PADRAO, true), false);
  });
});

describe("contarPorEtapa e etapaComResultado", () => {
  const leads = [{ etapa: "fatura_recebida" }, { etapa: "assinatura" }, { etapa: "fatura_recebida" }] as const;

  it("conta a lista filtrada por etapa, com zero nas etapas sem lead", () => {
    assert.deepEqual(contarPorEtapa(leads), {
      novo_lead: 0,
      fatura_recebida: 2,
      proposta_enviada: 0,
      assinatura: 1,
      cliente_ativo: 0,
      perdido: 0,
    });
  });

  it("a aba atual tem resultado: fica nela", () => {
    assert.equal(etapaComResultado("assinatura", contarPorEtapa(leads)), "assinatura");
  });

  it("a aba atual está vazia: vai para a primeira etapa (na ordem do funil) que tem resultado", () => {
    assert.equal(etapaComResultado("novo_lead", contarPorEtapa(leads)), "fatura_recebida");
  });

  it("nenhuma etapa tem resultado: fica onde está", () => {
    assert.equal(etapaComResultado("perdido", contarPorEtapa([])), "perdido");
  });
});

describe("leadsDaAba", () => {
  const leads = [
    { id: 1, etapa: "novo_lead" },
    { id: 2, etapa: "assinatura" },
    { id: 3, etapa: "novo_lead" },
  ] as const;

  it("só os leads da etapa da aba, na ordem recebida", () => {
    assert.deepEqual(leadsDaAba(leads, "novo_lead").map((l) => l.id), [1, 3]);
    assert.deepEqual(leadsDaAba(leads, "assinatura").map((l) => l.id), [2]);
  });

  it("sem filtro também: a lista da etapa anterior, que fica na tela até a nova chegar, não aparece sob o nome da etapa nova", () => {
    // Acabou de trocar de aba, sem filtro: a lista ainda é a de "novo_lead".
    assert.equal(consultaComEtapa(FILTROS_PADRAO, false), true);
    assert.deepEqual(leadsDaAba(leads.filter((l) => l.etapa === "novo_lead"), "assinatura"), []);
  });
});
