import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { clerkFalso, iniciarBanco, type BancoDeTeste } from "./apoio";

let banco: BancoDeTeste;

beforeAll(async () => {
  banco = await iniciarBanco({ SUPER_ADMIN_EMAILS: "superteste@exemplo.test", EMPRESA_PADRAO_SLUG: "" });
});

afterAll(async () => {
  const bd = await import("@workspace/db");
  await bd.encerrarConexoes();
  await banco.destruir();
  vi.unstubAllGlobals();
});

async function superAdminCom(slug: string) {
  const anterior = await import("@workspace/db");
  await anterior.encerrarConexoes();
  process.env.EMPRESA_PADRAO_SLUG = slug;
  vi.resetModules();
  const { criarApp } = await import("../src/app");
  return request.agent(criarApp({ autenticar: () => "superteste", clerk: clerkFalso() }));
}

async function planoInterno(): Promise<number> {
  const { rows } = await banco.sql.query("select id from planos where nome = 'Interno'");
  return rows[0].id as number;
}

const nova = async (slug: string) => ({
  nome: `Empresa ${slug}`,
  slug,
  planoId: await planoInterno(),
  administradorEmail: `adm-${slug}@exemplo.test`,
});

describe("POST /plataforma/empresas e a empresa padrão", () => {
  it("recusa com 409 empresa_padrao_indefinida enquanto EMPRESA_PADRAO_SLUG estiver vazia", async () => {
    const agente = await superAdminCom("");
    const res = await agente.post("/api/plataforma/empresas").send(await nova("segunda-vazia"));
    expect(res.status).toBe(409);
    expect(res.body).toEqual({
      erro: "empresa_padrao_indefinida",
      error: expect.stringMatching(/EMPRESA_PADRAO_SLUG/),
    });
    const { rows } = await banco.sql.query("select slug from empresas order by id");
    expect(rows.map((r) => r.slug)).toEqual(["pyx"]);
  });

  it("recusa com 409 quando EMPRESA_PADRAO_SLUG não corresponde a uma empresa existente", async () => {
    const agente = await superAdminCom("nao-existe");
    const res = await agente.post("/api/plataforma/empresas").send(await nova("segunda-inexistente"));
    expect(res.status).toBe(409);
    expect(res.body.erro).toBe("empresa_padrao_indefinida");
    const { rows } = await banco.sql.query("select count(*)::int as n from empresas");
    expect(rows[0].n).toBe(1);
  });

  it("cria a segunda empresa quando EMPRESA_PADRAO_SLUG aponta para uma empresa existente", async () => {
    const agente = await superAdminCom("pyx");
    const res = await agente.post("/api/plataforma/empresas").send(await nova("segunda-ok"));
    expect(res.status).toBe(201);
    const site = await agente.get("/api/healthz");
    expect(site.status).toBe(200);
  });
});
