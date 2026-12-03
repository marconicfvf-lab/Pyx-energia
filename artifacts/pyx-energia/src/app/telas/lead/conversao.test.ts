import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  alvoDaRecusaDaConversao,
  camposIniciaisDaConversao,
  motivoDeNaoConverter,
  podeConverter,
  validarConversao,
} from "./conversao.ts";

const LEAD = { etapa: "proposta_enviada", clienteId: null, name: "Clínica Vida", cpfCnpj: "12.345.678/0001-95" } as const;

describe("podeConverter", () => {
  it("Proposta enviada e Assinatura, sem cliente ainda", () => {
    assert.equal(podeConverter({ etapa: "proposta_enviada", clienteId: null }), true);
    assert.equal(podeConverter({ etapa: "assinatura", clienteId: null }), true);
  });
  it("etapas anteriores, Cliente ativo e Perdido não", () => {
    for (const etapa of ["novo_lead", "fatura_recebida", "cliente_ativo", "perdido"] as const) {
      assert.equal(podeConverter({ etapa, clienteId: null }), false, etapa);
    }
  });
  it("lead que já virou cliente não converte de novo", () => {
    assert.equal(podeConverter({ etapa: "assinatura", clienteId: 3 }), false);
  });
});

describe("motivoDeNaoConverter", () => {
  it("sem motivo quando pode converter", () => {
    assert.equal(motivoDeNaoConverter({ etapa: "assinatura", clienteId: null }), null);
  });
  it("já é cliente", () => {
    assert.equal(motivoDeNaoConverter({ etapa: "cliente_ativo", clienteId: 3 }), "Este lead já virou cliente.");
  });
  it("etapa antes de Proposta enviada", () => {
    assert.equal(
      motivoDeNaoConverter({ etapa: "novo_lead", clienteId: null }),
      "A conversão fica disponível a partir de Proposta enviada.",
    );
  });
  it("lead perdido", () => {
    assert.equal(
      motivoDeNaoConverter({ etapa: "perdido", clienteId: null }),
      "Um lead perdido não vira cliente. Mova-o para Proposta enviada ou Assinatura antes.",
    );
  });
});

describe("camposIniciaisDaConversao", () => {
  it("vêm do lead", () => {
    assert.deepEqual(camposIniciaisDaConversao(LEAD), {
      nome: "Clínica Vida",
      cpfCnpj: "12.345.678/0001-95",
      email: "",
      entidadeId: "",
    });
  });
  it("lead sem documento começa com o campo vazio", () => {
    assert.equal(camposIniciaisDaConversao({ ...LEAD, cpfCnpj: null }).cpfCnpj, "");
  });
});

describe("validarConversao", () => {
  const campos = { nome: "Clínica Vida", cpfCnpj: "12.345.678/0001-95", email: "", entidadeId: "" };

  it("campos do lead sem mudança: manda nome e documento, sem e-mail nem entidade", () => {
    const r = validarConversao(campos);
    assert.deepEqual(r.erros, {});
    assert.deepEqual(r.dados, { nome: "Clínica Vida", cpfCnpj: "12.345.678/0001-95" });
  });

  it("com e-mail e entidade escolhida", () => {
    const r = validarConversao({ ...campos, email: " dono@exemplo.test ", entidadeId: "4" });
    assert.deepEqual(r.dados, {
      nome: "Clínica Vida",
      cpfCnpj: "12.345.678/0001-95",
      email: "dono@exemplo.test",
      entidadeFaturadoraId: 4,
    });
  });

  it("nome curto demais ou grande demais", () => {
    assert.equal(validarConversao({ ...campos, nome: "A" }).erros.nome, "O nome precisa de pelo menos 2 letras.");
    assert.match(validarConversao({ ...campos, nome: "a".repeat(121) }).erros.nome ?? "", /120/);
  });

  it("documento vazio ou com quantidade de dígitos que não é de CPF nem de CNPJ", () => {
    assert.equal(validarConversao({ ...campos, cpfCnpj: "" }).erros.cpfCnpj, "Informe o CPF (11 dígitos) ou o CNPJ (14 dígitos).");
    assert.equal(validarConversao({ ...campos, cpfCnpj: "123.456" }).erros.cpfCnpj, "Informe o CPF (11 dígitos) ou o CNPJ (14 dígitos).");
    assert.deepEqual(validarConversao({ ...campos, cpfCnpj: "123.456.789-09" }).erros, {});
  });

  it("e-mail sem forma de e-mail", () => {
    assert.equal(validarConversao({ ...campos, email: "dono-sem-arroba" }).erros.email, "Confira o e-mail (nome@empresa.com.br).");
  });

  it("documento do lead mascarado (vendedor) e intocado: não é erro e não vai no pedido, o servidor usa o guardado no lead", () => {
    const mascarado = "***.456.789-**";
    const r = validarConversao({ ...campos, cpfCnpj: mascarado }, mascarado);
    assert.deepEqual(r.erros, {});
    assert.deepEqual(r.dados, { nome: "Clínica Vida" });
  });

  it("documento mascarado do lead mas digitado outro por cima: vai o digitado; máscara mexida continua erro", () => {
    const mascarado = "***.456.789-**";
    assert.deepEqual(validarConversao({ ...campos, cpfCnpj: "123.456.789-09" }, mascarado).dados, {
      nome: "Clínica Vida",
      cpfCnpj: "123.456.789-09",
    });
    assert.equal(
      validarConversao({ ...campos, cpfCnpj: "***.456.789-*" }, mascarado).erros.cpfCnpj,
      "Informe o CPF (11 dígitos) ou o CNPJ (14 dígitos).",
    );
  });

  it("com erro, não há dados para enviar", () => {
    assert.equal(validarConversao({ ...campos, nome: "" }).dados, undefined);
  });
});

describe("alvoDaRecusaDaConversao", () => {
  const COM = { seletorDeEntidade: true };
  const SEM = { seletorDeEntidade: false };

  it("cada recusa do servidor vai para o campo certo; o limite e o resto vão ao topo", () => {
    assert.equal(alvoDaRecusaDaConversao("documento_invalido", COM), "cpfCnpj");
    assert.equal(alvoDaRecusaDaConversao("documento_em_uso", COM), "cpfCnpj");
    assert.equal(alvoDaRecusaDaConversao("entidade_invalida", COM), "entidadeId");
    assert.equal(alvoDaRecusaDaConversao("limite_de_clientes", COM), "geral");
    assert.equal(alvoDaRecusaDaConversao("lead_ja_convertido", COM), "geral");
    assert.equal(alvoDaRecusaDaConversao("conversao_indisponivel", COM), "geral");
    assert.equal(alvoDaRecusaDaConversao("responsavel_invalido", COM), "geral");
    assert.equal(alvoDaRecusaDaConversao(null, COM), "geral");
  });

  it("sem o seletor de entidade na tela, entidade_invalida vai ao topo (o campo não existe)", () => {
    assert.equal(alvoDaRecusaDaConversao("entidade_invalida", SEM), "geral");
    assert.equal(alvoDaRecusaDaConversao("documento_em_uso", SEM), "cpfCnpj");
  });
});
