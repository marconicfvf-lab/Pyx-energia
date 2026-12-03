import { is } from "drizzle-orm";
import { getTableConfig, isPgEnum, PgTable } from "drizzle-orm/pg-core";
import { pool } from "@workspace/db";
import * as schema from "@workspace/db/schema";
import { compareSchema, type SchemaGaps, type SchemaShape } from "./schemaCheck";

/** O que o código usa, lido do próprio esquema do Drizzle. */
export function expectedSchema(): SchemaShape {
  const shape: SchemaShape = { tables: {}, enums: {} };
  for (const value of Object.values(schema)) {
    if (is(value, PgTable)) {
      const config = getTableConfig(value);
      shape.tables[config.name] = config.columns.map((column) => column.name);
    } else if (isPgEnum(value)) {
      shape.enums[value.enumName] = [...value.enumValues];
    }
  }
  return shape;
}

export type SchemaDiagnosis =
  | ({ conexao: true; podeCriar: boolean; donoDeLeads: boolean } & SchemaGaps)
  | { conexao: false; codigo: string };

/**
 * Lê só o catálogo do banco (nomes de tabela, coluna e valores de tipo
 * enumerado), dentro de uma transação somente leitura. Quando a conexão
 * falha, devolve apenas o código do erro: a mensagem do driver pode trazer o
 * endereço do servidor.
 */
export async function diagnoseSchema(): Promise<SchemaDiagnosis> {
  let client;
  try {
    client = await pool.connect();
  } catch (error) {
    return { conexao: false, codigo: errorCode(error) };
  }
  try {
    await client.query("begin transaction read only");
    const columns = await client.query<{ table_name: string; column_name: string }>(
      "select table_name, column_name from information_schema.columns where table_schema = 'public'",
    );
    const enums = await client.query<{ typname: string; enumlabel: string }>(
      `select t.typname, e.enumlabel
         from pg_type t
         join pg_enum e on e.enumtypid = t.oid
         join pg_namespace n on n.oid = t.typnamespace
        where n.nspname = 'public'`,
    );
    // Criar tabela ou tipo pede permissão no esquema; acrescentar coluna pede
    // ser dono da tabela. As duas perguntas só consultam o catálogo.
    const privileges = await client.query<{ pode_criar: boolean; dono_de_leads: boolean | null }>(
      `select has_schema_privilege(current_user, 'public', 'CREATE') as pode_criar,
              (select pg_has_role(current_user, c.relowner, 'USAGE')
                 from pg_class c
                 join pg_namespace n on n.oid = c.relnamespace
                where n.nspname = 'public' and c.relname = 'leads' and c.relkind = 'r') as dono_de_leads`,
    );
    await client.query("rollback");
    const found: SchemaShape = { tables: {}, enums: {} };
    for (const row of columns.rows) {
      (found.tables[row.table_name] ??= []).push(row.column_name);
    }
    for (const row of enums.rows) {
      (found.enums[row.typname] ??= []).push(row.enumlabel);
    }
    return {
      conexao: true,
      podeCriar: privileges.rows[0]?.pode_criar === true,
      donoDeLeads: privileges.rows[0]?.dono_de_leads === true,
      ...compareSchema(expectedSchema(), found),
    };
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    return { conexao: false, codigo: errorCode(error) };
  } finally {
    client.release();
  }
}

function errorCode(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" && /^[A-Za-z0-9_]{1,40}$/.test(code) ? code : "desconhecido";
}
