import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { aplicarMigracoes } from "../src/migrar";
import { criarBancoDeTeste, type BancoDeTeste } from "./banco";

const CHECK = "23514";
const TAG = "0008_teto_da_margem_da_usina";

let b: BancoDeTeste;
let pyx: number;
let distribuidora: number;
let sequencia = 0;

const cnpj = () => String(20_000_000_000_000 + ++sequencia * 7);

async function novoGerador(c: pg.Client, empresa: number, margem: number, piso = 3) {
  const r = await c.query(
    `insert into geradores (empresa_id, nome, margem_padrao, piso_spread_padrao, cnpj)
     values ($1, 'Gerador de teste', $2, $3, $4) returning id`,
    [empresa, margem, piso, cnpj()],
  );
  return r.rows[0].id as number;
}

function novaUsina(c: pg.Client, empresa: number, gerador: number, dist: number, margem: number | null, nome = "Usina") {
  return c.query(
    `insert into usinas (empresa_id, gerador_id, nome, distribuidora_id, uf, capacidade_kwp,
       geracao_prevista_kwh_mes, energia_livre_kwh_mes, margem_maxima)
     values ($1, $2, $3, $4, 'PE', 100, 1000, 500, $5) returning id`,
    [empresa, gerador, nome, dist, margem],
  );
}

async function codigoDoErro(fn: () => Promise<unknown>): Promise<string | undefined> {
  try {
    await fn();
  } catch (e) {
    return (e as { code?: string }).code;
  }
  return undefined;
}

async function conectar(url: string): Promise<pg.Client> {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  return c;
}

// Espera a conexão ficar parada numa trava de linha: prova de que a outra transação a segura.
async function esperarTrava(observador: pg.Client, pid: number): Promise<void> {
  for (let i = 0; i < 100; i++) {
    const r = await observador.query(
      "select 1 from pg_stat_activity where pid = $1 and wait_event_type = 'Lock'",
      [pid],
    );
    if (r.rowCount) return;
    await new Promise((resolver) => setTimeout(resolver, 20));
  }
  throw new Error("a conexão não ficou esperando a trava");
}

describe("migração 0008: dados que já violam a regra", () => {
  it("para listando as usinas acima do gerador, não registra a migração e não altera dado", async () => {
    const velha = await criarBancoDeTeste({ ate: "0007_acertos_da_revisao" });
    try {
      const empresa = (await velha.sql.query("select id from empresas where slug = 'pyx'")).rows[0].id;
      const dist = (await velha.sql.query("select id from distribuidoras limit 1")).rows[0].id;
      const gerador = await novoGerador(velha.sql, empresa, 30);
      await novaUsina(velha.sql, empresa, gerador, dist, 35, "Usina acima");
      await novaUsina(velha.sql, empresa, gerador, dist, 30, "Usina no teto");
      await novaUsina(velha.sql, empresa, gerador, dist, null, "Usina herdeira");
      const antes = (await velha.sql.query("select id, margem_maxima from usinas order by id")).rows;

      await expect(aplicarMigracoes(velha.url)).rejects.toThrow(
        /Usinas com margem própria acima da margem do gerador: Usina acima \(id \d+, empresa \d+, gerador "Gerador de teste": margem 35\.00% > 30\.00%\)\. Corrija os dados/,
      );
      await expect(aplicarMigracoes(velha.url)).rejects.not.toThrow(/Usina no teto|Usina herdeira/);

      expect((await velha.sql.query("select 1 from migracoes_aplicadas where tag = $1", [TAG])).rows).toEqual([]);
      expect((await velha.sql.query("select id, margem_maxima from usinas order by id")).rows).toEqual(antes);
      // A troca da função foi desfeita junto: o banco segue com a regra antiga (sem o teto).
      expect(await codigoDoErro(() => novaUsina(velha.sql, empresa, gerador, dist, 36))).toBeUndefined();
      expect(await codigoDoErro(() => novaUsina(velha.sql, empresa, gerador, dist, 101))).toBe(CHECK);
    } finally {
      await velha.destruir();
    }
  });

  it("aplica sem tocar nos dados quando todas as usinas já respeitam o teto", async () => {
    const velha = await criarBancoDeTeste({ ate: "0007_acertos_da_revisao" });
    try {
      const empresa = (await velha.sql.query("select id from empresas where slug = 'pyx'")).rows[0].id;
      const dist = (await velha.sql.query("select id from distribuidoras limit 1")).rows[0].id;
      const gerador = await novoGerador(velha.sql, empresa, 30);
      await novaUsina(velha.sql, empresa, gerador, dist, 30);
      await novaUsina(velha.sql, empresa, gerador, dist, 12.5);
      await novaUsina(velha.sql, empresa, gerador, dist, null);
      const antes = (await velha.sql.query("select * from usinas order by id")).rows;
      const geradoresAntes = (await velha.sql.query("select * from geradores order by id")).rows;

      expect(await aplicarMigracoes(velha.url)).toEqual([TAG]);

      expect((await velha.sql.query("select * from usinas order by id")).rows).toEqual(antes);
      expect((await velha.sql.query("select * from geradores order by id")).rows).toEqual(geradoresAntes);
      expect(await codigoDoErro(() => novaUsina(velha.sql, empresa, gerador, dist, 31))).toBe(CHECK);
    } finally {
      await velha.destruir();
    }
  });
});

