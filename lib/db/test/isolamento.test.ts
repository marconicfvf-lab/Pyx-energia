import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { criarBancoDeTeste, type BancoDeTeste } from "./banco";

const NEGOCIO = [
  "leads",
  "activities",
  "follow_up_tasks",
  "lead_documents",
  "conversations",
  "messages",
  "campaigns",
  "contacts",
  "opt_outs",
] as const;
// Cadastros da fase 1B: o código novo só grava com contexto de administrador, e o perfil
// sistema não lê geradores, usinas nem entidades faturadoras.
const CADASTROS = [
  "entidades_faturadoras",
  "geradores",
  "usinas",
  "clientes",
  "unidades_consumidoras",
] as const;
const TODAS = [...NEGOCIO, ...CADASTROS] as const;
type Tabela = (typeof TODAS)[number];
// avisos só tem leitura e resolução pelo administrador; a inclusão é pela função
// app.avisar_contato_repetido, então fica fora dos testes genéricos de escrita.
const LEITURA = [...TODAS, "avisos"] as const;
// O vendedor lê, nas tabelas abaixo, nada: nas demais ele tem a carteira (carteira.test.ts).
const SEM_LEITURA_DO_VENDEDOR = [
  "campaigns",
  "contacts",
  "opt_outs",
  "avisos",
  "geradores",
  "usinas",
  "entidades_faturadoras",
] as const;
const ehCadastro = (t: string) => (CADASTROS as readonly string[]).includes(t);

const IDENTIDADE = ["planos", "empresas", "usuarios", "membros", "convites", "auditoria"] as const;

type Pais = { lead: number; conversa: number; campanha: number; entidade: number; gerador: number; cliente: number };
type Contexto = {
  empresa?: number | string;
  usuario?: number | string;
  membro?: number | string;
  perfil?: string;
  somenteLeitura?: string;
};

const ERRO_POLITICA = /row-level security/;
const ERRO_PERMISSAO = /permission denied/;

let b: BancoDeTeste;
let pyx: number;
let outra: number;
const pais: Record<number, Pais> = {};
const membro: Record<string, number> = {};
const usuario: Record<string, number> = {};
let sequencia = 0;

const telefone = () => `+5581${String(++sequencia).padStart(9, "0")}`;
// Documento de teste gerado, de 11 dígitos, sem relação com pessoa real.
const documento = () => String(20_000_000_000 + ++sequencia * 7);
let distribuidoraId: number;

function insercao(t: Tabela, empresa: number | null, p: Pais) {
  const linhas: Record<Tabela, Record<string, unknown>> = {
    leads: { name: "Lead", phone: telefone() },
    activities: { lead_id: p.lead, content: "nota" },
    follow_up_tasks: { lead_id: p.lead, title: "Ligar", due_at: new Date() },
    lead_documents: { lead_id: p.lead, mime_type: "application/pdf", content: Buffer.from("x") },
    conversations: { lead_id: p.lead, channel: "whatsapp", contact_key: telefone() },
    messages: { conversation_id: p.conversa, direction: "entrada", body: "oi" },
    campaigns: { name: "Campanha", message_template: "Olá {{nome}}" },
    contacts: { campaign_id: p.campanha, lead_id: p.lead, name: "Contato", phone: telefone() },
    opt_outs: { phone: telefone() },
    entidades_faturadoras: { nome: "Entidade", tipo: "cooperativa" },
    geradores: { nome: "Gerador", margem_padrao: 30, piso_spread_padrao: 3 },
    usinas: {
      gerador_id: p.gerador,
      nome: "Usina",
      distribuidora_id: distribuidoraId,
      uf: "PE",
      capacidade_kwp: 100,
      geracao_prevista_kwh_mes: 1000,
      energia_livre_kwh_mes: 500,
    },
    clientes: { tipo_pessoa: "fisica", nome: "Cliente", cpf_cnpj: documento(), entidade_faturadora_id: p.entidade },
    unidades_consumidoras: {
      cliente_id: p.cliente,
      numero: `uc-${++sequencia}`,
      distribuidora_id: distribuidoraId,
      uf: "PE",
      cidade: "Recife",
    },
  };
  const colunas = { ...(empresa === null ? {} : { empresa_id: empresa }), ...linhas[t] };
  const nomes = Object.keys(colunas);
  const marcas = nomes.map((_, i) => `$${i + 1}`);
  return {
    text: `insert into ${t} (${nomes.join(", ")}) values (${marcas.join(", ")}) returning id, empresa_id`,
    values: Object.values(colunas),
  };
}

async function comoPapel<T>(
  papel: "app_pyx" | "plataforma_pyx",
  ctx: Contexto,
  fn: (c: pg.Client) => Promise<T>,
): Promise<T> {
  const c = b.sql;
  await c.query("begin");
  try {
    await c.query(`set local role ${papel}`);
    const chaves: [string, unknown][] = [
      ["app.empresa_id", ctx.empresa],
      ["app.usuario_id", ctx.usuario],
      ["app.membro_id", ctx.membro],
      ["app.perfil", ctx.perfil],
      ["app.somente_leitura", ctx.somenteLeitura],
    ];
    for (const [chave, valor] of chaves) {
      if (valor !== undefined) await c.query("select set_config($1, $2, true)", [chave, String(valor)]);
    }
    return await fn(c);
  } finally {
    await c.query("rollback");
  }
}

