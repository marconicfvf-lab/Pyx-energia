import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  alvoDaRecusaDaDistribuidora,
  contarPorUf,
  filtrarPorUf,
  mensagemDoCatalogoRecusado,
  NOTA_SEM_EMPRESA,
  mudancasDaDistribuidora,
  opcoesDeUf,
  validarDistribuidora,
} from "./distribuidoras.ts";

const lista = [
  { id: 1, nome: "Neoenergia Pernambuco", uf: "PE" as const },
  { id: 2, nome: "Enel Ceará", uf: "CE" as const },
  { id: 3, nome: "Neoenergia Coelba", uf: "BA" as const },
  { id: 4, nome: "Outra do Ceará", uf: "CE" as const },
];

describe("validarDistribuidora", () => {
  it("nome aparado e UF escolhida", () => {
    const r = validarDistribuidora({ nome: "  Enel Ceará ", uf: "CE" });
    assert.deepEqual(r.erros, {});
    assert.deepEqual(r.dados, { nome: "Enel Ceará", uf: "CE" });
  });

  it("nome de 2 a 120 caracteres", () => {
    assert.ok(validarDistribuidora({ nome: "", uf: "CE" }).erros.nome);
    assert.ok(validarDistribuidora({ nome: "E", uf: "CE" }).erros.nome);
    assert.equal(validarDistribuidora({ nome: "EN", uf: "CE" }).erros.nome, undefined);
    assert.ok(validarDistribuidora({ nome: "E".repeat(121), uf: "CE" }).erros.nome);
  });

  it("UF obrigatória e de verdade", () => {
    assert.ok(validarDistribuidora({ nome: "Enel", uf: "" }).erros.uf);
    assert.ok(validarDistribuidora({ nome: "Enel", uf: "XX" }).erros.uf);
    assert.equal(validarDistribuidora({ nome: "Enel", uf: "" }).dados, undefined);
  });
});

describe("lista por UF", () => {
  it("conta por UF", () => {
    assert.deepEqual(contarPorUf(lista), { PE: 1, CE: 2, BA: 1 });
  });

  it("as opções do filtro mostram o total e só as UFs que têm distribuidora, em ordem alfabética", () => {
    assert.deepEqual(opcoesDeUf(lista, ""), [
      { valor: "", rotulo: "Todos os estados (4)" },
      { valor: "BA", rotulo: "BA (1)" },
      { valor: "CE", rotulo: "CE (2)" },
      { valor: "PE", rotulo: "PE (1)" },
    ]);
  });

  it("a UF escolhida continua nas opções mesmo sem nenhuma distribuidora (contagem 0)", () => {
    const o = opcoesDeUf(lista, "SP");
    assert.ok(o.some((x) => x.valor === "SP" && x.rotulo === "SP (0)"));
  });

  it("filtra pela UF; vazio é tudo; a ordem é UF e depois nome", () => {
    assert.deepEqual(filtrarPorUf(lista, "CE").map((d) => d.id), [2, 4]);
    assert.deepEqual(filtrarPorUf(lista, "").map((d) => d.id), [3, 2, 4, 1]);
  });
});

describe("mudancasDaDistribuidora", () => {
  it("manda só o que mudou", () => {
    assert.deepEqual(mudancasDaDistribuidora(lista[1], { nome: "Enel Ceará", uf: "CE" }), {});
    assert.deepEqual(mudancasDaDistribuidora(lista[1], { nome: "Enel CE", uf: "CE" }), { nome: "Enel CE" });
    assert.deepEqual(mudancasDaDistribuidora(lista[1], { nome: "Enel Ceará", uf: "PE" }), { uf: "PE" });
  });
});

describe("recusas", () => {
  it("nome repetido no estado vai para o campo do nome", () => {
    assert.equal(alvoDaRecusaDaDistribuidora("distribuidora_em_uso"), "nome");
    assert.equal(alvoDaRecusaDaDistribuidora("corpo_invalido"), "geral");
    assert.equal(alvoDaRecusaDaDistribuidora("nao_encontrado"), "geral");
    assert.equal(alvoDaRecusaDaDistribuidora(null), "geral");
  });
});

describe("catálogo recusado para o perfil", () => {
  it("explica por que, em vez do erro genérico", () => {
    const m = mensagemDoCatalogoRecusado("perfil_sem_permissao");
    assert.match(m ?? "", /administrador/);
    assert.match(m ?? "", /empresa/);
  });

  it("outros erros seguem com a tela de erro de sempre", () => {
    assert.equal(mensagemDoCatalogoRecusado("banco_indisponivel"), null);
    assert.equal(mensagemDoCatalogoRecusado(null), null);
  });

  it("a nota do modo sem empresa existe e manda entrar numa empresa ativa", () => {
    assert.equal(NOTA_SEM_EMPRESA, "Para ver e editar as distribuidoras, entre em uma empresa ativa.");
  });
});
