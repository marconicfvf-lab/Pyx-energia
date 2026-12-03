import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { criarBancoDeTeste, type BancoDeTeste } from "./banco";

type Contexto = { empresa?: number; membro?: number; perfil?: string; somenteLeitura?: string };

const ERRO_POLITICA = /row-level security/;
const SEM_PERMISSAO = "42501";

let b: BancoDeTeste;
let pyx: number;
let outra: number;
let sequencia = 0;
const membro: Record<string, number> = {};
// Três leads da PYX: da Bia, do Caio e sem responsável; cada um com filhas.
const seed: Record<"bia" | "caio" | "livre", { lead: number; conversa: number; telefone: string }> = {} as never;

const telefone = () => `+5581${String(70_000_000 + ++sequencia).padStart(9, "0")}`;

async function um<T = Record<string, unknown>>(texto: string, valores: unknown[] = []): Promise<T> {
  return (await b.sql.query(texto, valores)).rows[0] as T;
}

async function comoApp<T>(ctx: Contexto, fn: (c: pg.Client) => Promise<T>): Promise<T> {
  const c = b.sql;
  await c.query("begin");
  try {
    await c.query("set local role app_pyx");
    for (const [chave, valor] of [
      ["app.empresa_id", ctx.empresa],
      ["app.membro_id", ctx.membro],
      ["app.perfil", ctx.perfil],
      ["app.somente_leitura", ctx.somenteLeitura],
    ] as const) {
      if (valor !== undefined) await c.query("select set_config($1, $2, true)", [chave, String(valor)]);
    }
    return await fn(c);
  } finally {
    await c.query("rollback");
  }
}

const bia = (extras: Partial<Contexto> = {}): Contexto => ({ empresa: pyx, membro: membro.bia, perfil: "vendedor", ...extras });
const admin = (): Contexto => ({ empresa: pyx, membro: membro.ana, perfil: "administrador" });

async function semearLead(responsavel: number | null, nome: string) {
  const fone = telefone();
  const lead = (
    await um<{ id: number }>(
      "insert into leads (empresa_id, name, phone, responsavel_membro_id) values ($1, $2, $3, $4) returning id",
      [pyx, nome, fone, responsavel],
    )
  ).id;
  await b.sql.query("insert into activities (empresa_id, lead_id, content) values ($1, $2, $3)", [pyx, lead, `nota ${nome}`]);
  await b.sql.query("insert into follow_up_tasks (empresa_id, lead_id, title, due_at) values ($1, $2, $3, now())", [pyx, lead, `tarefa ${nome}`]);
  await b.sql.query("insert into lead_documents (empresa_id, lead_id, mime_type, content) values ($1, $2, 'application/pdf', '\\x00')", [pyx, lead]);
  const conversa = (
    await um<{ id: number }>(
      "insert into conversations (empresa_id, lead_id, channel, contact_key) values ($1, $2, 'whatsapp', $3) returning id",
      [pyx, lead, fone],
    )
  ).id;
  await b.sql.query("insert into messages (empresa_id, conversation_id, direction, body) values ($1, $2, 'entrada', $3)", [pyx, conversa, `mensagem ${nome}`]);
  return { lead, conversa, telefone: fone };
}

beforeAll(async () => {
  b = await criarBancoDeTeste();
  pyx = (await um<{ id: number }>("select id from empresas where slug = 'pyx'")).id;
  const plano = (await um<{ id: number }>("insert into planos (nome) values ('Básico') returning id")).id;
  outra = (
    await um<{ id: number }>(
      "insert into empresas (nome, slug, plano_id, marca, configuracoes) values ('Outra', 'outra', $1, '{}', '{}') returning id",
      [plano],
    )
  ).id;
  const vinculos: [string, number, string][] = [
    ["ana", pyx, "administrador"],
    ["bia", pyx, "vendedor"],
    ["caio", pyx, "vendedor"],
    ["davi", pyx, "gerador"],
    ["eva", outra, "administrador"],
  ];
  for (const [nome, empresa, perfil] of vinculos) {
    const usuario = (
      await um<{ id: number }>("insert into usuarios (clerk_user_id, email, nome) values ($1, $2, $3) returning id", [
        `user_${nome}`,
        `${nome}@exemplo.test`,
        nome,
      ])
    ).id;
    membro[nome] = (
      await um<{ id: number }>("insert into membros (empresa_id, usuario_id, perfil) values ($1, $2, $3) returning id", [empresa, usuario, perfil])
    ).id;
  }
  seed.bia = await semearLead(membro.bia, "Da Bia");
  seed.caio = await semearLead(membro.caio, "Do Caio");
  seed.livre = await semearLead(null, "Sem responsável");
  // Uma conversa sem lead e um lead da outra empresa, que o vendedor também não enxerga.
  await b.sql.query("insert into conversations (empresa_id, channel, contact_key) values ($1, 'site', 'sessao-solta')", [pyx]);
  await b.sql.query("insert into leads (empresa_id, name, phone, responsavel_membro_id) values ($1, 'Alheio', $2, $3)", [outra, telefone(), membro.eva]);
});

