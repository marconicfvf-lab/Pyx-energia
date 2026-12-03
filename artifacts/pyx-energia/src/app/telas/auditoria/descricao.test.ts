import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { descreverAuditoria, type EntradaParaDescrever } from "./descricao.ts";

function entrada(extra: Partial<EntradaParaDescrever> & Pick<EntradaParaDescrever, "acao">): EntradaParaDescrever {
  return { entidade: extra.acao.split(".")[0], entidadeId: null, antes: null, depois: null, ...extra };
}

describe("descreverAuditoria: os exemplos do brief", () => {
  it("lead.etapa traz a etapa de antes e a de depois, com o rótulo da tela", () => {
    assert.equal(
      descreverAuditoria(
        entrada({ acao: "lead.etapa", entidadeId: "12", antes: { etapa: "novo_lead" }, depois: { etapa: "proposta_enviada" } }),
      ),
      "Mudou a etapa do lead nº 12 de Novo lead para Proposta enviada",
    );
  });

  it("gerador.alterar com margem traz os dois valores em percentual", () => {
    assert.equal(
      descreverAuditoria(
        entrada({ acao: "gerador.alterar", entidadeId: "3", antes: { margemPadrao: 30 }, depois: { margemPadrao: 25 } }),
      ),
      "Alterou a margem padrão do gerador nº 3 de 30% para 25%",
    );
    // o banco devolve numérico como texto
    assert.equal(
      descreverAuditoria(
        entrada({ acao: "gerador.alterar", entidadeId: "3", antes: { margemPadrao: "30.00" }, depois: { margemPadrao: "25.50" } }),
      ),
      "Alterou a margem padrão do gerador nº 3 de 30% para 25,5%",
    );
  });

  it("campo sem valor (a auditoria só guarda que mudou) vira 'alterou o nome', sem inventar valor", () => {
    assert.equal(
      descreverAuditoria(
        entrada({ acao: "gerador.alterar", entidadeId: "3", antes: { nome: "alterado" }, depois: { nome: "alterado" } }),
      ),
      "Alterou o nome do gerador nº 3",
    );
  });

  it("exclusão traz só o número", () => {
    assert.equal(descreverAuditoria(entrada({ acao: "lead.excluir", entidadeId: "12", antes: { etapa: "perdido", origem: "site" } })), "Excluiu o lead nº 12");
    assert.equal(descreverAuditoria(entrada({ acao: "cliente.excluir", entidadeId: "5" })), "Excluiu o cliente nº 5");
    assert.equal(descreverAuditoria(entrada({ acao: "unidade.excluir", entidadeId: "8" })), "Excluiu a unidade nº 8");
  });

  it("ação desconhecida mostra o código da ação, sem quebrar (inclusive com payload estranho)", () => {
    assert.equal(descreverAuditoria(entrada({ acao: "coisa.nova", entidade: "coisa", entidadeId: "1" })), "coisa.nova");
    assert.equal(
      descreverAuditoria(entrada({ acao: "outra.coisa", antes: "texto", depois: [1, 2] as unknown })),
      "outra.coisa",
    );
    assert.equal(descreverAuditoria({ acao: "", entidade: "", entidadeId: null, antes: undefined, depois: undefined }), "Ação desconhecida");
  });
});