const comoApp = <T>(ctx: Contexto, fn: (c: pg.Client) => Promise<T>) => comoPapel("app_pyx", ctx, fn);
const comoPlataforma = <T>(fn: (c: pg.Client) => Promise<T>) => comoPapel("plataforma_pyx", {}, fn);

async function um<T = Record<string, unknown>>(text: string, values: unknown[] = []): Promise<T> {
  return (await b.sql.query(text, values)).rows[0] as T;
}

async function semearEmpresa(empresa: number) {
  const lead = (await um<{ id: number }>(
    "insert into leads (empresa_id, name, phone) values ($1, 'Lead', $2) returning id",
    [empresa, telefone()],
  )).id;
  const conversa = (await um<{ id: number }>(
    "insert into conversations (empresa_id, lead_id, channel, contact_key) values ($1, $2, 'whatsapp', $3) returning id",
    [empresa, lead, telefone()],
  )).id;
  const campanha = (await um<{ id: number }>(
    "insert into campaigns (empresa_id, name, message_template) values ($1, 'Campanha', 'Olá') returning id",
    [empresa],
  )).id;
  // A migração já criou a entidade própria da PYX; as demais empresas ganham a delas aqui.
  const entidade =
    (await b.sql.query("select id from entidades_faturadoras where empresa_id = $1", [empresa])).rows[0]?.id ??
    (await um<{ id: number }>(
      "insert into entidades_faturadoras (empresa_id, nome, tipo) values ($1, 'Própria', 'propria') returning id",
      [empresa],
    )).id;
  const gerador = (await um<{ id: number }>(
    "insert into geradores (empresa_id, nome, margem_padrao, piso_spread_padrao) values ($1, 'Gerador', 30, 3) returning id",
    [empresa],
  )).id;
  const cliente = (await um<{ id: number }>(
    "insert into clientes (empresa_id, tipo_pessoa, nome, cpf_cnpj, entidade_faturadora_id) values ($1, 'fisica', 'Cliente', $2, $3) returning id",
    [empresa, documento(), entidade],
  )).id;
  pais[empresa] = { lead, conversa, campanha, entidade, gerador, cliente };
  await b.sql.query("insert into avisos (empresa_id, tipo, lead_id) values ($1, 'contato_repetido', $2)", [empresa, lead]);
  for (const t of ["activities", "follow_up_tasks", "lead_documents", "messages", "contacts", "opt_outs", "usinas", "unidades_consumidoras"] as const) {
    await b.sql.query(insercao(t, empresa, pais[empresa]));
  }
}

async function criarUsuario(nome: string) {
  const r = await um<{ id: number }>(
    "insert into usuarios (clerk_user_id, email, nome) values ($1, $2, $3) returning id",
    [`user_${nome}`, `${nome}@exemplo.test`, nome],
  );
  usuario[nome] = r.id;
  return r.id;
}

async function vincular(chave: string, empresa: number, nomeUsuario: string, perfil: string) {
  const r = await um<{ id: number }>(
    "insert into membros (empresa_id, usuario_id, perfil) values ($1, $2, $3) returning id",
    [empresa, usuario[nomeUsuario], perfil],
  );
  membro[chave] = r.id;
}

beforeAll(async () => {
  b = await criarBancoDeTeste();
  distribuidoraId = (await um<{ id: number }>("select id from distribuidoras where nome = 'Neoenergia Pernambuco'")).id;
  pyx = (await um<{ id: number }>("select id from empresas where slug = 'pyx'")).id;
  const plano = (await um<{ id: number }>(
    "insert into planos (nome, limite_usuarios) values ('Básico', 5) returning id",
  )).id;
  outra = (await um<{ id: number }>(
    `insert into empresas (nome, slug, plano_id, marca, configuracoes)
     values ('Outra', 'outra', $1, '{}', '{}') returning id`,
    [plano],
  )).id;
  await semearEmpresa(pyx);
  await semearEmpresa(outra);

  for (const nome of ["ana", "bia", "caio", "davi"]) await criarUsuario(nome);
  await vincular("adminPyx", pyx, "ana", "administrador");
  await vincular("vendedorPyx", pyx, "bia", "vendedor");
  await vincular("adminOutra", outra, "caio", "administrador");
  await vincular("biaNaOutra", outra, "bia", "administrador");

  for (const empresa of [pyx, outra]) {
    await b.sql.query(
      `insert into convites (empresa_id, email, perfil, token, expira_em)
       values ($1, $2, 'vendedor', $3, now() + interval '7 days')`,
      [empresa, `convidado${empresa}@exemplo.test`, `token-${empresa}`],
    );
    await b.sql.query(
      "insert into auditoria (empresa_id, perfil, acao, entidade) values ($1, 'administrador', 'criou', 'lead')",
      [empresa],
    );
  }
});

afterAll(async () => {
  await b?.destruir();
});

const adminPyx = () => ({ empresa: pyx, membro: membro.adminPyx, perfil: "administrador" });

