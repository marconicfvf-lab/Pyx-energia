import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { LIMITE_DA_PAGINA, cursoresAposMudarLayout, opcoesDaConsultaDaPagina, proximoCursor, quemFez } from "./auditoria.ts";

describe("proximoCursor", () => {
  it("página cheia: o cursor é o id da última linha (a mais antiga; a lista vem da mais nova para a mais antiga)", () => {
    assert.equal(proximoCursor([{ id: 30 }, { id: 29 }, { id: 28 }], 3), 28);
  });
  it("página incompleta ou vazia: não há mais o que carregar", () => {
    assert.equal(proximoCursor([{ id: 30 }, { id: 29 }], 3), null);
    assert.equal(proximoCursor([], 3), null);
  });
  it("o tamanho da página está dentro do limite da API (1 a 100)", () => {
    assert.ok(LIMITE_DA_PAGINA >= 1 && LIMITE_DA_PAGINA <= 100);
  });
});

describe("quemFez", () => {
  it("o nome do membro", () => {
    assert.equal(quemFez({ membroNome: "Ana Souza", perfil: "administrador" }), "Ana Souza");
  });
  it("sem nome: o sistema (acesso e convite aceito) ou a plataforma, nunca vazio", () => {
    assert.equal(quemFez({ membroNome: null, perfil: "sistema" }), "Sistema");
    assert.equal(quemFez({ membroNome: null, perfil: "super_admin" }), "Plataforma");
    assert.equal(quemFez({ membroNome: null, perfil: "vendedor" }), "Vendedor");
    assert.equal(quemFez({ membroNome: null, perfil: "algo_novo" }), "Sistema");
  });
});

describe("opcoesDaConsultaDaPagina", () => {
  it("nenhuma página se recarrega sozinha com a tela aberta (os cursores das de baixo viriam velhos)", () => {
    for (const antesDe of [undefined, 120]) {
      const o = opcoesDaConsultaDaPagina(antesDe);
      assert.equal(o.refetchOnWindowFocus, false);
      assert.equal(o.staleTime, Infinity);
    }
  });
  it("a primeira página não sobrevive à saída da tela: ao abrir de novo busca do zero, sem mostrar a guardada", () => {
    assert.equal(opcoesDaConsultaDaPagina(undefined).gcTime, 0);
  });
  it("as páginas mais antigas não mudam (só entram entradas novas no topo): podem ficar guardadas", () => {
    assert.equal(opcoesDaConsultaDaPagina(120).gcTime, undefined);
  });
});

describe("cursoresAposMudarLayout", () => {
  const carregadas = [undefined, 120, 90];

  it("layout igual: as páginas já pedidas continuam", () => {
    assert.deepEqual(cursoresAposMudarLayout(true, true, carregadas), carregadas);
    assert.deepEqual(cursoresAposMudarLayout(false, false, carregadas), carregadas);
  });

  it("layout trocado (tabela <-> lista): volta só à primeira página, para os cursores das de baixo não virem de uma primeira página velha", () => {
    assert.deepEqual(cursoresAposMudarLayout(true, false, carregadas), [undefined]);
    assert.deepEqual(cursoresAposMudarLayout(false, true, carregadas), [undefined]);
  });
});
