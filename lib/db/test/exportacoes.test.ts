import { describe, expect, it } from "vitest";

describe("exportações de @workspace/db", () => {
  it("não expõem acesso solto ao banco (db nem pool)", async () => {
    const nomes = Object.keys(await import("@workspace/db"));

    expect(nomes).not.toContain("db");
    expect(nomes).not.toContain("pool");
    expect(nomes).toEqual(expect.arrayContaining(["acessoUsuario", "acessoSistema", "plataforma", "esquemaAplicado"]));
  });
});

describe("coluna empresa_id das tabelas novas", () => {
  it("empresaIdColunaDoContexto usa só app.empresa_id(), sem cair na empresa padrão", async () => {
    const { getTableConfig, pgTable } = await import("drizzle-orm/pg-core");
    const { PgDialect } = await import("drizzle-orm/pg-core");
    const { empresaIdColunaDoContexto } = await import("../src/schema/empresas");
    const tabela = pgTable("exemplo_1b", { empresaId: empresaIdColunaDoContexto() });
    const [coluna] = getTableConfig(tabela).columns;
    const padrao = new PgDialect().sqlToQuery(coluna!.default as never).sql;
    expect(coluna).toMatchObject({ name: "empresa_id", notNull: true });
    expect(padrao).toBe("app.empresa_id()");
    expect(getTableConfig(tabela).foreignKeys).toHaveLength(1);
  });
});