describe("tabelas de negócio", () => {
  it.each(LEITURA)("%s: administrador só enxerga a própria empresa", async (t) => {
    const n = await comoApp(adminPyx(), (c) =>
      c.query(`select count(*)::int n, count(*) filter (where empresa_id <> $1)::int fora from ${t}`, [pyx]),
    );
    expect(n.rows[0]).toEqual({ n: 1, fora: 0 });
  });

  it.each(NEGOCIO)("%s: contexto de sistema enxerga só a própria empresa", async (t) => {
    const n = await comoApp({ empresa: outra, perfil: "sistema" }, (c) =>
      c.query(`select count(*)::int n, count(*) filter (where empresa_id <> $1)::int fora from ${t}`, [outra]),
    );
    expect(n.rows[0]).toEqual({ n: 1, fora: 0 });
  });

  it.each(LEITURA)("%s: sem contexto nenhuma linha aparece", async (t) => {
    const n = await comoApp({}, (c) => c.query(`select count(*)::int n from ${t}`));
    expect(n.rows[0].n).toBe(0);
  });

  it.each(LEITURA)("%s: empresa sem perfil não lê", async (t) => {
    const n = await comoApp({ empresa: pyx }, (c) => c.query(`select count(*)::int n from ${t}`));
    expect(n.rows[0].n).toBe(0);
  });

  it.each(LEITURA)("%s: gerador e cliente não leem", async (t) => {
    for (const perfil of ["gerador", "cliente"]) {
      const n = await comoApp({ empresa: pyx, membro: membro.vendedorPyx, perfil }, (c) =>
        c.query(`select count(*)::int n from ${t}`),
      );
      expect(n.rows[0].n, perfil).toBe(0);
    }
  });

  // Mudança consciente da 0006: nas tabelas da carteira o vendedor lê o que é dele
  // (casos em carteira.test.ts); nas demais continua sem ler nada.
  it.each(SEM_LEITURA_DO_VENDEDOR)("%s: vendedor não lê", async (t) => {
    const n = await comoApp({ empresa: pyx, membro: membro.vendedorPyx, perfil: "vendedor" }, (c) =>
      c.query(`select count(*)::int n from ${t}`),
    );
    expect(n.rows[0].n).toBe(0);
  });

  it.each(TODAS)("%s: vendedor não inclui", async (t) => {
    await expect(
      comoApp({ empresa: pyx, membro: membro.vendedorPyx, perfil: "vendedor" }, (c) =>
        c.query(insercao(t, pyx, pais[pyx])),
      ),
    ).rejects.toThrow(ERRO_POLITICA);
  });

  it.each(TODAS)("%s: não altera nem apaga linha de outra empresa", async (t) => {
    const r = await comoApp(adminPyx(), async (c) => {
      const alterou = await c.query(`update ${t} set empresa_id = empresa_id where empresa_id = $1`, [outra]);
      const apagou = await c.query(`delete from ${t} where empresa_id = $1`, [outra]);
      return [alterou.rowCount, apagou.rowCount];
    });
    expect(r).toEqual([0, 0]);
    const ainda = await um<{ n: number }>(`select count(*)::int n from ${t} where empresa_id = $1`, [outra]);
    expect(ainda.n).toBe(1);
  });

  it.each(TODAS)("%s: não move linha própria para outra empresa", async (t) => {
    await expect(
      comoApp(adminPyx(), (c) => c.query(`update ${t} set empresa_id = $1 where empresa_id = $2`, [outra, pyx])),
    ).rejects.toThrow(ERRO_POLITICA);
  });

  it.each(TODAS)("%s: não inclui linha com empresa_id de outra empresa", async (t) => {
    await expect(
      comoApp(adminPyx(), (c) => c.query(insercao(t, outra, pais[outra]))),
    ).rejects.toThrow(ERRO_POLITICA);
  });

  it.each(TODAS)("%s: administrador inclui, altera e apaga na própria empresa", async (t) => {
    const r = await comoApp(adminPyx(), async (c) => {
      const nova = await c.query(insercao(t, pyx, pais[pyx]));
      const id = nova.rows[0].id;
      const alterou = await c.query(`update ${t} set empresa_id = empresa_id where id = $1`, [id]);
      const apagou = await c.query(`delete from ${t} where id = $1`, [id]);
      return [nova.rowCount, alterou.rowCount, apagou.rowCount];
    });
    expect(r).toEqual([1, 1, 1]);
  });

  it.each(TODAS)("%s: com app.somente_leitura = 1 lê mas não grava", async (t) => {
    const ctx = { ...adminPyx(), somenteLeitura: "1" };
    const lidas = await comoApp(ctx, (c) => c.query(`select count(*)::int n from ${t}`));
    expect(lidas.rows[0].n).toBe(1);
    const r = await comoApp(ctx, async (c) => {
      const alterou = await c.query(`update ${t} set empresa_id = empresa_id`);
      const apagou = await c.query(`delete from ${t}`);
      return [alterou.rowCount, apagou.rowCount];
    });
    expect(r).toEqual([0, 0]);
    await expect(comoApp(ctx, (c) => c.query(insercao(t, pyx, pais[pyx])))).rejects.toThrow(ERRO_POLITICA);
    const grava = await comoApp({ ...ctx, somenteLeitura: "0" }, (c) => c.query(insercao(t, pyx, pais[pyx])));
    expect(grava.rowCount).toBe(1);
  });

  it.each(TODAS)("%s: inclusão sem empresa_id usa a empresa do contexto", async (t) => {
    const ctx = ehCadastro(t)
      ? { empresa: outra, membro: membro.adminOutra, perfil: "administrador" }
      : { empresa: outra, perfil: "sistema" };
    const r = await comoApp(ctx, (c) => c.query(insercao(t, null, pais[outra])));
    expect(r.rows[0].empresa_id).toBe(outra);
  });

  it("toda tabela com coluna empresa_id tem segurança por linha ligada e ao menos uma política", async () => {
    const r = await b.sql.query(`
      select c.relname from pg_class c join pg_attribute a on a.attrelid = c.oid
      where a.attname = 'empresa_id' and c.relkind = 'r' and c.relnamespace = 'public'::regnamespace
        and (not c.relrowsecurity or not exists (select 1 from pg_policy p where p.polrelid = c.oid))`);
    expect(r.rows).toEqual([]);
  });

  it("segurança por linha ligada e não forçada em todas as tabelas de negócio e de identidade", async () => {
    const r = await b.sql.query(
      `select relname, relrowsecurity, relforcerowsecurity from pg_class
       where relnamespace = 'public'::regnamespace and relkind = 'r' and relname = any($1) order by relname`,
      [[...LEITURA, ...IDENTIDADE, "distribuidoras"]],
    );
    expect(r.rows).toHaveLength(LEITURA.length + IDENTIDADE.length + 1);
    for (const linha of r.rows) {
      expect(linha, linha.relname).toMatchObject({ relrowsecurity: true, relforcerowsecurity: false });
    }
  });

  it("nada é concedido a PUBLIC nem aos papéis na tabela de migrações", async () => {
    const r = await b.sql.query(`
      select table_name, grantee, privilege_type from information_schema.role_table_grants
      where table_schema = 'public'
        and (grantee = 'PUBLIC' or (table_name = 'migracoes_aplicadas' and grantee in ('app_pyx', 'plataforma_pyx')))`);
    expect(r.rows).toEqual([]);

    const app = await b.sql.query(`
      select 'esquema' objeto from pg_namespace n, aclexplode(n.nspacl) a
        where n.nspname = 'app' and a.grantee = 0
      union all
      select p.proname from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
        where p.pronamespace = 'app'::regnamespace and a.grantee = 0`);
    expect(app.rows).toEqual([]);
  });

  it("linha filha não aceita pai de outra empresa", async () => {
    const o = pais[outra];
    const casos = [
      ["insert into activities (empresa_id, lead_id, content) values ($1, $2, 'x')", o.lead],
      ["insert into follow_up_tasks (empresa_id, lead_id, title, due_at) values ($1, $2, 'x', now())", o.lead],
      ["insert into lead_documents (empresa_id, lead_id, mime_type, content) values ($1, $2, 'x', '\\x00')", o.lead],
      ["insert into conversations (empresa_id, lead_id, channel, contact_key) values ($1, $2, 'site', 'k-filha')", o.lead],
      ["insert into messages (empresa_id, conversation_id, direction, body) values ($1, $2, 'entrada', 'x')", o.conversa],
      ["insert into contacts (empresa_id, campaign_id, name, phone) values ($1, $2, 'x', '+5581000000001')", o.campanha],
      ["insert into contacts (empresa_id, lead_id, name, phone) values ($1, $2, 'x', '+5581000000002')", o.lead],
    ] as const;
    for (const [sql, pai] of casos) {
      await b.sql.query("begin");
      try {
        await expect(b.sql.query(sql, [pyx, pai]), sql).rejects.toThrow(/foreign key/);
      } finally {
        await b.sql.query("rollback");
      }
    }
    await expect(
      comoApp({ empresa: pyx, perfil: "sistema" }, (c) =>
        c.query("insert into activities (lead_id, content) values ($1, 'x')", [o.lead]),
      ),
    ).rejects.toThrow(/foreign key/);
  });

  it("administrador não move linha filha para pai de outra empresa", async () => {
    const o = pais[outra];
    for (const [sql, pai] of [
      ["update activities set lead_id = $1", o.lead],
      ["update follow_up_tasks set lead_id = $1", o.lead],
      ["update lead_documents set lead_id = $1", o.lead],
      ["update conversations set lead_id = $1", o.lead],
      ["update messages set conversation_id = $1", o.conversa],
      ["update contacts set campaign_id = $1", o.campanha],
      ["update contacts set lead_id = $1", o.lead],
    ] as const) {
      await expect(comoApp(adminPyx(), (c) => c.query(sql, [pai])), sql).rejects.toThrow(/foreign key/);
    }
  });

  it("pai não muda de empresa deixando filhas para trás", async () => {
    await b.sql.query("begin");
    try {
      await expect(
        b.sql.query("update leads set empresa_id = $1 where id = $2", [outra, pais[pyx].lead]),
      ).rejects.toThrow(/foreign key/);
    } finally {
      await b.sql.query("rollback");
    }
  });

  it("telefone de lead pode repetir em empresas diferentes e não na mesma", async () => {
    const fone = telefone();
    await b.sql.query("begin");
    try {
      await b.sql.query("insert into leads (empresa_id, name, phone) values ($1, 'A', $2)", [pyx, fone]);
      await expect(
        b.sql.query("insert into leads (empresa_id, name, phone) values ($1, 'B', $2)", [outra, fone]),
        "enquanto o índice antigo existe (até a contração)",
      ).rejects.toThrow(/leads_phone/);
    } finally {
      await b.sql.query("rollback");
    }

    await b.sql.query("begin");
    try {
      await b.sql.query("drop index leads_phone");
      await b.sql.query("insert into leads (empresa_id, name, phone) values ($1, 'A', $2)", [pyx, fone]);
      await b.sql.query("insert into leads (empresa_id, name, phone) values ($1, 'B', $2)", [outra, fone]);
      await expect(
        b.sql.query("insert into leads (empresa_id, name, phone) values ($1, 'C', $2)", [pyx, fone]),
      ).rejects.toThrow(/leads_empresa_id_phone/);
    } finally {
      await b.sql.query("rollback");
    }
  });

  it("conversa e descadastro são únicos por empresa", async () => {
    const r = await b.sql.query(
      `select indexname from pg_indexes where schemaname = 'public'
       and indexname in ('conversations_empresa_id_channel_contact_key', 'opt_outs_empresa_id_phone',
                         'leads_empresa_id_phone', 'leads_phone', 'conversations_channel_contact_key', 'opt_outs_phone')
       order by 1`,
    );
    expect(r.rows.map((x) => x.indexname)).toEqual([
      "conversations_channel_contact_key",
      "conversations_empresa_id_channel_contact_key",
      "leads_empresa_id_phone",
      "leads_phone",
      "opt_outs_empresa_id_phone",
      "opt_outs_phone",
    ]);
  });
});

