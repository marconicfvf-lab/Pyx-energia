import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { criarBancoDeTeste, DONO_DE_TESTE, type BancoDeTeste } from "./banco";

let b: BancoDeTeste;
let bd: typeof import("../src/index");

beforeAll(async () => {
  b = await criarBancoDeTeste({ ate: "0003_empresa_nas_tabelas_de_negocio" });
  process.env.DATABASE_URL = b.url;
  bd = await import("../src/index");
});

afterAll(async () => {
  await bd.encerrarConexoes();
  await b.destruir();
});

describe("esquemaAplicado", () => {
  it("diz se a migração está registrada e trata a falta da tabela como esquema ausente", async () => {
    expect(await bd.esquemaAplicado("0003_empresa_nas_tabelas_de_negocio")).toBe(true);
    expect(await bd.esquemaAplicado()).toBe(false);

    await b.sql.query("insert into migracoes_aplicadas (tag) values ($1)", [bd.ESQUEMA_REQUERIDO]);
    expect(await bd.esquemaAplicado()).toBe(true);

    await b.sql.query("drop table migracoes_aplicadas");
    expect(await bd.esquemaAplicado()).toBe(false);
  });

  it("devolve falso quando o usuário da conexão não pode assumir app_pyx ou plataforma_pyx", async () => {
    await b.sql.query(
      "create table if not exists migracoes_aplicadas (tag text primary key, aplicada_em timestamptz not null default now())",
    );
    await b.sql.query(`alter table migracoes_aplicadas owner to ${DONO_DE_TESTE}`);
    await b.sql.query("insert into migracoes_aplicadas (tag) values ($1) on conflict do nothing", [
      bd.ESQUEMA_REQUERIDO,
    ]);
    await b.sql.query(`do $$ begin
      create role pyx_sem_papeis_teste login;
    exception when duplicate_object or unique_violation then null; end $$`);
    await b.sql.query("grant select on migracoes_aplicadas to pyx_sem_papeis_teste");
    const sem = new URL(b.url);
    sem.username = "pyx_sem_papeis_teste";

    await bd.encerrarConexoes();
    const anterior = process.env.DATABASE_URL;
    process.env.DATABASE_URL = sem.toString();
    try {
      expect(await bd.esquemaAplicado()).toBe(false);
    } finally {
      await bd.encerrarConexoes();
      process.env.DATABASE_URL = anterior;
    }
    expect(await bd.esquemaAplicado()).toBe(true);
  });
});