describe("descreverAuditoria: leads", () => {
  it("perda traz o motivo", () => {
    assert.equal(
      descreverAuditoria(
        entrada({
          acao: "lead.etapa",
          entidadeId: "7",
          antes: { etapa: "proposta_enviada", motivoPerda: null },
          depois: { etapa: "perdido", motivoPerda: "Preço" },
        }),
      ),
      "Mudou a etapa do lead nº 7 de Proposta enviada para Perdido (motivo: Preço)",
    );
  });

  it("etapa que o app não conhece aparece como veio", () => {
    assert.equal(
      descreverAuditoria(entrada({ acao: "lead.etapa", entidadeId: "7", antes: { etapa: "novo_lead" }, depois: { etapa: "etapa_nova" } })),
      "Mudou a etapa do lead nº 7 de Novo lead para etapa_nova",
    );
  });

  it("lead.criar mostra a origem e nunca nome nem telefone", () => {
    assert.equal(
      descreverAuditoria(
        entrada({
          acao: "lead.criar",
          entidadeId: "20",
          depois: { name: "informado", phone: "informado", origem: "site", etapa: "novo_lead", responsavelMembroId: null },
        }),
      ),
      "Cadastrou o lead nº 20 (origem: site)",
    );
  });

  it("lead.alterar lista os campos pelo nome da tela, sem valor", () => {
    assert.equal(
      descreverAuditoria(entrada({ acao: "lead.alterar", entidadeId: "5", antes: { name: "alterado", averageBill: "alterado" }, depois: { name: "alterado", averageBill: "alterado" } })),
      "Alterou o nome e o valor da conta do lead nº 5",
    );
  });

  it("lead.responsavel usa o nome do membro quando a tela o conhece, e o número quando não", () => {
    const e = entrada({
      acao: "lead.responsavel",
      entidadeId: "12",
      antes: { responsavelMembroId: 3 },
      depois: { responsavelMembroId: 5 },
    });
    const nomes: Record<number, string> = { 3: "Ana", 5: "Bia" };
    assert.equal(descreverAuditoria(e, { nomeDoMembro: (id) => nomes[id] }), "Trocou o responsável do lead nº 12 de Ana para Bia");
    assert.equal(descreverAuditoria(e), "Trocou o responsável do lead nº 12 de membro nº 3 para membro nº 5");
    assert.equal(
      descreverAuditoria(
        entrada({ acao: "lead.responsavel", entidadeId: "12", antes: { responsavelMembroId: null }, depois: { responsavelMembroId: 5 } }),
        { nomeDoMembro: (id) => nomes[id] },
      ),
      "Trocou o responsável do lead nº 12 de ninguém para Bia",
    );
  });
});

describe("descreverAuditoria: cadastros", () => {
  it("criar", () => {
    assert.equal(descreverAuditoria(entrada({ acao: "gerador.criar", entidadeId: "3" })), "Cadastrou o gerador nº 3");
    assert.equal(descreverAuditoria(entrada({ acao: "usina.criar", entidadeId: "4" })), "Cadastrou a usina nº 4");
    assert.equal(
      descreverAuditoria(entrada({ acao: "entidade_faturadora.criar", entidade: "entidade_faturadora", entidadeId: "2" })),
      "Cadastrou a entidade faturadora nº 2",
    );
  });

  it("vários campos, uns com valor e outros sem", () => {
    assert.equal(
      descreverAuditoria(
        entrada({
          acao: "usina.alterar",
          entidadeId: "4",
          antes: { margemMaxima: 12, nome: "alterado" },
          depois: { margemMaxima: 10, nome: "alterado" },
        }),
      ),
      "Alterou a margem máxima (de 12% para 10%) e o nome da usina nº 4",
    );
  });

  it("situação mostra os valores", () => {
    assert.equal(
      descreverAuditoria(entrada({ acao: "cliente.alterar", entidadeId: "9", antes: { situacao: "ativo" }, depois: { situacao: "inativo" } })),
      "Alterou a situação do cliente nº 9 de ativo para inativo",
    );
  });

  it("campo desconhecido aparece com o nome técnico", () => {
    assert.equal(
      descreverAuditoria(entrada({ acao: "gerador.alterar", entidadeId: "3", antes: { campoNovo: "alterado" }, depois: { campoNovo: "alterado" } })),
      "Alterou o campo campoNovo do gerador nº 3",
    );
  });

  it("alterar sem nenhum campo legível não quebra", () => {
    assert.equal(descreverAuditoria(entrada({ acao: "gerador.alterar", entidadeId: "3" })), "Alterou o gerador nº 3");
  });
});

