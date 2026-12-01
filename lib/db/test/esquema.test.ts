import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { criarBancoDeTeste, type BancoDeTeste } from "./banco";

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
});