describe("teto da margem: duas transações ao mesmo tempo", () => {
  let a: pg.Client;
  let c: pg.Client;
  let observador: pg.Client;

  beforeAll(async () => {
    b = await criarBancoDeTeste();
    pyx = (await b.sql.query("select id from empresas where slug = 'pyx'")).rows[0].id;
    distribuidora = (await b.sql.query("select id from distribuidoras limit 1")).rows[0].id;
    a = await conectar(b.url);
    c = await conectar(b.url);
    observador = await conectar(b.url);
  });

  afterAll(async () => {
    for (const x of [a, c, observador]) await x?.end().catch(() => {});
    await b?.destruir();
  });

  it("subir a usina primeiro: o gerador que baixa depois espera e é recusado", async () => {
    const gerador = await novoGerador(b.sql, pyx, 40);
    await a.query("begin");
    await novaUsina(a, pyx, gerador, distribuidora, 40); // segura o gerador (FOR SHARE) até o commit
    const pidC = (await c.query("select pg_backend_pid() as pid")).rows[0].pid as number;
    const baixar = codigoDoErro(() => c.query("update geradores set margem_padrao = 35 where id = $1", [gerador]));
    await esperarTrava(observador, pidC);
    await a.query("commit");
    expect(await baixar).toBe(CHECK);
    const g = (await b.sql.query("select margem_padrao::float as m from geradores where id = $1", [gerador])).rows[0];
    expect(g.m).toBe(40);
  });

  it("baixar o gerador primeiro: a usina que sobe depois espera e é recusada", async () => {
    const gerador = await novoGerador(b.sql, pyx, 40);
    const u = (await novaUsina(b.sql, pyx, gerador, distribuidora, 30)).rows[0].id as number;
    await a.query("begin");
    await a.query("update geradores set margem_padrao = 35 where id = $1", [gerador]); // tranca a linha do gerador
    const pidC = (await c.query("select pg_backend_pid() as pid")).rows[0].pid as number;
    const subir = codigoDoErro(() => c.query("update usinas set margem_maxima = 40 where id = $1", [u]));
    await esperarTrava(observador, pidC);
    await a.query("commit");
    expect(await subir).toBe(CHECK);
    const r = (await b.sql.query("select margem_maxima::float as m from usinas where id = $1", [u])).rows[0];
    expect(r.m).toBe(30);
  });

  it("baixar o gerador e subir a usina dentro do teto novo, em paralelo, termina em estado válido", async () => {
    const gerador = await novoGerador(b.sql, pyx, 40);
    const u = (await novaUsina(b.sql, pyx, gerador, distribuidora, 20)).rows[0].id as number;
    await a.query("begin");
    await a.query("update geradores set margem_padrao = 30 where id = $1", [gerador]);
    const pidC = (await c.query("select pg_backend_pid() as pid")).rows[0].pid as number;
    const subir = codigoDoErro(() => c.query("update usinas set margem_maxima = 30 where id = $1", [u]));
    await esperarTrava(observador, pidC);
    await a.query("commit");
    expect(await subir).toBeUndefined();
    const r = (await b.sql.query(
      `select u.margem_maxima::float as u, g.margem_padrao::float as g
         from usinas u join geradores g on g.id = u.gerador_id where u.id = $1`,
      [u],
    )).rows[0];
    expect(r).toEqual({ u: 30, g: 30 });
  });
});