describe("avisos", () => {
  it("o administrador resolve o aviso da própria empresa e só isso", async () => {
    const r = await comoApp(adminPyx(), async (c) => {
      const resolveu = await c.query(
        "update avisos set resolvido_em = now(), resolvido_por_membro_id = $1 where empresa_id = $2",
        [membro.adminPyx, pyx],
      );
      const alheio = await c.query("update avisos set resolvido_em = now() where empresa_id = $1", [outra]);
      return [resolveu.rowCount, alheio.rowCount];
    });
    expect(r).toEqual([1, 0]);
    await expect(
      comoApp(adminPyx(), (c) => c.query("update avisos set tipo = 'x'")),
    ).rejects.toThrow(ERRO_PERMISSAO);
    const lido = await comoApp({ ...adminPyx(), somenteLeitura: "1" }, (c) =>
      c.query("update avisos set resolvido_em = now()"),
    );
    expect(lido.rowCount).toBe(0);
  });

  it("ninguém inclui nem apaga avisos direto; o sistema não lê", async () => {
    const lead = pais[pyx].lead;
    await expect(
      comoApp(adminPyx(), (c) => c.query("insert into avisos (tipo, lead_id) values ('x', $1)", [lead])),
    ).rejects.toThrow(ERRO_PERMISSAO);
    await expect(comoApp(adminPyx(), (c) => c.query("delete from avisos"))).rejects.toThrow(ERRO_PERMISSAO);
    const n = await comoApp({ empresa: pyx, perfil: "sistema" }, (c) => c.query("select count(*)::int n from avisos"));
    expect(n.rows[0].n).toBe(0);
  });
});

