import { randomBytes } from "node:crypto";
import pg from "pg";
import { aplicarMigracoes } from "../src/migrar";

const URL_PADRAO = "postgres://postgres@127.0.0.1:54329/postgres";

export type BancoDeTeste = {
  url: string;
  sql: pg.Client;
  destruir(): Promise<void>;
};

export async function criarBancoDeTeste(
  opcoes: { ate?: string } = {},
): Promise<BancoDeTeste> {
  const admin = new URL(process.env.DATABASE_URL_TESTE ?? URL_PADRAO);
  const nome = `pyx_teste_${randomBytes(6).toString("hex")}`;

  const adm = new pg.Client({ connectionString: admin.toString() });
  await adm.connect();
  try {
    await adm.query(`create database ${nome}`);
  } finally {
    await adm.end();
  }

  const alvo = new URL(admin.toString());
  alvo.pathname = `/${nome}`;
  const url = alvo.toString();

  const sql = new pg.Client({ connectionString: url });
  const destruir = async () => {
    await sql.end().catch(() => {});
    const a = new pg.Client({ connectionString: admin.toString() });
    await a.connect();
    try {
      await a.query(`drop database if exists ${nome} with (force)`);
    } finally {
      await a.end();
    }
  };

  try {
    await aplicarMigracoes(url, { ate: opcoes.ate });
    await sql.connect();
  } catch (erro) {
    await destruir();
    throw erro;
  }
  return { url, sql, destruir };
}
