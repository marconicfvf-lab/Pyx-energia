import pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { criarBancoDeTeste, DONO_DE_TESTE, urlDeAdministracao, type BancoDeTeste } from "./banco";

describe("urlDeAdministracao", () => {
  it("aceita localhost, 127.0.0.1 e ::1", () => {
    for (const host of ["localhost", "127.0.0.1", "[::1]"]) {
      expect(urlDeAdministracao(`postgres://postgres@${host}:5432/postgres`, undefined).hostname).toBe(host);
    }
  });

  it("recusa host remoto sem abrir conexão", () => {
    const conectar = vi.spyOn(pg.Client.prototype, "connect");
    try {
      expect(() =>
        urlDeAdministracao("postgres://postgres@banco.exemplo.test:5432/postgres", undefined),
      ).toThrow(/PERMITIR_BANCO_DE_TESTE_REMOTO/);
      expect(conectar).not.toHaveBeenCalled();
    } finally {
      conectar.mockRestore();
    }
  });

  it("criarBancoDeTeste recusa host remoto antes de conectar", async () => {
    const conectar = vi.spyOn(pg.Client.prototype, "connect");
    const anterior = process.env.DATABASE_URL_TESTE;
    process.env.DATABASE_URL_TESTE = "postgres://postgres@banco.exemplo.test:5432/postgres";
    try {
      await expect(criarBancoDeTeste()).rejects.toThrow(/não é local/);
      expect(conectar).not.toHaveBeenCalled();
    } finally {
      if (anterior === undefined) delete process.env.DATABASE_URL_TESTE;
      else process.env.DATABASE_URL_TESTE = anterior;
      conectar.mockRestore();
    }
  });

  it("aceita host remoto com PERMITIR_BANCO_DE_TESTE_REMOTO=1", () => {
    expect(
      urlDeAdministracao("postgres://postgres@banco.exemplo.test:5432/postgres", "1").hostname,
    ).toBe("banco.exemplo.test");
  });
});

describe("criarBancoDeTeste", () => {
  let b: BancoDeTeste;

  beforeAll(async () => {
    b = await criarBancoDeTeste();
  });

  afterAll(async () => {
    await b.destruir();
  });

  it("url conecta como o dono das tabelas, sem superusuário", async () => {
    const c = new pg.Client({ connectionString: b.url });
    await c.connect();
    try {
      const { rows } = await c.query(
        `select current_user as usuario, r.rolsuper as superusuario,
                (select tableowner from pg_tables where schemaname = 'public' and tablename = 'leads') as dono
           from pg_roles r where r.rolname = current_user`,
      );
      expect(rows[0]).toEqual({ usuario: DONO_DE_TESTE, superusuario: false, dono: DONO_DE_TESTE });
    } finally {
      await c.end();
    }
  });

  it("sql continua superusuário", async () => {
    const { rows } = await b.sql.query("select rolsuper from pg_roles where rolname = current_user");
    expect(rows[0].rolsuper).toBe(true);
  });

  it("vários bancos criados ao mesmo tempo preparam os papéis sem conflito", async () => {
    const bancos = await Promise.all(Array.from({ length: 4 }, () => criarBancoDeTeste()));
    await Promise.all(bancos.map((x) => x.destruir()));
  });
});