describe("funções de contexto", () => {
  it("configurações ausentes ou vazias valem nulo, sem erro", async () => {
    const sql = "select app.empresa_id() e, app.membro_id() m, app.perfil() p, app.pode_gravar() g";
    expect((await comoApp({}, (c) => c.query(sql))).rows[0]).toEqual({ e: null, m: null, p: null, g: true });
    const vazias = { empresa: "", membro: "", perfil: "", somenteLeitura: "" };
    expect((await comoApp(vazias, (c) => c.query(sql))).rows[0]).toEqual({ e: null, m: null, p: null, g: true });
    const cheias = { empresa: pyx, membro: 7, perfil: "vendedor", somenteLeitura: "1" };
    expect((await comoApp(cheias, (c) => c.query(sql))).rows[0]).toEqual({ e: pyx, m: 7, p: "vendedor", g: false });
    expect((await comoApp({ somenteLeitura: "0" }, (c) => c.query(sql))).rows[0].g).toBe(true);
  });

  it("o contexto vale só dentro da transação", async () => {
    await comoApp(adminPyx(), async () => {});
    const r = await um("select app.empresa_id() e, app.perfil() p");
    expect(r).toEqual({ e: null, p: null });
  });

  it("empresa padrão é a PYX", async () => {
    expect((await um<{ e: number }>("select app.empresa_padrao() e")).e).toBe(pyx);
  });
});