afterAll(async () => {
  await b?.destruir();
});

describe("o que o vendedor lê", () => {
  it("só os leads em que é responsável", async () => {
    const r = await comoApp(bia(), (c) => c.query("select id, name from leads"));
    expect(r.rows).toEqual([{ id: seed.bia.lead, name: "Da Bia" }]);
  });

  it("as atividades, tarefas, documentos, conversas e mensagens desses leads", async () => {
    const r = await comoApp(bia(), async (c) => {
      const tabelas: Record<string, unknown[]> = {};
      for (const [t, lead] of [
        ["activities", "lead_id"],
        ["follow_up_tasks", "lead_id"],
        ["lead_documents", "lead_id"],
        ["conversations", "lead_id"],
      ] as const) {
        tabelas[t] = (await c.query(`select ${lead} as lead from ${t}`)).rows.map((l) => l.lead);
      }
      tabelas.messages = (await c.query("select body from messages")).rows.map((l) => l.body);
      return tabelas;
    });
    expect(r).toEqual({
      activities: [seed.bia.lead],
      follow_up_tasks: [seed.bia.lead],
      lead_documents: [seed.bia.lead],
      conversations: [seed.bia.lead],
      messages: ["mensagem Da Bia"],
    });
  });

  it("lead sem responsável e o de outro vendedor não aparecem", async () => {
    const r = await comoApp(bia(), (c) =>
      c.query("select count(*)::int n from leads where id = any($1)", [[seed.livre.lead, seed.caio.lead]]),
    );
    expect(r.rows[0].n).toBe(0);
  });

  it("não lê campanhas, contatos nem descadastros", async () => {
    await b.sql.query("insert into campaigns (empresa_id, name, message_template) values ($1, 'C', 'Olá')", [pyx]);
    await b.sql.query("insert into opt_outs (empresa_id, phone) values ($1, $2)", [pyx, telefone()]);
    for (const t of ["campaigns", "contacts", "opt_outs"]) {
      const r = await comoApp(bia(), (c) => c.query(`select count(*)::int n from ${t}`));
      expect(r.rows[0].n, t).toBe(0);
    }
  });

  it("sem membro no contexto o perfil vendedor não lê nada", async () => {
    const r = await comoApp({ empresa: pyx, perfil: "vendedor" }, (c) => c.query("select count(*)::int n from leads"));
    expect(r.rows[0].n).toBe(0);
  });
});

describe("inclusão de lead pelo vendedor", () => {
  const incluir = (c: pg.Client, extras: Record<string, unknown> = {}) => {
    const colunas = { name: "Novo", phone: telefone(), ...extras };
    const nomes = Object.keys(colunas);
    return c.query(
      `insert into leads (${nomes.join(", ")}) values (${nomes.map((_, i) => `$${i + 1}`).join(", ")}) returning id, etapa, responsavel_membro_id`,
      Object.values(colunas),
    );
  };

  it("aceita lead com ele como responsável", async () => {
    const r = await comoApp(bia(), (c) => incluir(c, { responsavel_membro_id: membro.bia }));
    expect(r.rows[0]).toMatchObject({ etapa: "novo_lead", responsavel_membro_id: membro.bia });
  });

  it.each([
    ["outro responsável", () => ({ responsavel_membro_id: membro.caio })],
    ["sem responsável", () => ({})],
    ["etapa assinatura", () => ({ responsavel_membro_id: membro.bia, etapa: "assinatura" })],
    ["stage ganho (a etapa seguiria)", () => ({ responsavel_membro_id: membro.bia, stage: "ganho" })],
    ["com motivo de perda", () => ({ responsavel_membro_id: membro.bia, motivo_perda: "x" })],
    ["empresa de outra", () => ({ responsavel_membro_id: membro.bia, empresa_id: outra })],
  ])("recusa lead %s", async (_nome, extras) => {
    await expect(comoApp(bia(), (c) => incluir(c, extras()))).rejects.toThrow(ERRO_POLITICA);
  });
});

