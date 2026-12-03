import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Gerador } from "@workspace/api-client-react";
import {
  alvoDaRecusaDoGerador,
  camposDoGerador,
  CAMPOS_VAZIOS_DO_GERADOR,
  validarGerador,
  type CamposDoGerador,
} from "./formularioDeGerador.ts";

const GERADOR: Gerador = {
  id: 1,
  nome: "Conecta",
  cnpj: "61152019000148",
  contatoNome: "Contato Conecta",
  contatoEmail: "contato.conecta@exemplo.test",
  contatoTelefone: "5581999999011",
  situacao: "ativo",
  margemPadrao: 30,
  pisoSpreadPadrao: 3,
  criadoEm: "2026-12-01T10:00:00.000Z",
  atualizadoEm: "2026-12-01T10:00:00.000Z",
};

function preenchidos(parcial: Partial<CamposDoGerador> = {}): CamposDoGerador {
  return { ...CAMPOS_VAZIOS_DO_GERADOR, nome: "Solar Norte", margemPadrao: "30", pisoSpreadPadrao: "3", ...parcial };
}

describe("camposDoGerador", () => {
  it("a edição começa com o que o gerador tem: CNPJ e telefone com máscara, percentuais com vírgula", () => {
    assert.deepEqual(camposDoGerador({ ...GERADOR, margemPadrao: 30.5 }), {
      nome: "Conecta",
      cnpj: "61.152.019/0001-48",
      contatoNome: "Contato Conecta",
      contatoEmail: "contato.conecta@exemplo.test",
      contatoTelefone: "(81) 99999-9011",
      situacao: "ativo",
      margemPadrao: "30,5",
      pisoSpreadPadrao: "3",
    });
  });

  it("contatos e CNPJ ausentes ficam vazios", () => {
    const c = camposDoGerador({ ...GERADOR, cnpj: null, contatoNome: null, contatoEmail: null, contatoTelefone: null });
    assert.equal(c.cnpj, "");
    assert.equal(c.contatoTelefone, "");
  });
});

describe("validarGerador: cadastro", () => {
  it("monta o corpo só com o que foi preenchido (CNPJ e telefone só com dígitos)", () => {
    const r = validarGerador(preenchidos(), { modo: "criar" });
    assert.deepEqual(r.erros, {});
    assert.deepEqual(r.dados, { nome: "Solar Norte", margemPadrao: 30, pisoSpreadPadrao: 3 });

    const completo = validarGerador(
      preenchidos({
        cnpj: "61.152.019/0001-48",
        contatoNome: " Ana ",
        contatoEmail: "ana@exemplo.test",
        contatoTelefone: "(81) 99999-0001",
        margemPadrao: "30,5",
        pisoSpreadPadrao: "3,25",
      }),
      { modo: "criar" },
    );
    assert.deepEqual(completo.dados, {
      nome: "Solar Norte",
      cnpj: "61152019000148",
      contatoNome: "Ana",
      contatoEmail: "ana@exemplo.test",
      contatoTelefone: "81999990001",
      margemPadrao: 30.5,
      pisoSpreadPadrao: 3.25,
    });
  });

  it("nome, margem e piso são obrigatórios", () => {
    const r = validarGerador(CAMPOS_VAZIOS_DO_GERADOR, { modo: "criar" });
    assert.equal(r.dados, undefined);
    assert.deepEqual(Object.keys(r.erros), ["nome", "margemPadrao", "pisoSpreadPadrao"]);
    assert.equal(r.erros.nome, "Informe o nome do gerador.");
    assert.equal(r.erros.margemPadrao, "Informe um valor.");
  });

  it("margem e piso: texto, negativo, mais de duas casas e acima de 100 são recusados", () => {
    assert.equal(validarGerador(preenchidos({ margemPadrao: "abc" }), { modo: "criar" }).erros.margemPadrao, "Use só números e vírgula nos decimais, por exemplo 30,5.");
    assert.equal(validarGerador(preenchidos({ pisoSpreadPadrao: "-1" }), { modo: "criar" }).erros.pisoSpreadPadrao, "O valor não pode ser negativo.");
    assert.equal(validarGerador(preenchidos({ margemPadrao: "30,555" }), { modo: "criar" }).erros.margemPadrao, "Use no máximo 2 casas decimais.");
    assert.equal(validarGerador(preenchidos({ margemPadrao: "100,01" }), { modo: "criar" }).erros.margemPadrao, "O valor não pode passar de 100%.");
  });

  it("o piso maior que a margem é recusado junto do piso; igual vale", () => {
    const r = validarGerador(preenchidos({ margemPadrao: "3", pisoSpreadPadrao: "5" }), { modo: "criar" });
    assert.deepEqual(Object.keys(r.erros), ["pisoSpreadPadrao"]);
    assert.equal(r.erros.pisoSpreadPadrao, "O piso de spread (5%) não pode ser maior que a margem (3%).");
    assert.deepEqual(validarGerador(preenchidos({ margemPadrao: "3", pisoSpreadPadrao: "3" }), { modo: "criar" }).erros, {});
  });

  it("CNPJ pela metade, e-mail sem arroba e textos compridos são recusados", () => {
    assert.equal(validarGerador(preenchidos({ cnpj: "61.152.019" }), { modo: "criar" }).erros.cnpj, "Informe o CNPJ com 14 dígitos ou deixe em branco.");
    assert.equal(validarGerador(preenchidos({ contatoEmail: "ana.exemplo.test" }), { modo: "criar" }).erros.contatoEmail, "Informe um e-mail válido.");
    assert.equal(validarGerador(preenchidos({ nome: "x".repeat(121) }), { modo: "criar" }).erros.nome, "O nome pode ter até 120 caracteres.");
    assert.equal(validarGerador(preenchidos({ nome: " a " }), { modo: "criar" }).erros.nome, "Informe o nome do gerador.");
  });
});

