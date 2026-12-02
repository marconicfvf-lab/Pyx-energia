import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { criarBancoDeTeste, type BancoDeTeste } from "./banco";

type Contexto = { empresa?: number; membro?: number; perfil?: string };

const CHECK = "23514";

let b: BancoDeTeste;
/** Conecta como o dono das tabelas e sem contexto: é o que o código atual em produção faz. */
let dono: pg.Client;
let pyx: number;
let adminPyx: number;
let sequencia = 0;

const telefone = () => `+5581${String(80_000_000 + ++sequencia).padStart(9, "0")}`;
// Documento de teste gerado, sem relação com pessoa real.
const documento = () => String(30_000_000_000 + ++sequencia * 7);

async function comoApp<T>(ctx: Contexto, fn: (c: pg.Client) => Promise<T>): Promise<T> {
  const c = b.sql;
  await c.query("begin");
  try {
    await c.query("set local role app_pyx");
    for (const [chave, valor] of [
      ["app.empresa_id", ctx.empresa],
      ["app.membro_id", ctx.membro],
      ["app.perfil", ctx.perfil],
    ] as const) {
      if (valor !== undefined) await c.query("select set_config($1, $2, true)", [chave, String(valor)]);
    }
    return await fn(c);
  } finally {
    await c.query("rollback");
  }
}

/** Insere como o código atual e devolve a linha. */
async function novoLead(extras: Record<string, unknown> = {}) {
  const colunas = { name: "Lead", phone: telefone(), ...extras };
  const nomes = Object.keys(colunas);
  const r = await dono.query(
    `insert into leads (${nomes.join(", ")}) values (${nomes.map((_, i) => `$${i + 1}`).join(", ")}) returning *`,
    Object.values(colunas),
  );
  return r.rows[0];
}

async function lead(id: number) {
  return (await dono.query("select * from leads where id = $1", [id])).rows[0];
}

/** Volta a última movimentação para ontem, sem mudar mais nada. */
async function envelhecer(id: number) {
  await dono.query("update leads set ultima_movimentacao_em = now() - interval '1 day' where id = $1", [id]);
}

async function avancou(id: number): Promise<boolean> {
  const r = await dono.query(
    "select ultima_movimentacao_em > now() - interval '1 hour' as recente from leads where id = $1",
    [id],
  );
  return r.rows[0].recente;
}

beforeAll(async () => {
  b = await criarBancoDeTeste();
  dono = new pg.Client({ connectionString: b.url });
  await dono.connect();
  pyx = (await b.sql.query("select id from empresas where slug = 'pyx'")).rows[0].id;
  const usuario = (
    await b.sql.query("insert into usuarios (clerk_user_id, email, nome) values ('user_ana', 'ana@exemplo.test', 'ana') returning id")
  ).rows[0].id;
  adminPyx = (
    await b.sql.query("insert into membros (empresa_id, usuario_id, perfil) values ($1, $2, 'administrador') returning id", [pyx, usuario])
  ).rows[0].id;
});

afterAll(async () => {
  await dono?.end();
  await b?.destruir();
});

describe("o código atual (dono, sem contexto) continua funcionando", () => {
  it("lead novo só com nome e telefone entra como novo_lead de origem site", async () => {
    const r = await dono.query(
      "insert into leads (name, phone) values ('Ana', $1) returning etapa, origem, stage, ultima_movimentacao_em",
      [telefone()],
    );
    expect(r.rows[0]).toMatchObject({ etapa: "novo_lead", origem: "site", stage: "novo" });
  });

  it("origem vem do source gravado", async () => {
    const r = await dono.query("insert into leads (name, phone, source) values ('Bia', $1, 'campanha:Black Friday') returning origem", [
      telefone(),
    ]);
    expect(r.rows[0].origem).toBe("campanha");
  });

  it("mudar só o stage move a etapa", async () => {
    const l = await novoLead();
    const documentos = await dono.query("update leads set stage = 'documentos' where id = $1 returning etapa, stage", [l.id]);
    expect(documentos.rows[0]).toEqual({ etapa: "assinatura", stage: "documentos" });
    const ganho = await dono.query("update leads set stage = 'ganho' where id = $1 returning etapa", [l.id]);
    expect(ganho.rows[0].etapa).toBe("cliente_ativo");
  });

  it("stage qualificacao num lead novo deixa a etapa em novo_lead", async () => {
    const l = await novoLead();
    const r = await dono.query("update leads set stage = 'qualificacao' where id = $1 returning etapa, stage", [l.id]);
    expect(r.rows[0]).toEqual({ etapa: "novo_lead", stage: "qualificacao" });
  });

  it("upsert por telefone, como a API faz, também move a etapa", async () => {
    const fone = telefone();
    await dono.query("insert into leads (name, phone) values ('Caio', $1)", [fone]);
    const r = await dono.query(
      `insert into leads (name, phone, stage) values ('Caio', $1, 'proposta')
       on conflict (phone) do update set stage = excluded.stage returning etapa, origem`,
      [fone],
    );
    expect(r.rows[0]).toEqual({ etapa: "proposta_enviada", origem: "site" });
  });

  it("a restrição não deixa a origem vazia", async () => {
    const l = await novoLead();
    await expect(dono.query("update leads set origem = '' where id = $1", [l.id])).rejects.toMatchObject({ code: CHECK });
  });
});