describe("alteração do próprio lead pelo vendedor", () => {
  const alterar = (c: pg.Client, definicao: string, valores: unknown[] = []) =>
    c.query(`update leads set ${definicao} where id = ${seed.bia.lead}`, valores);

  it("aceita mudar o nome", async () => {
    const r = await comoApp(bia(), async (c) => {
      const alterou = await alterar(c, "name = $1", ["Novo nome"]);
      const lido = await c.query("select name from leads where id = $1", [seed.bia.lead]);
      return [alterou.rowCount, lido.rows[0].name];
    });
    expect(r).toEqual([1, "Novo nome"]);
  });

  it.each([
    ["etapa = 'perdido'", []],
    ["stage = 'ganho'", []],
    ["responsavel_membro_id = $1", [() => membro.caio]],
    ["responsavel_membro_id = null", []],
    ["motivo_perda = 'x'", []],
    ["observacao_perda = 'x'", []],
    ["empresa_id = $1", [() => outra]],
  ] as [string, (() => unknown)[]][])("%s: erro 42501", async (definicao, valores) => {
    await expect(comoApp(bia(), (c) => alterar(c, definicao, valores.map((v) => v())))).rejects.toMatchObject({
      code: SEM_PERMISSAO,
    });
  });

  it("não altera lead de outro vendedor nem sem responsável", async () => {
    for (const lead of [seed.caio.lead, seed.livre.lead]) {
      const r = await comoApp(bia(), (c) => c.query("update leads set name = 'x' where id = $1", [lead]));
      expect(r.rowCount, String(lead)).toBe(0);
    }
  });

  it("o administrador reatribui o responsável e muda a etapa", async () => {
    const r = await comoApp(admin(), (c) =>
      c.query("update leads set responsavel_membro_id = $1, etapa = 'fatura_recebida' where id = $2 returning etapa, stage", [
        membro.bia,
        seed.livre.lead,
      ]),
    );
    expect(r.rows[0]).toEqual({ etapa: "fatura_recebida", stage: "fatura" });
  });

  it("não apaga lead", async () => {
    const r = await comoApp(bia(), async (c) => {
      const apagou = await c.query("delete from leads where id = $1", [seed.bia.lead]);
      return apagou.rowCount;
    });
    expect(r).toBe(0);
    expect((await um<{ n: number }>("select count(*)::int n from leads where id = $1", [seed.bia.lead])).n).toBe(1);
  });
});