describe("validarGerador: edição", () => {
  it("sem mudança, o corpo é vazio (nada a enviar)", () => {
    const r = validarGerador(camposDoGerador(GERADOR), { modo: "editar", original: GERADOR });
    assert.deepEqual(r.erros, {});
    assert.deepEqual(r.dados, {});
  });

  it("manda só o que mudou; 30 e 30,00 são o mesmo valor", () => {
    const campos = { ...camposDoGerador(GERADOR), nome: "Conecta Energia", margemPadrao: "30,00", pisoSpreadPadrao: "4,5" };
    assert.deepEqual(validarGerador(campos, { modo: "editar", original: GERADOR }).dados, {
      nome: "Conecta Energia",
      pisoSpreadPadrao: 4.5,
    });
  });

  it("campo opcional esvaziado vai como null; situação mudada vai", () => {
    const campos = { ...camposDoGerador(GERADOR), cnpj: "", contatoNome: "  ", contatoTelefone: "", situacao: "inativo" as const };
    assert.deepEqual(validarGerador(campos, { modo: "editar", original: GERADOR }).dados, {
      cnpj: null,
      contatoNome: null,
      contatoTelefone: null,
      situacao: "inativo",
    });
  });

  it("CNPJ e telefone iguais ao que já estava (com ou sem máscara, com ou sem 55) não são reenviados", () => {
    const campos = { ...camposDoGerador(GERADOR), cnpj: "61152019000148", contatoTelefone: "(81) 99999-9011" };
    assert.deepEqual(validarGerador(campos, { modo: "editar", original: GERADOR }).dados, {});
  });

  it("baixar a margem abaixo do piso próprio de uma usina que a herda é recusado junto da margem, citando a usina", () => {
    const campos = { ...camposDoGerador(GERADOR), margemPadrao: "5" };
    const usinas = [
      { nome: "Usina Petrolina", margemMaxima: null, pisoSpread: null },
      { nome: "Usina Pina", margemMaxima: null, pisoSpread: 8 },
      { nome: "Usina Sobral", margemMaxima: 20, pisoSpread: 15 },
    ];
    const r = validarGerador(campos, { modo: "editar", original: GERADOR, usinas });
    assert.deepEqual(r.erros, {
      margemPadrao: 'A usina "Usina Pina" ficaria com piso de spread (8%) acima da margem herdada (5%).',
    });
    assert.equal(r.dados, undefined);
  });

  it("subir o piso acima da margem própria de uma usina que o herda é recusado junto do piso", () => {
    const campos = { ...camposDoGerador(GERADOR), pisoSpreadPadrao: "6" };
    const usinas = [{ nome: "Usina Pina", margemMaxima: 4, pisoSpread: null }];
    const r = validarGerador(campos, { modo: "editar", original: GERADOR, usinas });
    assert.deepEqual(r.erros, {
      pisoSpreadPadrao: 'A usina "Usina Pina" ficaria com piso de spread herdado (6%) acima da margem própria dela (4%).',
    });
  });

  it("usina com margem e piso próprios não depende do piso nem da margem do gerador, desde que a margem dela caiba", () => {
    const campos = { ...camposDoGerador(GERADOR), margemPadrao: "25", pisoSpreadPadrao: "1" };
    const usinas = [{ nome: "Usina Sobral", margemMaxima: 20, pisoSpread: 15 }];
    assert.deepEqual(validarGerador(campos, { modo: "editar", original: GERADOR, usinas }).erros, {});
  });

  it("baixar a margem abaixo da margem própria de uma usina é recusado junto da margem, dizendo qual usina", () => {
    const campos = { ...camposDoGerador(GERADOR), margemPadrao: "35" };
    const usinas = [
      { nome: "Usina Petrolina", margemMaxima: null, pisoSpread: null },
      { nome: "Usina Sobral", margemMaxima: 40, pisoSpread: null },
    ];
    const r = validarGerador(campos, { modo: "editar", original: GERADOR, usinas });
    assert.deepEqual(r.erros, {
      margemPadrao: 'A usina "Usina Sobral" tem margem própria (40%) acima da margem do gerador (35%).',
    });
    assert.equal(r.dados, undefined);
  });

  it("baixar a margem até a margem própria da usina (igual) é aceito; usina com margem e piso próprios também conta", () => {
    const usinas = [
      { nome: "Usina Sobral", margemMaxima: 30, pisoSpread: null },
      { nome: "Usina Mossoró", margemMaxima: 25, pisoSpread: 10 },
    ];
    const igual = { ...camposDoGerador(GERADOR), margemPadrao: "30" };
    assert.deepEqual(validarGerador(igual, { modo: "editar", original: GERADOR, usinas }).erros, {});
    const abaixo = { ...camposDoGerador(GERADOR), margemPadrao: "24,99" };
    assert.deepEqual(validarGerador(abaixo, { modo: "editar", original: GERADOR, usinas }).erros, {
      margemPadrao: 'A usina "Usina Sobral" tem margem própria (30%) acima da margem do gerador (24,99%).',
    });
  });
});

describe("alvoDaRecusaDoGerador", () => {
  it("margem e piso junto do piso; CNPJ junto do CNPJ; o resto no topo", () => {
    assert.equal(alvoDaRecusaDoGerador("valores_invalidos"), "pisoSpreadPadrao");
    assert.equal(alvoDaRecusaDoGerador("documento_invalido"), "cnpj");
    assert.equal(alvoDaRecusaDoGerador("documento_em_uso"), "cnpj");
    assert.equal(alvoDaRecusaDoGerador("nao_encontrado"), "geral");
    assert.equal(alvoDaRecusaDoGerador(null), "geral");
  });
});
