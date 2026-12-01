import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { aplicarMigracoes } from "../src/migrar";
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
];

let b: BancoDeTeste;
let pyx: number;
let leadComFilhas: number;

beforeAll(async () => {
  b = await criarBancoDeTeste({ ate: "0000_base" });
  const q = (sql: string, v: unknown[] = []) => b.sql.query(sql, v);

  const l1 = (await q("insert into leads (name, phone, stage) values ('Ana', '+5581900000001', 'proposta') returning id"))
    .rows[0].id;
  await q("insert into leads (name, phone) values ('Bia', '+5581900000002')");
  await q("insert into activities (lead_id, content) values ($1, 'Ligou')", [l1]);
  await q("insert into follow_up_tasks (lead_id, title, due_at) values ($1, 'Retornar', now())", [l1]);
  await q("insert into lead_documents (lead_id, mime_type, content) values ($1, 'image/jpeg', '\\xffd8')", [l1]);
  const conversa = (
    await q("insert into conversations (lead_id, channel, contact_key) values ($1, 'whatsapp', '+5581900000001') returning id", [l1])
  ).rows[0].id;
  await q("insert into messages (conversation_id, direction, body) values ($1, 'entrada', 'Oi')", [conversa]);
  await q("insert into messages (conversation_id, direction, body) values ($1, 'saida', 'Olá!')", [conversa]);
  const campanha = (await q("insert into campaigns (name, message_template) values ('Março', 'Olá {{nome}}') returning id"))
    .rows[0].id;
  await q("insert into contacts (campaign_id, lead_id, name, phone) values ($1, $2, 'Ana', '+5581900000001')", [campanha, l1]);
  await q("insert into opt_outs (phone, reason) values ('+5581900000009', 'Pediu')");
  leadComFilhas = l1;

  await aplicarMigracoes(b.url);
  pyx = (await q("select id from empresas where slug = 'pyx'")).rows[0].id;
});

afterAll(async () => {
  await b?.destruir();
});

describe("migração sobre os dados atuais", () => {
  it("todas as linhas existentes recebem a empresa PYX", async () => {
    const contagens: Record<string, unknown> = {};
    for (const t of NEGOCIO) {
      const r = await b.sql.query(
        `select count(*)::int n, count(*) filter (where empresa_id is distinct from $1)::int fora from ${t}`,
        [pyx],
      );
      contagens[t] = r.rows[0];
    }
    expect(contagens).toEqual({
      leads: { n: 2, fora: 0 },
      activities: { n: 1, fora: 0 },
      follow_up_tasks: { n: 1, fora: 0 },
      lead_documents: { n: 1, fora: 0 },
      conversations: { n: 1, fora: 0 },
      messages: { n: 2, fora: 0 },
      campaigns: { n: 1, fora: 0 },
      contacts: { n: 1, fora: 0 },
      opt_outs: { n: 1, fora: 0 },
    });
  });

  it("aplicar de novo não faz nada", async () => {
    expect(await aplicarMigracoes(b.url)).toEqual([]);
  });

  it("o código atual, como dono e sem contexto, continua funcionando", async () => {
    const q = (sql: string, v: unknown[] = []) => b.sql.query(sql, v);
    const novo = await q("insert into leads(name, phone) values ('Novo','+5581999990000') returning empresa_id");
    expect(novo.rows[0].empresa_id).toBe(pyx);

    const upsert = await q(
      `insert into leads (name, phone) values ('Novo de novo', '+5581999990000')
       on conflict (phone) do update set name = excluded.name returning name, empresa_id`,
    );
    expect(upsert.rows[0]).toEqual({ name: "Novo de novo", empresa_id: pyx });

    await q("insert into opt_outs (phone) values ('+5581900000009') on conflict do nothing");
    await q(
      `insert into conversations (channel, contact_key) values ('whatsapp', '+5581900000001')
       on conflict (channel, contact_key) do nothing`,
    );
    const conversa = await q(
      "insert into conversations (channel, contact_key) values ('site', 'sessao-1') returning id, empresa_id",
    );
    expect(conversa.rows[0].empresa_id).toBe(pyx);
    const msg = await q(
      "insert into messages (conversation_id, direction, body) values ($1, 'entrada', 'x') returning empresa_id",
      [conversa.rows[0].id],
    );
    expect(msg.rows[0].empresa_id).toBe(pyx);

    expect((await q("select count(*)::int n from leads")).rows[0].n).toBe(3);
    expect((await q("select count(*)::int n from messages")).rows[0].n).toBe(3);
  });

  it("apagar lead continua apagando filhas e soltando conversas e contatos", async () => {
    await b.sql.query("delete from leads where id = $1", [leadComFilhas]);
    const r = await b.sql.query(`
      select (select count(*)::int from activities) atividades,
             (select count(*)::int from follow_up_tasks) tarefas,
             (select count(*)::int from lead_documents) documentos,
             (select count(*)::int from conversations where lead_id is null and contact_key = '+5581900000001') conversas_soltas,
             (select count(*)::int from contacts where lead_id is null) contatos_soltos,
             (select count(*)::int from conversations where empresa_id is null) sem_empresa`);
    expect(r.rows[0]).toEqual({
      atividades: 0,
      tarefas: 0,
      documentos: 0,
      conversas_soltas: 1,
      contatos_soltos: 1,
      sem_empresa: 0,
    });
  });

  it("só com as chaves compostas, apagar lead solta conversas e contatos sem tirar a empresa", async () => {
    const q = (sql: string, v: unknown[] = []) => b.sql.query(sql, v);
    await q("begin");
    try {
      await q("alter table conversations drop constraint conversations_lead_id_leads_id_fk");
      await q("alter table contacts drop constraint contacts_lead_id_leads_id_fk");
      const lead = (await q("insert into leads (name, phone) values ('Caio', '+5581900000077') returning id")).rows[0].id;
      await q("insert into conversations (lead_id, channel, contact_key) values ($1, 'site', 'sessao-77')", [lead]);
      await q("insert into contacts (lead_id, name, phone) values ($1, 'Caio', '+5581900000077')", [lead]);
      await q("delete from leads where id = $1", [lead]);
      const r = await q(`
        select (select empresa_id from conversations where contact_key = 'sessao-77' and lead_id is null) conversa,
               (select empresa_id from contacts where phone = '+5581900000077' and lead_id is null) contato`);
      expect(r.rows[0]).toEqual({ conversa: pyx, contato: pyx });
    } finally {
      await q("rollback");
    }
  });

  it("apagar campanha continua apagando os contatos", async () => {
    await b.sql.query("delete from campaigns");
    expect((await b.sql.query("select count(*)::int n from contacts")).rows[0].n).toBe(0);
  });
});