describe("atividades, tarefas e documentos do vendedor", () => {
  const nota = (c: pg.Client, lead: number, extras: { tipo?: string; autor?: number | null } = {}) =>
    c.query("insert into activities (lead_id, type, content, autor_membro_id) values ($1, $2, 'texto', $3) returning id", [
      lead,
      extras.tipo ?? "nota",
      extras.autor === undefined ? membro.bia : extras.autor,
    ]);

  it("inclui nota no próprio lead e a movimentação avança", async () => {
    // O vendedor não grava ultima_movimentacao_em direto: o passado é montado pelo dono, fora do contexto.
    await b.sql.query("update leads set ultima_movimentacao_em = now() - interval '1 day' where id = $1", [seed.bia.lead]);
    const r = await comoApp(bia(), async (c) => {
      const nova = await nota(c, seed.bia.lead, { tipo: "ligacao" });
      const lead = await c.query("select ultima_movimentacao_em > now() - interval '1 hour' as recente from leads where id = $1", [seed.bia.lead]);
      return [nova.rowCount, lead.rows[0].recente];
    });
    expect(r).toEqual([1, true]);
  });

  it.each([
    ["mudanca_etapa", "mudança de etapa"],
    ["mudanca_responsavel", "mudança de responsável"],
  ])("não inclui atividade %s", async (tipo) => {
    await expect(comoApp(bia(), (c) => nota(c, seed.bia.lead, { tipo }))).rejects.toThrow(ERRO_POLITICA);
  });

  it("não inclui atividade em nome de outro nem sem autor, nem em lead alheio", async () => {
    await expect(comoApp(bia(), (c) => nota(c, seed.bia.lead, { autor: membro.caio }))).rejects.toThrow(ERRO_POLITICA);
    await expect(comoApp(bia(), (c) => nota(c, seed.bia.lead, { autor: null }))).rejects.toThrow(ERRO_POLITICA);
    await expect(comoApp(bia(), (c) => nota(c, seed.caio.lead))).rejects.toThrow(ERRO_POLITICA);
    await expect(comoApp(bia(), (c) => nota(c, seed.livre.lead))).rejects.toThrow(ERRO_POLITICA);
  });

  it("não altera nem apaga atividades", async () => {
    const r = await comoApp(bia(), async (c) => {
      const alterou = await c.query("update activities set content = 'x'");
      const apagou = await c.query("delete from activities");
      return [alterou.rowCount, apagou.rowCount];
    });
    expect(r).toEqual([0, 0]);
  });

  it("inclui e conclui tarefa no próprio lead; não apaga nem mexe na de outro", async () => {
    const r = await comoApp(bia(), async (c) => {
      const nova = await c.query("insert into follow_up_tasks (lead_id, title, due_at) values ($1, 'Ligar', now())", [seed.bia.lead]);
      const concluiu = await c.query("update follow_up_tasks set completed = true where lead_id = $1", [seed.bia.lead]);
      const alheia = await c.query("update follow_up_tasks set completed = true where lead_id = $1", [seed.caio.lead]);
      const apagou = await c.query("delete from follow_up_tasks");
      return [nova.rowCount, concluiu.rowCount, alheia.rowCount, apagou.rowCount];
    });
    expect(r).toEqual([1, 2, 0, 0]);
    await expect(
      comoApp(bia(), (c) =>
        c.query("insert into follow_up_tasks (lead_id, title, due_at) values ($1, 'Ligar', now())", [seed.caio.lead]),
      ),
    ).rejects.toThrow(ERRO_POLITICA);
  });

  it("não move tarefa para lead alheio", async () => {
    await expect(
      comoApp(bia(), (c) => c.query("update follow_up_tasks set lead_id = $1", [seed.caio.lead])),
    ).rejects.toThrow(ERRO_POLITICA);
  });

  it("inclui documento no próprio lead; não altera nem apaga; não inclui em lead alheio", async () => {
    const inclui = (c: pg.Client, lead: number) =>
      c.query("insert into lead_documents (lead_id, mime_type, content) values ($1, 'application/pdf', '\\x00')", [lead]);
    const r = await comoApp(bia(), async (c) => {
      const novo = await inclui(c, seed.bia.lead);
      const alterou = await c.query("update lead_documents set mime_type = 'x'");
      const apagou = await c.query("delete from lead_documents");
      return [novo.rowCount, alterou.rowCount, apagou.rowCount];
    });
    expect(r).toEqual([1, 0, 0]);
    await expect(comoApp(bia(), (c) => inclui(c, seed.caio.lead))).rejects.toThrow(ERRO_POLITICA);
  });
});

describe("conversas e mensagens", () => {
  it("o vendedor não grava em conversa nem em mensagem", async () => {
    await expect(
      comoApp(bia(), (c) =>
        c.query("insert into conversations (lead_id, channel, contact_key) values ($1, 'site', 'k-vendedor')", [seed.bia.lead]),
      ),
    ).rejects.toThrow(ERRO_POLITICA);
    await expect(
      comoApp(bia(), (c) =>
        c.query("insert into messages (conversation_id, direction, body) values ($1, 'saida', 'x')", [seed.bia.conversa]),
      ),
    ).rejects.toThrow(ERRO_POLITICA);
    const r = await comoApp(bia(), async (c) => {
      const alterou = await c.query("update conversations set bot_enabled = false");
      const msg = await c.query("update messages set body = 'x'");
      const apagou = await c.query("delete from messages");
      return [alterou.rowCount, msg.rowCount, apagou.rowCount];
    });
    expect(r).toEqual([0, 0, 0]);
  });
});