describe("o código novo grava só a etapa", () => {
  it("mudar a etapa move o stage", async () => {
    const l = await novoLead();
    const r = await dono.query("update leads set etapa = 'proposta_enviada' where id = $1 returning etapa, stage", [l.id]);
    expect(r.rows[0]).toEqual({ etapa: "proposta_enviada", stage: "proposta" });
  });

  it("lead novo já em outra etapa entra com o stage correspondente", async () => {
    const r = await dono.query("insert into leads (name, phone, etapa) values ('Davi', $1, 'fatura_recebida') returning etapa, stage", [
      telefone(),
    ]);
    expect(r.rows[0]).toEqual({ etapa: "fatura_recebida", stage: "fatura" });
  });

  it("etapa que já corresponde ao stage não o troca (documentos continua documentos)", async () => {
    const l = await novoLead({ stage: "documentos" });
    expect(l).toMatchObject({ etapa: "assinatura", stage: "documentos" });
    const r = await dono.query("update leads set etapa = 'assinatura' where id = $1 returning etapa, stage", [l.id]);
    expect(r.rows[0]).toEqual({ etapa: "assinatura", stage: "documentos" });
  });

  it("etapa e stage mudando juntos e em desacordo: vale a etapa", async () => {
    const l = await novoLead();
    const r = await dono.query("update leads set etapa = 'perdido', stage = 'ganho' where id = $1 returning etapa, stage", [l.id]);
    expect(r.rows[0]).toEqual({ etapa: "perdido", stage: "perdido" });
  });
});

describe("app.origem_de_source", () => {
  // Formato de attributionLabel/withAttribution em artifacts/pyx-energia/src/lib/tracking.ts:
  // "<origem> | utm_source=google utm_medium=cpc gclid=abc" (separados por espaço).
  const casos: [string, string][] = [
    ["calculator", "site"],
    ["chat-site", "site"],
    ["empresas:google", "site"],
    ["calculator | utm_source=google utm_medium=cpc", "anúncio"],
    ["calculator | utm_source=google&utm_medium=cpc", "anúncio"],
    ["calculator | utm_medium=paid_social utm_campaign=x", "anúncio"],
    ["calculator | utm_medium=ppc", "anúncio"],
    ["calculator | utm_medium=paid", "anúncio"],
    ["calculator | utm_medium=organic", "site"],
    ["calculator | utm_medium=cpcx", "site"],
    ["calculator | gclid=abc", "anúncio"],
    ["empresas | gbraid=a wbraid=b", "anúncio"],
    ["empresas | fbclid=x", "anúncio"],
    ["indicacao", "indicação"],
    ["indicacao | utm_source=amigo", "indicação"],
    ["whatsapp", "WhatsApp"],
    ["campanha:Clientes PE", "campanha"],
    ["", "site"],
  ];
  it.each(casos)("%s -> %s", async (source, origem) => {
    const r = await b.sql.query("select app.origem_de_source($1) as origem", [source]);
    expect(r.rows[0].origem).toBe(origem);
  });

  it("source nulo vale site", async () => {
    expect((await b.sql.query("select app.origem_de_source(null) as origem")).rows[0].origem).toBe("site");
  });
});

describe("conversões entre stage e etapa", () => {
  const etapas: [string, string][] = [
    ["novo", "novo_lead"],
    ["qualificacao", "novo_lead"],
    ["fatura", "fatura_recebida"],
    ["proposta", "proposta_enviada"],
    ["documentos", "assinatura"],
    ["assinatura", "assinatura"],
    ["ativacao", "assinatura"],
    ["ganho", "cliente_ativo"],
    ["perdido", "perdido"],
  ];
  it.each(etapas)("etapa_de_stage(%s) = %s", async (stage, etapa) => {
    const r = await b.sql.query("select app.etapa_de_stage($1::lead_stage)::text as etapa", [stage]);
    expect(r.rows[0].etapa).toBe(etapa);
  });

  const stages: [string, string][] = [
    ["novo_lead", "novo"],
    ["fatura_recebida", "fatura"],
    ["proposta_enviada", "proposta"],
    ["assinatura", "assinatura"],
    ["cliente_ativo", "ganho"],
    ["perdido", "perdido"],
  ];
  it.each(stages)("stage_de_etapa(%s) = %s", async (etapa, stage) => {
    const r = await b.sql.query("select app.stage_de_etapa($1::lead_etapa)::text as stage", [etapa]);
    expect(r.rows[0].stage).toBe(stage);
  });
});

