import { spawn } from "node:child_process";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { afterEach, describe, expect, it } from "vitest";
import { aplicarMigracoes, imprimirMigracao, marcarBase, migracoesAplicadas } from "../src/migrar";
import { criarBancoDeTeste, DONO_DE_TESTE, urlDeAdministracao, type BancoDeTeste } from "./banco";

const bancos: BancoDeTeste[] = [];
const pastas: string[] = [];

async function banco(opcoes?: { ate?: string }) {
  const b = await criarBancoDeTeste(opcoes);
  bancos.push(b);
  return b;
}

async function pastaCom(arquivos: Record<string, string>) {
  const pasta = await mkdtemp(path.join(tmpdir(), "pyx-migracoes-"));
  pastas.push(pasta);
  for (const [nome, conteudo] of Object.entries(arquivos)) {
    await writeFile(path.join(pasta, nome), conteudo);
  }
  return pasta;
}

afterEach(async () => {
  await Promise.all(bancos.splice(0).map((b) => b.destruir()));
  await Promise.all(pastas.splice(0).map((p) => rm(p, { recursive: true, force: true })));
});

describe("aplicarMigracoes", () => {
  it("aplica a base em um banco vazio e registra a tag", async () => {
    const b = await banco({ ate: "0000_base" });
    const t = await b.sql.query("select tag from migracoes_aplicadas order by tag");
    expect(t.rows.map((r) => r.tag)).toEqual(["0000_base"]);
    const tabelas = await b.sql.query(
      "select table_name from information_schema.tables where table_schema='public' order by 1",
    );
    expect(tabelas.rows.map((r) => r.table_name)).toEqual(
      expect.arrayContaining([
        "activities", "campaigns", "contacts", "conversations", "follow_up_tasks",
        "lead_documents", "leads", "messages", "opt_outs",
      ]),
    );
  });

  it("não reaplica o que já foi aplicado", async () => {
    const b = await banco();
    expect(await aplicarMigracoes(b.url)).toEqual([]);
    expect(await migracoesAplicadas(b.url)).toContain("0000_base");
  });

  it("para na tag pedida em --ate", async () => {
    const pasta = await pastaCom({
      "0000_a.sql": "create table a (id int);",
      "0001_b.sql": "create table b (id int);--> statement-breakpoint\ncreate table b2 (id int);",
      "0002_c.sql": "create table c (id int);",
    });
    const b = await banco({ ate: "0000_base" });
    await b.sql.query("delete from migracoes_aplicadas");
    const aplicadas = await aplicarMigracoes(b.url, { pasta, ate: "0001_b" });
    expect(aplicadas).toEqual(["0000_a", "0001_b"]);
    const tabelas = await b.sql.query(
      "select table_name from information_schema.tables where table_schema='public' and table_name in ('a','b','b2','c')",
    );
    expect(tabelas.rows.map((r) => r.table_name).sort()).toEqual(["a", "b", "b2"]);
    expect(await aplicarMigracoes(b.url, { pasta })).toEqual(["0002_c"]);
  });

  it("aborta antes de aplicar qualquer arquivo quando leads pertence a outro papel", async () => {
    const b = await banco({ ate: "0000_base" });
    await b.sql.query("alter table leads owner to postgres");
    await expect(aplicarMigracoes(b.url)).rejects.toThrow(
      /leads pertence ao papel "postgres".*pyx_dono_teste/,
    );
    expect(await migracoesAplicadas(b.url)).toEqual(["0000_base"]);
    const empresas = await b.sql.query("select to_regclass('public.empresas') as t");
    expect(empresas.rows[0].t).toBeNull();
  });

  it("desfaz o arquivo inteiro quando uma instrução falha", async () => {
    const pasta = await pastaCom({
      "0000_ruim.sql": "create table boa (id int);--> statement-breakpoint\nselect 1/0;",
    });
    const b = await banco({ ate: "0000_base" });
    await expect(aplicarMigracoes(b.url, { pasta })).rejects.toThrow(/0000_ruim/);
    const t = await b.sql.query("select tag from migracoes_aplicadas where tag='0000_ruim'");
    expect(t.rows).toEqual([]);
    const boa = await b.sql.query("select to_regclass('public.boa') as t");
    expect(boa.rows[0].t).toBeNull();
  });
});