describe("app.avisar_contato_repetido", () => {
  const avisar = (c: pg.Client, fone: string) => c.query("select app.avisar_contato_repetido($1)", [fone]);
  /** Lê como o dono: o vendedor não lê avisos. */
  const avisos = async (c: pg.Client) => {
    await c.query("reset role");
    return (await c.query("select tipo, lead_id, solicitante_membro_id from avisos order by id")).rows;
  };

  it("vendedor com telefone de lead alheio cria um aviso; repetir continua um", async () => {
    const r = await comoApp(bia(), async (c) => {
      await avisar(c, seed.caio.telefone);
      const primeira = await avisos(c);
      await c.query("set local role app_pyx");
      await avisar(c, seed.caio.telefone);
      return [primeira, await avisos(c)];
    });
    const esperado = [{ tipo: "contato_repetido", lead_id: seed.caio.lead, solicitante_membro_id: membro.bia }];
    expect(r).toEqual([esperado, esperado]);
  });

  it("telefone inexistente, ou só de outra empresa, não cria aviso", async () => {
    const outroFone = (await um<{ phone: string }>("select phone from leads where empresa_id = $1", [outra])).phone;
    const r = await comoApp(bia(), async (c) => {
      await avisar(c, "+5581000000000");
      await avisar(c, outroFone);
      return avisos(c);
    });
    expect(r).toEqual([]);
  });

  it("o administrador também pode avisar", async () => {
    const r = await comoApp(admin(), async (c) => {
      await avisar(c, seed.bia.telefone);
      return avisos(c);
    });
    expect(r).toHaveLength(1);
  });

  it.each([
    ["gerador", { empresa: pyx, membro: 0, perfil: "gerador" }],
    ["sistema", { empresa: pyx, perfil: "sistema" }],
    ["sem perfil", { empresa: pyx }],
    ["sem empresa", { perfil: "vendedor", membro: 0 }],
    ["vendedor sem membro", { empresa: pyx, perfil: "vendedor" }],
    ["modo somente leitura", { empresa: pyx, membro: 0, perfil: "vendedor", somenteLeitura: "1" }],
  ])("%s: erro", async (_nome, ctx) => {
    const contexto = { ...ctx, ...("membro" in ctx ? { membro: membro.bia } : {}) } as Contexto;
    await expect(comoApp(contexto, (c) => avisar(c, seed.caio.telefone))).rejects.toMatchObject({ code: SEM_PERMISSAO });
  });

  it("o vendedor não lê avisos nem grava neles", async () => {
    await b.sql.query("insert into avisos (empresa_id, tipo, lead_id) values ($1, 'contato_repetido', $2)", [pyx, seed.bia.lead]);
    const lidos = await comoApp(bia(), (c) => c.query("select count(*)::int n from avisos"));
    expect(lidos.rows[0].n).toBe(0);
    await expect(
      comoApp(bia(), (c) => c.query("insert into avisos (tipo, lead_id) values ('x', $1)", [seed.bia.lead])),
    ).rejects.toThrow(/permission denied/);
    await b.sql.query("delete from avisos");
  });

  it("o administrador lê o aviso na própria empresa", async () => {
    const lidos = await comoApp(bia(), async (c) => {
      await avisar(c, seed.caio.telefone);
      await c.query("reset role");
      await c.query("set local role app_pyx");
      await c.query("select set_config('app.perfil', 'administrador', true)");
      return (await c.query("select count(*)::int n from avisos")).rows[0].n;
    });
    expect(lidos).toBe(1);
  });
});

describe("vendedor em modo somente leitura", () => {
  it("lê a carteira mas não grava nada", async () => {
    const ctx = bia({ somenteLeitura: "1" });
    const lidos = await comoApp(ctx, (c) => c.query("select count(*)::int n from leads"));
    expect(lidos.rows[0].n).toBe(1);
    const r = await comoApp(ctx, async (c) => {
      const lead = await c.query("update leads set name = 'x'");
      const tarefa = await c.query("update follow_up_tasks set completed = true");
      return [lead.rowCount, tarefa.rowCount];
    });
    expect(r).toEqual([0, 0]);
    await expect(
      comoApp(ctx, (c) => c.query("insert into leads (name, phone, responsavel_membro_id) values ('x', $1, $2)", [telefone(), membro.bia])),
    ).rejects.toThrow(ERRO_POLITICA);
    await expect(
      comoApp(ctx, (c) => c.query("insert into activities (lead_id, content, autor_membro_id) values ($1, 'x', $2)", [seed.bia.lead, membro.bia])),
    ).rejects.toThrow(ERRO_POLITICA);
    await expect(
      comoApp(ctx, (c) => c.query("insert into lead_documents (lead_id, mime_type, content) values ($1, 'x', '\\x00')", [seed.bia.lead])),
    ).rejects.toThrow(ERRO_POLITICA);
  });
});