describe("empresas", () => {
  it("empresas: cada um lê só a própria; administrador altera marca mas não situacao nem plano_id", async () => {
    for (const [empresa, perfil] of [[pyx, "vendedor"], [outra, "cliente"], [pyx, "administrador"]] as const) {
      const r = await comoApp({ empresa, perfil }, (c) => c.query("select id from empresas"));
      expect(r.rows).toEqual([{ id: empresa }]);
    }
    const nada = await comoApp({}, (c) => c.query("select id from empresas"));
    expect(nada.rows).toEqual([]);

    const marca = await comoApp(adminPyx(), (c) =>
      c.query(`update empresas set marca = marca || '{"corPrimaria":"#000000"}', configuracoes = configuracoes,
               atualizado_em = now()`),
    );
    expect(marca.rowCount).toBe(1);

    for (const coluna of [
      "situacao = 'suspensa'",
      "plano_id = plano_id",
      "assinatura_vence_em = now()",
      "slug = 'x'",
      "nome = 'x'",
      "dominio = 'x.exemplo.test'",
    ]) {
      await expect(
        comoApp(adminPyx(), (c) => c.query(`update empresas set ${coluna} where id = $1`, [pyx])),
        coluna,
      ).rejects.toThrow(ERRO_PERMISSAO);
    }

    const vendedor = await comoApp({ empresa: pyx, perfil: "vendedor" }, (c) =>
      c.query("update empresas set marca = '{}'"),
    );
    expect(vendedor.rowCount).toBe(0);
    const leitura = await comoApp({ ...adminPyx(), somenteLeitura: "1" }, (c) =>
      c.query("update empresas set marca = '{}'"),
    );
    expect(leitura.rowCount).toBe(0);
    const alheia = await comoApp(adminPyx(), (c) =>
      c.query("update empresas set marca = '{}' where id = $1", [outra]),
    );
    expect(alheia.rowCount).toBe(0);

    await expect(
      comoApp(adminPyx(), (c) =>
        c.query("insert into empresas (nome, slug, plano_id, marca, configuracoes) values ('x','x',1,'{}','{}')"),
      ),
    ).rejects.toThrow(ERRO_PERMISSAO);
    await expect(comoApp(adminPyx(), (c) => c.query("delete from empresas"))).rejects.toThrow(ERRO_PERMISSAO);
  });

  it("dados iniciais da PYX", async () => {
    const r = await um(
      `select e.nome, e.situacao, e.marca, e.configuracoes, e.assinatura_vence_em, p.nome plano,
              p.limite_usuarios, p.limite_clientes, p.limite_mensagens_mes
       from empresas e join planos p on p.id = e.plano_id where e.slug = 'pyx'`,
    );
    expect(r).toEqual({
      nome: "PYX Energia",
      situacao: "ativa",
      assinatura_vence_em: null,
      plano: "Interno",
      limite_usuarios: null,
      limite_clientes: null,
      limite_mensagens_mes: null,
      marca: {
        nomeExibicao: "PYX Energia",
        corPrimaria: "#0E2A22",
        corFundo: "#F6F4EC",
        corDestaque: "#F2A93B",
        feitoComPyx: false,
      },
      configuracoes: {
        estadosAtendidos: ["PE", "CE", "BA", "RN", "AL", "PI", "PA", "GO"],
        diasLeadParado: 3,
        origensLead: ["anúncio", "site", "vendedor", "indicação", "WhatsApp", "campanha"],
        motivosPerda: [
          "Sem resposta",
          "Preço",
          "Fechou com outra empresa",
          "Fora da área atendida",
          "Conta abaixo do mínimo",
          "Outro",
        ],
        validadeConviteDias: 7,
      },
    });
  });
});

describe("planos", () => {
  it("cada empresa lê só o próprio plano e ninguém grava", async () => {
    const p = await comoApp({ empresa: pyx, perfil: "vendedor" }, (c) => c.query("select nome from planos"));
    expect(p.rows).toEqual([{ nome: "Interno" }]);
    const o = await comoApp({ empresa: outra, perfil: "administrador" }, (c) => c.query("select nome from planos"));
    expect(o.rows).toEqual([{ nome: "Básico" }]);
    const nada = await comoApp({}, (c) => c.query("select nome from planos"));
    expect(nada.rows).toEqual([]);
    for (const sql of [
      "insert into planos (nome) values ('x')",
      "update planos set limite_usuarios = 1",
      "delete from planos",
    ]) {
      await expect(comoApp(adminPyx(), (c) => c.query(sql)), sql).rejects.toThrow(ERRO_PERMISSAO);
    }
  });
});

