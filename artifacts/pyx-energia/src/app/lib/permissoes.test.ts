import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ACOES, pode } from "./permissoes.ts";

describe("pode (tabela 6.3 do desenho)", () => {
  it("as ações são exatamente as onze da tabela", () => {
    assert.deepEqual([...ACOES].sort(), [
      "auditoria.ver",
      "cadastros.ver",
      "campanhas.ver",
      "cliente.gravar",
      "conversa.enviar",
      "equipe.ver",
      "lead.converter",
      "lead.editar",
      "lead.etapa",
      "lead.excluir",
      "lead.responsavel",
    ]);
  });

  it("administrador pode tudo", () => {
    for (const acao of ACOES) assert.equal(pode("administrador", acao), true, acao);
  });

  it("vendedor só edita os dados dos seus leads", () => {
    for (const acao of ACOES) assert.equal(pode("vendedor", acao), acao === "lead.editar", acao);
  });

  for (const perfil of ["gerador", "cliente"] as const) {
    it(`${perfil} não pode nada`, () => {
      for (const acao of ACOES) assert.equal(pode(perfil, acao), false, acao);
    });
  }
});