describe("última movimentação", () => {
  it("incluir nota avança", async () => {
    const l = await novoLead();
    await envelhecer(l.id);
    await dono.query("insert into activities (lead_id, content) values ($1, 'Ligou')", [l.id]);
    expect(await avancou(l.id)).toBe(true);
  });

  it("incluir mensagem numa conversa ligada ao lead avança; sem lead, não falha", async () => {
    const l = await novoLead();
    const conversa = (
      await dono.query("insert into conversations (lead_id, channel, contact_key) values ($1, 'whatsapp', $2) returning id", [
        l.id,
        telefone(),
      ])
    ).rows[0].id;
    await envelhecer(l.id);
    await dono.query("insert into messages (conversation_id, direction, body) values ($1, 'entrada', 'Oi')", [conversa]);
    expect(await avancou(l.id)).toBe(true);

    const solta = (
      await dono.query("insert into conversations (channel, contact_key) values ('site', $1) returning id", [`sessao-${++sequencia}`])
    ).rows[0].id;
    await dono.query("insert into messages (conversation_id, direction, body) values ($1, 'entrada', 'Oi')", [solta]);
  });

  it("o perfil sistema, ao incluir mensagem, também avança", async () => {
    const l = await novoLead();
    const conversa = (
      await dono.query("insert into conversations (lead_id, channel, contact_key) values ($1, 'whatsapp', $2) returning id", [
        l.id,
        telefone(),
      ])
    ).rows[0].id;
    await envelhecer(l.id);
    await comoApp({ empresa: pyx, perfil: "sistema" }, async (c) => {
      await c.query("insert into messages (conversation_id, direction, body) values ($1, 'saida', 'Olá')", [conversa]);
      const r = await c.query("select ultima_movimentacao_em > now() - interval '1 hour' as recente from leads where id = $1", [l.id]);
      expect(r.rows[0].recente).toBe(true);
    });
  });

  it("concluir tarefa avança; criar ou editar tarefa sem concluir, não", async () => {
    const l = await novoLead();
    const tarefa = (
      await dono.query("insert into follow_up_tasks (lead_id, title, due_at) values ($1, 'Retornar', now()) returning id", [l.id])
    ).rows[0].id;
    await envelhecer(l.id);
    await dono.query("update follow_up_tasks set title = 'Retornar amanhã' where id = $1", [tarefa]);
    expect(await avancou(l.id)).toBe(false);
    await dono.query("update follow_up_tasks set completed = true, completed_at = now() where id = $1", [tarefa]);
    expect(await avancou(l.id)).toBe(true);
  });

  it("mudar a etapa avança, também quando só o stage muda", async () => {
    const l = await novoLead();
    await envelhecer(l.id);
    await dono.query("update leads set etapa = 'fatura_recebida' where id = $1", [l.id]);
    expect(await avancou(l.id)).toBe(true);
    await envelhecer(l.id);
    await dono.query("update leads set stage = 'proposta' where id = $1", [l.id]);
    expect(await avancou(l.id)).toBe(true);
  });

  it("alterar o nome do lead não avança", async () => {
    const l = await novoLead();
    await envelhecer(l.id);
    await dono.query("update leads set name = 'Outro nome', notes = 'x' where id = $1", [l.id]);
    expect(await avancou(l.id)).toBe(false);
    expect((await lead(l.id)).name).toBe("Outro nome");
  });
});

describe("app.uso_da_empresa", () => {
  it("devolve clientes sem contar os inativos, mantendo usuarios e leads", async () => {
    const entidade = (await b.sql.query("select id from entidades_faturadoras where empresa_id = $1", [pyx])).rows[0].id;
    for (const situacao of ["em_adesao", "ativo", "inativo", "inativo"]) {
      await b.sql.query(
        `insert into clientes (empresa_id, tipo_pessoa, nome, cpf_cnpj, entidade_faturadora_id, situacao)
         values ($1, 'fisica', 'Cliente', $2, $3, $4)`,
        [pyx, documento(), entidade, situacao],
      );
    }
    const leads = (await b.sql.query("select count(*)::int n from leads where empresa_id = $1", [pyx])).rows[0].n;
    await b.sql.query("begin");
    try {
      await b.sql.query("set local role plataforma_pyx");
      const r = await b.sql.query("select * from app.uso_da_empresa($1)", [pyx]);
      expect(r.rows).toEqual([{ usuarios: 1, leads, clientes: 2 }]);
    } finally {
      await b.sql.query("rollback");
    }
  });
});

describe("administrador", () => {
  it("move o lead de etapa e registra a perda", async () => {
    const l = await novoLead();
    const r = await comoApp({ empresa: pyx, membro: adminPyx, perfil: "administrador" }, (c) =>
      c.query(
        "update leads set etapa = 'perdido', motivo_perda = 'preco', observacao_perda = 'achou caro' where id = $1 returning etapa, stage",
        [l.id],
      ),
    );
    expect(r.rows[0]).toEqual({ etapa: "perdido", stage: "perdido" });
  });
});