describe("membros e convites", () => {
  it("administrador lê os da própria empresa; os demais só o próprio vínculo", async () => {
    const admin = await comoApp(adminPyx(), (c) => c.query("select id from membros order by id"));
    expect(admin.rows.map((r) => r.id)).toEqual([membro.adminPyx, membro.vendedorPyx]);

    const vendedor = await comoApp({ empresa: pyx, membro: membro.vendedorPyx, perfil: "vendedor" }, (c) =>
      c.query("select id from membros"),
    );
    expect(vendedor.rows.map((r) => r.id)).toEqual([membro.vendedorPyx]);

    const vinculoDeOutraEmpresa = await comoApp(
      { empresa: pyx, membro: membro.adminOutra, perfil: "vendedor" },
      (c) => c.query("select id from membros"),
    );
    expect(vinculoDeOutraEmpresa.rows).toEqual([]);

    const semContexto = await comoApp({}, (c) => c.query("select id from membros"));
    expect(semContexto.rows).toEqual([]);
  });

  it("convites: só administrador lê, da própria empresa", async () => {
    const admin = await comoApp(adminPyx(), (c) => c.query("select empresa_id from convites"));
    expect(admin.rows).toEqual([{ empresa_id: pyx }]);
    const vendedor = await comoApp({ empresa: pyx, membro: membro.vendedorPyx, perfil: "vendedor" }, (c) =>
      c.query("select empresa_id from convites"),
    );
    expect(vendedor.rows).toEqual([]);
  });

  it("convites: administrador grava só na própria empresa e só fora do modo leitura", async () => {
    const novoConvite = (empresa: number) =>
      `insert into convites (empresa_id, email, perfil, token, expira_em)
       values (${empresa}, 'novo@exemplo.test', 'vendedor', 'tok-${empresa}-${++sequencia}', now())`;

    expect((await comoApp(adminPyx(), (c) => c.query(novoConvite(pyx)))).rowCount).toBe(1);
    await expect(
      comoApp({ empresa: pyx, membro: membro.vendedorPyx, perfil: "vendedor" }, (c) => c.query(novoConvite(pyx))),
    ).rejects.toThrow(ERRO_POLITICA);
    await expect(
      comoApp({ ...adminPyx(), somenteLeitura: "1" }, (c) => c.query(novoConvite(pyx))),
    ).rejects.toThrow(ERRO_POLITICA);
    await expect(comoApp(adminPyx(), (c) => c.query(novoConvite(outra)))).rejects.toThrow(ERRO_POLITICA);

    const r = await comoApp(adminPyx(), async (c) => {
      const a = await c.query("update convites set revogado_em = now() where empresa_id = $1", [outra]);
      const d = await c.query("delete from convites where empresa_id = $1", [outra]);
      return [a.rowCount, d.rowCount];
    });
    expect(r).toEqual([0, 0]);
    await expect(
      comoApp(adminPyx(), (c) => c.query("update convites set empresa_id = $1 where empresa_id = $2", [outra, pyx])),
    ).rejects.toThrow(ERRO_POLITICA);
    const vendedor = await comoApp({ empresa: pyx, membro: membro.vendedorPyx, perfil: "vendedor" }, (c) =>
      c.query("update convites set revogado_em = now()"),
    );
    expect(vendedor.rowCount).toBe(0);
  });

  it("membros: app_pyx não cria nem apaga vínculo, nem troca usuário ou empresa", async () => {
    for (const sql of [
      `insert into membros (empresa_id, usuario_id, perfil) values (${pyx}, ${usuario.caio}, 'cliente')`,
      `insert into membros (empresa_id, usuario_id, perfil) values (${pyx}, ${usuario.davi}, 'vendedor')`,
      `delete from membros where id = ${membro.vendedorPyx}`,
      `update membros set usuario_id = ${usuario.caio} where id = ${membro.vendedorPyx}`,
      `update membros set empresa_id = ${outra} where id = ${membro.vendedorPyx}`,
    ]) {
      await expect(comoApp(adminPyx(), (c) => c.query(sql)), sql).rejects.toThrow(ERRO_PERMISSAO);
    }
  });

  it("membros: administrador altera perfil e ativo só da própria empresa", async () => {
    const proprio = await comoApp(adminPyx(), (c) =>
      c.query("update membros set perfil = 'gerador', ativo = false where id = $1", [membro.vendedorPyx]),
    );
    expect(proprio.rowCount).toBe(1);
    const alheio = await comoApp(adminPyx(), (c) =>
      c.query("update membros set perfil = 'cliente', ativo = false where id = $1", [membro.adminOutra]),
    );
    expect(alheio.rowCount).toBe(0);
    const vendedor = await comoApp({ empresa: pyx, membro: membro.vendedorPyx, perfil: "vendedor" }, (c) =>
      c.query("update membros set perfil = 'administrador' where id = $1", [membro.vendedorPyx]),
    );
    expect(vendedor.rowCount).toBe(0);
    const leitura = await comoApp({ ...adminPyx(), somenteLeitura: "1" }, (c) =>
      c.query("update membros set ativo = false where id = $1", [membro.vendedorPyx]),
    );
    expect(leitura.rowCount).toBe(0);
  });

  it("membros: administrador não alcança usuário de outra empresa por vínculo forjado", async () => {
    const vistos = await comoApp(adminPyx(), async (c) => {
      for (const sql of [
        `insert into membros (empresa_id, usuario_id, perfil) values (${pyx}, ${usuario.caio}, 'cliente')`,
        `update membros set usuario_id = ${usuario.caio} where id = ${membro.vendedorPyx}`,
      ]) {
        await c.query("savepoint tentativa");
        await c
          .query(sql)
          .then(() => c.query("release savepoint tentativa"))
          .catch(() => c.query("rollback to savepoint tentativa"));
      }
      return (await c.query("select nome, email, clerk_user_id from usuarios order by nome")).rows;
    });
    expect(vistos.map((r) => r.nome)).toEqual(["ana", "bia"]);
  });

  it("membros: plataforma_pyx ainda cria vínculo", async () => {
    const r = await comoPlataforma((c) =>
      c.query("insert into membros (empresa_id, usuario_id, perfil) values ($1, $2, 'cliente')", [pyx, usuario.caio]),
    );
    expect(r.rowCount).toBe(1);
  });
});

describe("usuarios", () => {
  it("administrador lê os membros da própria empresa; cada um lê a própria linha", async () => {
    const admin = await comoApp(adminPyx(), (c) => c.query("select nome from usuarios order by nome"));
    expect(admin.rows.map((r) => r.nome)).toEqual(["ana", "bia"]);

    const vendedor = await comoApp({ empresa: pyx, membro: membro.vendedorPyx, perfil: "vendedor" }, (c) =>
      c.query("select nome from usuarios"),
    );
    expect(vendedor.rows.map((r) => r.nome)).toEqual(["bia"]);

    const adminOutra = await comoApp({ empresa: outra, membro: membro.adminOutra, perfil: "administrador" }, (c) =>
      c.query("select nome from usuarios order by nome"),
    );
    expect(adminOutra.rows.map((r) => r.nome)).toEqual(["bia", "caio"]);

    const semContexto = await comoApp({}, (c) => c.query("select nome from usuarios"));
    expect(semContexto.rows).toEqual([]);
  });

  it("app_pyx não grava usuarios", async () => {
    for (const sql of [
      "insert into usuarios (clerk_user_id, email) values ('user_x', 'x@exemplo.test')",
      "update usuarios set super_admin = true",
      "delete from usuarios",
    ]) {
      await expect(comoApp(adminPyx(), (c) => c.query(sql)), sql).rejects.toThrow(ERRO_PERMISSAO);
    }
  });
});