describe("lock_timeout da migração", () => {
  const original = process.env.MIGRAR_LOCK_TIMEOUT;
  afterEach(() => {
    if (original === undefined) delete process.env.MIGRAR_LOCK_TIMEOUT;
    else process.env.MIGRAR_LOCK_TIMEOUT = original;
  });

  it("falha com mensagem clara quando a tabela está travada e funciona depois que a trava cai", async () => {
    const pasta = await pastaCom({
      "0000_altera.sql": "alter table public.leads add column coluna_nova_teste int;",
    });
    const b = await banco({ ate: "0000_base" });
    await b.sql.query("delete from migracoes_aplicadas");
    const outra = new pg.Client({ connectionString: b.url });
    await outra.connect();
    try {
      await outra.query("begin");
      await outra.query("lock table public.leads in access exclusive mode");
      process.env.MIGRAR_LOCK_TIMEOUT = "200ms";
      await expect(aplicarMigracoes(b.url, { pasta })).rejects.toThrow(
        /0000_altera.*tempo limite.*Nada foi aplicado/s,
      );
      const t = await b.sql.query("select tag from migracoes_aplicadas where tag = '0000_altera'");
      expect(t.rows).toEqual([]);
    } finally {
      await outra.query("rollback").catch(() => {});
      await outra.end();
    }
    expect(await aplicarMigracoes(b.url, { pasta })).toEqual(["0000_altera"]);
    const col = await b.sql.query(
      "select 1 from information_schema.columns where table_name = 'leads' and column_name = 'coluna_nova_teste'",
    );
    expect(col.rows).toHaveLength(1);
  });

  it("recusa um valor fora do padrão antes de tocar no banco", async () => {
    const b = await banco({ ate: "0000_base" });
    for (const ruim of ["5; drop table leads", "abc", "-1s", "5 s", "1h", "0s", "0ms", "0min"]) {
      process.env.MIGRAR_LOCK_TIMEOUT = ruim;
      await expect(aplicarMigracoes(b.url, { pasta: await pastaCom({}) })).rejects.toThrow(
        /MIGRAR_LOCK_TIMEOUT/,
      );
    }
  });

  it("usa 5s quando a variável não está definida", async () => {
    delete process.env.MIGRAR_LOCK_TIMEOUT;
    const pasta = await pastaCom({
      "0000_mostra.sql":
        "create table mostra_lock as select current_setting('lock_timeout') as valor;",
    });
    const b = await banco({ ate: "0000_base" });
    await b.sql.query("delete from migracoes_aplicadas");
    await aplicarMigracoes(b.url, { pasta });
    const r = await b.sql.query("select valor from mostra_lock");
    expect(r.rows[0].valor).toBe("5s");
  });
});

describe("marcarBase", () => {
  it("registra 0000_base sem executar quando leads já existe", async () => {
    const b = await banco({ ate: "0000_base" });
    await b.sql.query("drop table migracoes_aplicadas");
    await marcarBase(b.url);
    expect(await migracoesAplicadas(b.url)).toEqual(["0000_base"]);
  });

  it("recusa banco sem a tabela leads", async () => {
    const b = await banco({ ate: "0000_base" });
    await b.sql.query("drop table migracoes_aplicadas");
    await b.sql.query("drop table leads cascade");
    await expect(marcarBase(b.url)).rejects.toThrow(/leads/);
    expect(await migracoesAplicadas(b.url)).toEqual([]);
  });

  it("recusa banco que já tem migrações registradas", async () => {
    const b = await banco({ ate: "0000_base" });
    await expect(marcarBase(b.url)).rejects.toThrow(/registradas/);
  });
});

const PASTA_DE_MIGRACOES = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../migrations",
);
const PASTA_DO_PACOTE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

async function tagsDasMigracoes(pasta = PASTA_DE_MIGRACOES): Promise<string[]> {
  const nomes = await readdir(pasta);
  return nomes
    .filter((n) => /^\d{4}_.+\.sql$/.test(n))
    .sort()
    .map((n) => n.replace(/\.sql$/, ""));
}

/** Roda um programa de linha de comando, entregando `entrada` na entrada padrão. */
function rodar(
  programa: string,
  args: string[],
  entrada?: string,
  opcoes: { cwd?: string; env?: NodeJS.ProcessEnv } = {},
): Promise<{ codigo: number | null; saida: string; erro: string }> {
  return new Promise((resolve, reject) => {
    const filho = spawn(programa, args, { stdio: ["pipe", "pipe", "pipe"], ...opcoes });
    let saida = "";
    let erro = "";
    filho.stdout.on("data", (d) => (saida += d));
    filho.stderr.on("data", (d) => (erro += d));
    filho.on("error", reject);
    filho.on("close", (codigo) => resolve({ codigo, saida, erro }));
    filho.stdin.end(entrada ?? "");
  });
}

/** O dump do esquema sem as linhas que mudam a cada execução do pg_dump. */
async function esquemaDe(url: string): Promise<string> {
  const r = await rodar("pg_dump", ["--schema-only", "--dbname", url]);
  expect(r.codigo, r.erro).toBe(0);
  return r.saida
    .split("\n")
    .filter((l) => !/^\\(un)?restrict\b/.test(l))
    .join("\n");
}

async function bancoVazio(): Promise<{ url: string; destruir(): Promise<void> }> {
  const admin = urlDeAdministracao();
  const nome = `pyx_teste_${Math.random().toString(16).slice(2, 14)}`;
  const adm = new pg.Client({ connectionString: admin.toString() });
  await adm.connect();
  try {
    await adm.query(`create database ${nome} owner ${DONO_DE_TESTE}`);
  } finally {
    await adm.end();
  }
  const dono = new URL(admin.toString());
  dono.pathname = `/${nome}`;
  dono.username = DONO_DE_TESTE;
  dono.password = "";
  return {
    url: dono.toString(),
    async destruir() {
      const a = new pg.Client({ connectionString: admin.toString() });
      await a.connect();
      try {
        await a.query(`drop database if exists ${nome} with (force)`);
      } finally {
        await a.end();
      }
    },
  };
}

