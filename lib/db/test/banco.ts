import { randomBytes } from "node:crypto";
import pg from "pg";
import { aplicarMigracoes } from "../src/migrar";

const URL_PADRAO = "postgres://postgres@127.0.0.1:54329/postgres";
const HOSTS_LOCAIS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);
export const DONO_DE_TESTE = "pyx_dono_teste";
const PAPEIS_DA_APLICACAO = ["app_pyx", "plataforma_pyx"] as const;
const CHAVE_PREPARO = 7_203_002;

export type BancoDeTeste = {
  /** Conecta como o dono do banco, um papel de login sem superusuário. */
  url: string;
  /** O mesmo banco, conectado como o superusuário do cluster de teste. */
  urlSuperusuario: string;
  /** Superusuário, para montar o cenário e conferir. */
  sql: pg.Client;
  destruir(): Promise<void>;
};

/** Uma conexão avulsa já aberta; quem chama a encerra. */
export async function conectar(url: string): Promise<pg.Client> {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  return c;
}

/** O servidor de administração dos testes; recusa host remoto sem PERMITIR_BANCO_DE_TESTE_REMOTO=1. */
export function urlDeAdministracao(
  valor: string | undefined = process.env.DATABASE_URL_TESTE,
  permitirRemoto: string | undefined = process.env.PERMITIR_BANCO_DE_TESTE_REMOTO,
): URL {
  const url = new URL(valor || URL_PADRAO);
  if (!HOSTS_LOCAIS.has(url.hostname) && permitirRemoto !== "1") {
    throw new Error(
      `DATABASE_URL_TESTE aponta para "${url.hostname}", que não é local; os testes criam e apagam bancos. ` +
        "Use localhost ou defina PERMITIR_BANCO_DE_TESTE_REMOTO=1.",
    );
  }
  return url;
}

// Papéis valem para o cluster inteiro e os arquivos de teste rodam em paralelo: o preparo
// acontece sob uma trava consultiva no banco de administração, que todos compartilham.
async function prepararPapeis(adm: pg.Client): Promise<void> {
  await adm.query("select pg_advisory_lock($1)", [CHAVE_PREPARO]);
  try {
    const dono = await adm.query("select 1 from pg_roles where rolname = $1", [DONO_DE_TESTE]);
    if (dono.rows.length === 0) {
      await adm.query(`create role ${DONO_DE_TESTE} login createrole nosuperuser`);
    }
    for (const papel of PAPEIS_DA_APLICACAO) {
      const existe = await adm.query("select 1 from pg_roles where rolname = $1", [papel]);
      if (existe.rows.length === 0) await adm.query(`create role ${papel} nologin`);
      // No PG 16, para a migração executar GRANT ... TO CURRENT_USER o dono precisa de ADMIN.
      const admin = await adm.query(
        `select 1 from pg_auth_members a
           join pg_roles r on r.oid = a.roleid
           join pg_roles m on m.oid = a.member
          where r.rolname = $1 and m.rolname = $2 and a.admin_option`,
        [papel, DONO_DE_TESTE],
      );
      if (admin.rows.length === 0) {
        await adm.query(
          `grant ${papel} to ${DONO_DE_TESTE} with admin option, set false, inherit false`,
        );
      }
    }
  } finally {
    await adm.query("select pg_advisory_unlock($1)", [CHAVE_PREPARO]);
  }
}

/**
 * Um banco recém-criado, sem nenhuma tabela, cujo dono é o papel de teste. Serve de destino para
 * quem monta o próprio cenário (banco de referência, esquema antigo à mão).
 */
export async function criarBancoVazio(): Promise<BancoDeTeste> {
  const admin = urlDeAdministracao();
  const nome = `pyx_teste_${randomBytes(6).toString("hex")}`;

  const adm = new pg.Client({ connectionString: admin.toString() });
  await adm.connect();
  try {
    await prepararPapeis(adm);
    await adm.query(`create database ${nome} owner ${DONO_DE_TESTE}`);
  } finally {
    await adm.end();
  }

  const superusuario = new URL(admin.toString());
  superusuario.pathname = `/${nome}`;
  const dono = new URL(superusuario.toString());
  dono.username = DONO_DE_TESTE;
  dono.password = "";
  const url = dono.toString();

  const sql = new pg.Client({ connectionString: superusuario.toString() });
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
    await sql.connect();
  } catch (erro) {
    await destruir();
    throw erro;
  }
  return { url, urlSuperusuario: superusuario.toString(), sql, destruir };
}

export async function criarBancoDeTeste(
  opcoes: { ate?: string } = {},
): Promise<BancoDeTeste> {
  const banco = await criarBancoVazio();
  try {
    await aplicarMigracoes(banco.url, { ate: opcoes.ate });
  } catch (erro) {
    await banco.destruir();
    throw erro;
  }
  return banco;
}