describe("auditoria", () => {
  it("auditoria: inclui, não altera, não apaga; só administrador lê", async () => {
    const incluir = (empresa: number, perfil: string, usuarioId: number | null, membroId: number | null) =>
      `insert into auditoria (empresa_id, usuario_id, membro_id, perfil, acao, entidade)
       values (${empresa}, ${usuarioId ?? "null"}, ${membroId ?? "null"}, '${perfil}', 'editou', 'lead')`;
    const vendedorPyx = { empresa: pyx, usuario: usuario.bia, membro: membro.vendedorPyx, perfil: "vendedor" };
    const comoVendedor = (empresa: number) => incluir(empresa, "vendedor", usuario.bia!, membro.vendedorPyx!);
    expect((await comoApp(vendedorPyx, (c) => c.query(comoVendedor(pyx)))).rowCount).toBe(1);
    expect(
      (await comoApp({ empresa: pyx, perfil: "sistema" }, (c) => c.query(incluir(pyx, "sistema", null, null)))).rowCount,
    ).toBe(1);
    const admin = { ...adminPyx(), usuario: usuario.ana };
    await expect(
      comoApp(admin, (c) => c.query(incluir(outra, "administrador", usuario.ana!, membro.adminPyx!))),
    ).rejects.toThrow(ERRO_POLITICA);
    await expect(comoApp({}, (c) => c.query(comoVendedor(pyx)))).rejects.toThrow(ERRO_POLITICA);
    for (const forjado of [
      incluir(pyx, "administrador", usuario.bia!, membro.vendedorPyx!),
      incluir(pyx, "vendedor", usuario.ana!, membro.vendedorPyx!),
      incluir(pyx, "vendedor", usuario.bia!, membro.adminPyx!),
      incluir(pyx, "vendedor", null, null),
    ]) {
      await expect(comoApp(vendedorPyx, (c) => c.query(forjado)), forjado).rejects.toThrow(ERRO_POLITICA);
    }
    await expect(
      comoApp({ empresa: pyx, perfil: "sistema" }, (c) => c.query(comoVendedor(pyx))),
    ).rejects.toThrow(ERRO_POLITICA);

    await expect(comoApp(adminPyx(), (c) => c.query("update auditoria set acao = 'x'"))).rejects.toThrow(
      ERRO_PERMISSAO,
    );
    await expect(comoApp(adminPyx(), (c) => c.query("delete from auditoria"))).rejects.toThrow(ERRO_PERMISSAO);

    const lidas = await comoApp(adminPyx(), (c) => c.query("select empresa_id from auditoria"));
    expect(lidas.rows).toEqual([{ empresa_id: pyx }]);
    const vendedor = await comoApp(vendedorPyx, (c) => c.query("select count(*)::int n from auditoria"));
    expect(vendedor.rows[0].n).toBe(0);
  });
});

describe("plataforma_pyx", () => {
  it("plataforma_pyx não lê leads nem mensagens", async () => {
    for (const t of LEITURA) {
      await expect(comoPlataforma((c) => c.query(`select count(*) from ${t}`)), t).rejects.toThrow(ERRO_PERMISSAO);
    }
    for (const t of TODAS) {
      await expect(comoPlataforma((c) => c.query(insercao(t, pyx, pais[pyx]))), t).rejects.toThrow(
        ERRO_PERMISSAO,
      );
    }
  });

  it("plataforma_pyx administra planos, empresas, usuarios, membros e convites", async () => {
    const r = await comoPlataforma(async (c) => {
      const contagens: Record<string, number> = {};
      for (const t of ["planos", "empresas", "usuarios", "membros", "convites"]) {
        contagens[t] = (await c.query(`select count(*)::int n from ${t}`)).rows[0].n;
      }
      const plano = (await c.query("insert into planos (nome) values ('Novo') returning id")).rows[0].id;
      const empresa = (
        await c.query(
          `insert into empresas (nome, slug, plano_id, marca, configuracoes)
           values ('Nova', 'nova', $1, '{}', '{}') returning id`,
          [plano],
        )
      ).rows[0].id;
      await c.query("update empresas set situacao = 'suspensa', assinatura_vence_em = now() where id = $1", [outra]);
      const u = (
        await c.query("insert into usuarios (clerk_user_id, email) values ('user_nova', 'nova@exemplo.test') returning id")
      ).rows[0].id;
      await c.query("insert into membros (empresa_id, usuario_id, perfil) values ($1, $2, 'administrador')", [
        empresa,
        u,
      ]);
      await c.query(
        `insert into convites (empresa_id, email, perfil, token, expira_em)
         values ($1, 'c@exemplo.test', 'vendedor', 'tok-plataforma', now())`,
        [empresa],
      );
      await c.query("update convites set revogado_em = now() where token = 'tok-plataforma'");
      await c.query("insert into auditoria (perfil, acao, entidade) values ('plataforma', 'criou', 'empresa')");
      return contagens;
    });
    expect(r).toEqual({ planos: 2, empresas: 2, usuarios: 4, membros: 4, convites: 2 });
  });

  it("plataforma_pyx só inclui em auditoria", async () => {
    for (const sql of ["select count(*) from auditoria", "update auditoria set acao = 'x'", "delete from auditoria"]) {
      await expect(comoPlataforma((c) => c.query(sql)), sql).rejects.toThrow(ERRO_PERMISSAO);
    }
  });

  it("plataforma_pyx executa app.uso_da_empresa", async () => {
    const r = await comoPlataforma((c) => c.query("select * from app.uso_da_empresa($1)", [pyx]));
    expect(r.rows).toEqual([{ usuarios: 2, leads: 1, clientes: 1 }]);
  });

  it("app_pyx não executa app.uso_da_empresa", async () => {
    await expect(
      comoApp(adminPyx(), (c) => c.query("select * from app.uso_da_empresa($1)", [pyx])),
    ).rejects.toThrow(ERRO_PERMISSAO);
  });
});
