import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  alvoDaRecusaDoPlano,
  camposDoPlano,
  CAMPOS_VAZIOS_DO_PLANO,
  empresasNoPlano,
  lerLimite,
  mudancasDoPlano,
  textoDoLimite,
  validarPlano,
} from "./planos.ts";

describe("lerLimite", () => {
  it("vazio é sem limite (nulo)", () => {
    assert.deepEqual(lerLimite(""), { valor: null });
    assert.deepEqual(lerLimite("   "), { valor: null });
  });

  it("número inteiro de 0 para cima", () => {
    assert.deepEqual(lerLimite("0"), { valor: 0 });
    assert.deepEqual(lerLimite("25"), { valor: 25 });
    assert.deepEqual(lerLimite(" 7 "), { valor: 7 });
    assert.deepEqual(lerLimite("2147483647"), { valor: 2147483647 });
  });

  it("recusa decimais, negativos, texto e notação científica", () => {
    for (const ruim of ["1,5", "1.5", "-3", "abc", "1e3", "+5", "10 clientes", "٣"]) {
      assert.ok("erro" in lerLimite(ruim), ruim);
    }
  });

  it("recusa acima do máximo do servidor", () => {
    assert.ok("erro" in lerLimite("2147483648"));
    assert.ok("erro" in lerLimite("99999999999999999999"));
  });

  it("aceita zeros à esquerda como o mesmo número", () => {
    assert.deepEqual(lerLimite("007"), { valor: 7 });
  });
});

describe("validarPlano", () => {
  it("devolve nome aparado e limites como número ou nulo", () => {
    const r = validarPlano({ nome: "  Básico ", limiteUsuarios: "5", limiteClientes: "", limiteMensagensMes: "1000" });
    assert.deepEqual(r.erros, {});
    assert.deepEqual(r.dados, { nome: "Básico", limiteUsuarios: 5, limiteClientes: null, limiteMensagensMes: 1000 });
  });

  it("nome de 2 a 80 caracteres", () => {
    assert.ok(validarPlano({ ...CAMPOS_VAZIOS_DO_PLANO, nome: "" }).erros.nome);
    assert.ok(validarPlano({ ...CAMPOS_VAZIOS_DO_PLANO, nome: "A" }).erros.nome);
    assert.equal(validarPlano({ ...CAMPOS_VAZIOS_DO_PLANO, nome: "AB" }).erros.nome, undefined);
    assert.ok(validarPlano({ ...CAMPOS_VAZIOS_DO_PLANO, nome: "A".repeat(81) }).erros.nome);
  });

  it("cada limite inválido marca o seu campo e impede os dados", () => {
    const r = validarPlano({ nome: "Básico", limiteUsuarios: "1,5", limiteClientes: "-2", limiteMensagensMes: "ok" });
    assert.equal(r.dados, undefined);
    assert.ok(r.erros.limiteUsuarios);
    assert.ok(r.erros.limiteClientes);
    assert.ok(r.erros.limiteMensagensMes);
    assert.equal(r.erros.nome, undefined);
  });

  it("plano sem nenhum limite é válido (tudo vazio = sem limite)", () => {
    const r = validarPlano({ nome: "Interno", limiteUsuarios: "", limiteClientes: "", limiteMensagensMes: "" });
    assert.deepEqual(r.dados, { nome: "Interno", limiteUsuarios: null, limiteClientes: null, limiteMensagensMes: null });
  });
});

describe("camposDoPlano / mudancasDoPlano", () => {
  const plano = { id: 1, nome: "Exemplo", limiteUsuarios: 3, limiteClientes: null, limiteMensagensMes: 0, criadoEm: "2026-12-01T00:00:00Z" };

  it("o formulário de edição começa com o plano (nulo vira campo vazio, zero vira '0')", () => {
    assert.deepEqual(camposDoPlano(plano), { nome: "Exemplo", limiteUsuarios: "3", limiteClientes: "", limiteMensagensMes: "0" });
  });

  it("manda só o que mudou", () => {
    const dados = { nome: "Exemplo", limiteUsuarios: 3, limiteClientes: 10, limiteMensagensMes: 0 };
    assert.deepEqual(mudancasDoPlano(plano, dados), { limiteClientes: 10 });
  });

  it("esvaziar um limite manda nulo", () => {
    assert.deepEqual(mudancasDoPlano(plano, { nome: "Exemplo", limiteUsuarios: null, limiteClientes: null, limiteMensagensMes: 0 }), {
      limiteUsuarios: null,
    });
  });

  it("nada mudou: objeto vazio", () => {
    assert.deepEqual(mudancasDoPlano(plano, { nome: "Exemplo", limiteUsuarios: 3, limiteClientes: null, limiteMensagensMes: 0 }), {});
  });

  it("o nome vai só se mudou", () => {
    assert.deepEqual(mudancasDoPlano(plano, { nome: "Novo", limiteUsuarios: 3, limiteClientes: null, limiteMensagensMes: 0 }), { nome: "Novo" });
  });
});

describe("textoDoLimite", () => {
  it("nulo é 'Sem limite'", () => {
    assert.equal(textoDoLimite(null), "Sem limite");
    assert.equal(textoDoLimite(5), "5");
    assert.equal(textoDoLimite(1500), "1.500");
    assert.equal(textoDoLimite(0), "0");
  });
});

describe("recusas do plano", () => {
  it("nome repetido vai para o campo do nome; o resto vai para o topo", () => {
    assert.equal(alvoDaRecusaDoPlano("nome_em_uso"), "nome");
    assert.equal(alvoDaRecusaDoPlano("corpo_invalido"), "geral");
    assert.equal(alvoDaRecusaDoPlano("nao_encontrado"), "geral");
    assert.equal(alvoDaRecusaDoPlano(null), "geral");
  });
});


describe("empresasNoPlano", () => {
  it("conta as empresas que usam o plano", () => {
    const empresas = [{ plano: { id: 1 } }, { plano: { id: 2 } }, { plano: { id: 1 } }];
    assert.equal(empresasNoPlano(empresas, 1), 2);
    assert.equal(empresasNoPlano(empresas, 3), 0);
  });
});