describe("descreverAuditoria: equipe, convites e empresa", () => {
  it("membro.alterado: perfil, desativar e reativar", () => {
    const nomes: Record<number, string> = { 4: "Caio" };
    const opcoes = { nomeDoMembro: (id: number) => nomes[id] };
    assert.equal(
      descreverAuditoria(entrada({ acao: "membro.alterado", entidadeId: "4", antes: { perfil: "vendedor" }, depois: { perfil: "administrador" } }), opcoes),
      "Mudou o perfil de Caio de Vendedor para Administrador",
    );
    assert.equal(
      descreverAuditoria(entrada({ acao: "membro.alterado", entidadeId: "4", antes: { ativo: true }, depois: { ativo: false } }), opcoes),
      "Desativou Caio",
    );
    assert.equal(
      descreverAuditoria(entrada({ acao: "membro.alterado", entidadeId: "4", antes: { ativo: false }, depois: { ativo: true } })),
      "Reativou o membro nº 4",
    );
    assert.equal(
      descreverAuditoria(
        entrada({ acao: "membro.alterado", entidadeId: "4", antes: { perfil: "vendedor", ativo: false }, depois: { perfil: "gerador", ativo: true } }),
        opcoes,
      ),
      "Mudou o perfil de Caio de Vendedor para Gerador e reativou Caio",
    );
  });

  it("membro.criado", () => {
    assert.equal(
      descreverAuditoria(entrada({ acao: "membro.criado", entidadeId: "6", depois: { id: 6, empresaId: 1, usuarioId: 9, perfil: "vendedor", ativo: true } })),
      "Entrou na equipe como Vendedor (membro nº 6)",
    );
  });

  it("convites nunca mostram o e-mail", () => {
    assert.equal(
      descreverAuditoria(entrada({ acao: "convite.criado", entidadeId: "2", depois: { id: 2, email: "informado", perfil: "vendedor", expiraEm: "2026-12-09T00:00:00.000Z" } })),
      "Convidou alguém para entrar como Vendedor (convite nº 2)",
    );
    assert.equal(descreverAuditoria(entrada({ acao: "convite.revogado", entidadeId: "2" })), "Revogou o convite nº 2");
    assert.equal(descreverAuditoria(entrada({ acao: "convite.substituido", entidadeId: "2" })), "Substituiu o convite nº 2 por um novo");
    assert.equal(descreverAuditoria(entrada({ acao: "convite.aceito", entidadeId: "2" })), "Aceitou o convite nº 2 e entrou na equipe");
    assert.equal(descreverAuditoria(entrada({ acao: "convite.descartado", entidadeId: "2" })), "Convite nº 2 descartado: a pessoa já fazia parte da empresa");
  });

  it("empresa.alterada diz o que mudou, sem despejar as cores nem a lista", () => {
    assert.equal(
      descreverAuditoria(
        entrada({
          acao: "empresa.alterada",
          entidade: "empresa",
          entidadeId: "1",
          antes: { marca: { nomeExibicao: "A", corPrimaria: "#111111", corFundo: "#FFFFFF", corDestaque: "#222222", feitoComPyx: false } },
          depois: { marca: { nomeExibicao: "A", corPrimaria: "#333333", corFundo: "#FFFFFF", corDestaque: "#444444", feitoComPyx: false } },
        }),
      ),
      "Alterou a marca da empresa (cor principal, cor de destaque)",
    );
    assert.equal(
      descreverAuditoria(
        entrada({
          acao: "empresa.alterada",
          entidade: "empresa",
          entidadeId: "1",
          antes: { configuracoes: { estadosAtendidos: [], diasLeadParado: 3, origensLead: ["a"], motivosPerda: ["b"], validadeConviteDias: 7 } },
          depois: { configuracoes: { estadosAtendidos: [], diasLeadParado: 5, origensLead: ["a", "c"], motivosPerda: ["b"], validadeConviteDias: 7 } },
        }),
      ),
      "Alterou as configurações da empresa (dias para lead parado, origens)",
    );
  });

  it("empresa.alterada pela plataforma: situação com valor", () => {
    assert.equal(
      descreverAuditoria(entrada({ acao: "empresa.alterada", entidade: "empresa", entidadeId: "1", antes: { situacao: "ativa" }, depois: { situacao: "suspensa" } })),
      "Alterou a situação da empresa de ativa para suspensa",
    );
  });

  it("aviso.resolver", () => {
    assert.equal(descreverAuditoria(entrada({ acao: "aviso.resolver", entidadeId: "4", depois: { leadId: 12 } })), "Marcou como resolvido o aviso nº 4 (lead nº 12)");
  });
});

describe("descreverAuditoria: nunca mostra dado cru", () => {
  it("nenhuma frase tem chaves, colchetes nem [object]", () => {
    const entradas: EntradaParaDescrever[] = [
      entrada({ acao: "empresa.alterada", entidade: "empresa", antes: { marca: { a: 1 } }, depois: { marca: { a: 2 } } }),
      entrada({ acao: "lead.alterar", entidadeId: "1", antes: { x: { y: 1 } }, depois: { x: { y: 2 } } }),
      entrada({ acao: "usina.alterar", entidadeId: "1", antes: { margemMaxima: { a: 1 } }, depois: { margemMaxima: [1] } }),
      entrada({ acao: "lead.etapa", entidadeId: "1", antes: { etapa: { a: 1 } }, depois: { etapa: null } }),
    ];
    for (const e of entradas) {
      const frase = descreverAuditoria(e);
      assert.doesNotMatch(frase, /[{}\[\]]|\[object|undefined|null/);
    }
  });
});
