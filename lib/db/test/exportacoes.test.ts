import { describe, expect, it } from "vitest";

describe("exportações de @workspace/db", () => {
  it("não expõem acesso solto ao banco (db nem pool)", async () => {
    const nomes = Object.keys(await import("@workspace/db"));

    expect(nomes).not.toContain("db");
    expect(nomes).not.toContain("pool");
    expect(nomes).toEqual(expect.arrayContaining(["acessoUsuario", "acessoSistema", "plataforma", "esquemaAplicado"]));
  });
});