describe("imprimirMigracao", () => {
  it("escreve o SQL de uma migração na ordem do executor, sem comandos do psql", async () => {
    const pasta = await pastaCom({
      "0000_a.sql": "create table a (id int);--> statement-breakpoint\ncreate table a2 (id int);",
    });
    const texto = await imprimirMigracao("0000_a", { pasta, lockTimeout: "7s" });

    const posicoes = [
      "create table if not exists public.migracoes_aplicadas",
      "begin;",
      "set local lock_timeout = '7s';",
      "create table a (id int);",
      "create table a2 (id int);",
      "insert into public.migracoes_aplicadas (tag) values ('0000_a');",
      "commit;",
    ].map((trecho) => texto.indexOf(trecho));
    expect(posicoes.every((p) => p >= 0)).toBe(true);
    expect([...posicoes].sort((x, y) => x - y)).toEqual(posicoes);
    expect(texto).not.toContain("statement-breakpoint");
    expect(texto).not.toMatch(/^\\/m);
  });

  it("recusa tag desconhecida com mensagem em português", async () => {
    await expect(imprimirMigracao("0099_nao_existe")).rejects.toThrow(
      /Migração "0099_nao_existe" não existe/,
    );
  });

  it("recusa MIGRAR_LOCK_TIMEOUT inválido como o executor", async () => {
    await expect(imprimirMigracao("0000_base", { lockTimeout: "5; drop table leads" })).rejects.toThrow(
      /MIGRAR_LOCK_TIMEOUT/,
    );
  });

  it("aplicada com o psql, de 0000 a 0008, deixa o mesmo esquema e as mesmas tags do executor", async () => {
    const tags = await tagsDasMigracoes();
    expect(tags).toHaveLength(9);
    const referencia = await banco();
    const alvo = await bancoVazio();
    try {
      for (const tag of tags) {
        const texto = await imprimirMigracao(tag);
        const r = await rodar(
          "psql",
          ["-X", "-q", "-v", "ON_ERROR_STOP=1", "-f", "-", alvo.url],
          texto,
        );
        expect({ tag, codigo: r.codigo, erro: r.erro }).toEqual({ tag, codigo: 0, erro: r.erro });
      }
      expect(await migracoesAplicadas(alvo.url)).toEqual(tags);
      expect(await migracoesAplicadas(referencia.url)).toEqual(tags);
      const esquemaAlvo = await esquemaDe(alvo.url);
      expect(esquemaAlvo).toContain("CREATE TABLE public.leads");
      expect(esquemaAlvo).toBe(await esquemaDe(referencia.url));
    } finally {
      await alvo.destruir();
    }
  });

  it("a saída vale como uma única consulta de protocolo simples e não é aplicada em duplicidade", async () => {
    const tags = await tagsDasMigracoes();
    const alvo = await bancoVazio();
    try {
      const c = new pg.Client({ connectionString: alvo.url });
      await c.connect();
      try {
        for (const tag of tags) await c.query(await imprimirMigracao(tag));
        expect(
          (await c.query("select tag from public.migracoes_aplicadas order by tag")).rows.map((r) => r.tag),
        ).toEqual(tags);
        await c.query("rollback").catch(() => {});
        await expect(c.query(await imprimirMigracao("0001_empresas_identidade"))).rejects.toThrow();
        await c.query("rollback").catch(() => {});
        expect(
          (await c.query("select count(*)::int as n from public.migracoes_aplicadas")).rows[0].n,
        ).toBe(tags.length);
      } finally {
        await c.end();
      }
    } finally {
      await alvo.destruir();
    }
  });
});

describe("migrar --imprimir (linha de comando)", () => {
  const tsx = path.join(PASTA_DO_PACOTE, "node_modules/.bin/tsx");
  const cli = (...args: string[]) =>
    rodar(tsx, ["./src/migrar.ts", ...args], undefined, {
      cwd: PASTA_DO_PACOTE,
      env: { ...process.env, DATABASE_URL: "" },
    });

  it("escreve só o SQL na saída padrão, sem DATABASE_URL e sem abrir conexão", async () => {
    const r = await cli("--", "--imprimir", "0000_base");
    expect(r.codigo).toBe(0);
    expect(r.saida).toBe(await imprimirMigracao("0000_base"));
    expect(r.erro).toBe("");
  });

  it("tag desconhecida: mensagem em português no erro padrão e código de saída diferente de zero", async () => {
    const r = await cli("--imprimir", "0099_nada");
    expect(r.codigo).not.toBe(0);
    expect(r.saida).toBe("");
    expect(r.erro).toMatch(/Migração "0099_nada" não existe/);
  });

  it("--imprimir sem tag é erro", async () => {
    const r = await cli("--imprimir");
    expect(r.codigo).not.toBe(0);
    expect(r.erro).toMatch(/--imprimir exige uma tag/);
  });
});
