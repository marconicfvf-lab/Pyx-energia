import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { mudancaDeResponsavel, opcoesDeResponsavel, type MembroParaResponsavel } from "./responsavel.ts";

const membro = (id: number, extra: Partial<MembroParaResponsavel> = {}): MembroParaResponsavel => ({
  id,
  nome: `Membro ${id}`,
  email: `m${id}@exemplo.test`,
  ativo: true,
  perfil: "vendedor",
  ...extra,
});

describe("opcoesDeResponsavel", () => {
  it("só administradores e vendedores ativos", () => {
    const opcoes = opcoesDeResponsavel(
      [membro(1, { perfil: "administrador" }), membro(2), membro(3, { ativo: false }), membro(4, { perfil: "gerador" })],
      { id: null, nome: null },
    );
    assert.deepEqual(opcoes, [
      { valor: "1", rotulo: "Membro 1" },
      { valor: "2", rotulo: "Membro 2" },
    ]);
  });

  it("o responsável atual desativado continua na lista, marcado (inativo)", () => {
    const opcoes = opcoesDeResponsavel([membro(2), membro(3, { ativo: false })], { id: 3, nome: "Membro 3" });
    assert.deepEqual(opcoes, [
      { valor: "2", rotulo: "Membro 2" },
      { valor: "3", rotulo: "Membro 3 (inativo)" },
    ]);
  });

  it("o responsável atual que passou a outro perfil aparece marcado; o que nem vem na lista usa o nome do lead", () => {
    assert.deepEqual(opcoesDeResponsavel([membro(4, { perfil: "gerador" })], { id: 4, nome: "Membro 4" }), [
      { valor: "4", rotulo: "Membro 4 (não pode ser responsável)" },
    ]);
    assert.deepEqual(opcoesDeResponsavel([membro(2)], { id: 9, nome: "Fulano Antigo" }), [
      { valor: "2", rotulo: "Membro 2" },
      { valor: "9", rotulo: "Fulano Antigo (inativo)" },
    ]);
  });
});

describe("mudancaDeResponsavel", () => {
  it("sem mudança (até com o responsável inativo escolhido): nada a enviar", () => {
    assert.equal(mudancaDeResponsavel("3", 3), null);
    assert.equal(mudancaDeResponsavel("", null), null);
  });

  it("trocar ou tirar o responsável", () => {
    assert.deepEqual(mudancaDeResponsavel("2", 3), { membroId: 2 });
    assert.deepEqual(mudancaDeResponsavel("", 3), { membroId: null });
    assert.deepEqual(mudancaDeResponsavel("2", null), { membroId: 2 });
  });
});
