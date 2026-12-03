// Um banco no formato de `0000_base` (o de produção hoje, sem `migracoes_aplicadas`) com dados
// representativos, para as ferramentas de conferência e cópia. Os valores abaixo são os "dados
// pessoais" do teste: nenhuma saída das ferramentas pode conter nenhum deles.
import { criarBancoDeTeste, type BancoDeTeste } from "./banco";

export const DADOS_SENSIVEIS = {
  nomeAna: "Ana Cristina Albuquerque Teste",
  telefoneAna: "+5581987654321",
  documentoAna: "987.654.321-00",
  emailAna: "ana.albuquerque@exemplo.test",
  empresaAna: "Mercearia Boa Vista Ltda",
  nomeBia: "Beatriz Carvalho Sigilosa",
  telefoneBia: "+5581912345678",
  mensagem: "Quero saber o preço da energia solar na minha casa de Olinda",
  campanha: "Campanha Clientes Reservados de Recife",
  modelo: "Olá {{nome}}, temos uma oferta reservada para você",
  telefoneOptOut: "+5581955550000",
  origemSecreta: "origem-secreta-do-parceiro-xyz",
} as const;

export const VALORES_SENSIVEIS: string[] = Object.values(DADOS_SENSIVEIS);

/** Pedaços longos e distintivos dos valores acima (nunca fragmentos curtos de dígitos). */
export const PEDACOS_SENSIVEIS = [
  "Albuquerque",
  "Boa Vista",
  "Carvalho Sigilosa",
  "987654321",
  "912345678",
  "955550000",
  "energia solar na minha casa",
  "Clientes Reservados",
  "oferta reservada",
  "origem-secreta",
  "exemplo.test",
];

export async function criarBancoAntigo(): Promise<BancoDeTeste> {
  const b = await criarBancoDeTeste({ ate: "0000_base" });
  const q = (sql: string, v: unknown[] = []) => b.sql.query(sql, v);
  const d = DADOS_SENSIVEIS;

  const ana = (
    await q(
      `insert into leads (name, phone, cpf_cnpj, company, stage, source, notes)
       values ($1, $2, $3, $4, 'proposta', 'calculator | utm_source=google', $5) returning id`,
      [d.nomeAna, d.telefoneAna, d.documentoAna, d.empresaAna, `Contato: ${d.emailAna}`],
    )
  ).rows[0].id;
  await q("insert into leads (name, phone, stage, source) values ($1, $2, 'novo', 'chat-site')", [
    d.nomeBia,
    d.telefoneBia,
  ]);
  await q("insert into leads (name, phone, stage, source) values ('Carlos Reservado', '+5581933330000', 'ganho', $1)", [
    d.origemSecreta,
  ]);
  await q("insert into activities (lead_id, content) values ($1, 'Ligou')", [ana]);
  await q("insert into follow_up_tasks (lead_id, title, due_at) values ($1, 'Retornar', now())", [ana]);
  await q("insert into lead_documents (lead_id, mime_type, content) values ($1, 'image/jpeg', '\\xffd8')", [ana]);
  const conversa = (
    await q(
      "insert into conversations (lead_id, channel, contact_key) values ($1, 'whatsapp', $2) returning id",
      [ana, d.telefoneAna],
    )
  ).rows[0].id;
  await q("insert into messages (conversation_id, direction, body) values ($1, 'entrada', $2)", [
    conversa,
    d.mensagem,
  ]);
  const campanha = (
    await q("insert into campaigns (name, message_template) values ($1, $2) returning id", [d.campanha, d.modelo])
  ).rows[0].id;
  await q("insert into contacts (campaign_id, lead_id, name, phone) values ($1, $2, $3, $4)", [
    campanha,
    ana,
    d.nomeAna,
    d.telefoneAna,
  ]);
  await q("insert into opt_outs (phone, reason) values ($1, 'Pediu')", [d.telefoneOptOut]);

  // Produção ainda não tem o histórico de migrações.
  await q("drop table public.migracoes_aplicadas");
  return b;
}

/** Linhas por tabela e catálogo de `public` e `app`, e a lista de esquemas, para provar que nada mudou. */
export async function fotografiaDoBanco(b: BancoDeTeste): Promise<unknown> {
  const tabelas = (
    await b.sql.query(
      "select tablename from pg_tables where schemaname = 'public' order by 1",
    )
  ).rows.map((r) => r.tablename as string);
  const contagens: Record<string, number> = {};
  for (const t of tabelas) {
    contagens[t] = (await b.sql.query(`select count(*)::int n from public."${t}"`)).rows[0].n;
  }
  const catalogo = (
    await b.sql.query(
      `select c.relname, c.relkind, a.attname, format_type(a.atttypid, a.atttypmod) tipo, a.attnotnull
         from pg_class c join pg_namespace n on n.oid = c.relnamespace
         left join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
        where n.nspname in ('public', 'app')
        order by 1, 3`,
    )
  ).rows;
  const esquemas = (await b.sql.query("select nspname from pg_namespace order by 1")).rows;
  return { contagens, catalogo, esquemas };
}
