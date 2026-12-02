import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { criarEmpresa, iniciarApp, type AppDeTeste } from "./apoio";

let app: AppDeTeste;

beforeAll(async () => {
  app = await iniciarApp();
  await criarEmpresa(app.banco, "suspensa-teste", { situacao: "suspensa" });
  await criarEmpresa(app.banco, "outra-teste");
});

afterAll(async () => {
  await app.encerrar();
});

const CHAVES_PERMITIDAS = [
  "background_color",
  "display",
  "icons",
  "name",
  "scope",
  "short_name",
  "start_url",
  "theme_color",
];

describe("GET /api/manifesto", () => {
  it("devolve nome, cores e escopo do app da empresa, sem login", async () => {
    const res = await app.anonimo.get("/api/manifesto").query({ empresa: "pyx" });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      name: "PYX Energia",
      short_name: "PYX Energia",
      start_url: "/painel",
      scope: "/painel",
      display: "standalone",
      background_color: "#F6F4EC",
      theme_color: "#0E2A22",
    });
    expect(res.body.icons.length).toBeGreaterThan(0);
    for (const icone of res.body.icons) expect(icone.src).toMatch(/^\//);
  });

  it("usa a marca da empresa pedida, não a da empresa padrão", async () => {
    const res = await app.anonimo.get("/api/manifesto").query({ empresa: "outra-teste" });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      name: "Empresa de Teste",
      background_color: "#FFFFFF",
      theme_color: "#111111",
    });
  });

  it("devolve só as chaves permitidas, sem configurações, plano nem identificadores", async () => {
    const res = await app.anonimo.get("/api/manifesto").query({ empresa: "pyx" });

    expect(Object.keys(res.body).sort()).toEqual(CHAVES_PERMITIDAS);
    const texto = JSON.stringify(res.body);
    for (const proibido of ["configuracoes", "plano", "assinatura", "slug", "\"id\""]) {
      expect(texto).not.toContain(proibido);
    }
  });

  it("responde como manifesto, com cache curto e sem cookie", async () => {
    const res = await app.anonimo.get("/api/manifesto").query({ empresa: "pyx" });

    expect(res.headers["content-type"]).toMatch(/^application\/manifest\+json/);
    expect(res.headers["cache-control"]).toBe("public, max-age=300, s-maxage=300");
    expect(res.headers["set-cookie"]).toBeUndefined();
  });

  it("completa com as cores padrão quando a marca salva não tem uma delas", async () => {
    await app.banco.sql.query(
      `update empresas set marca = '{"nomeExibicao":"Sem Cores","feitoComPyx":true}'::jsonb where slug = 'outra-teste'`,
    );
    const res = await app.anonimo.get("/api/manifesto").query({ empresa: "outra-teste" });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      name: "Sem Cores",
      background_color: "#F6F4EC",
      theme_color: "#0E2A22",
    });
  });

  it("empresa inexistente, suspensa, identificador malformado e parâmetro ausente dão o mesmo 404", async () => {
    const respostas = await Promise.all([
      app.anonimo.get("/api/manifesto").query({ empresa: "nao-existe" }),
      app.anonimo.get("/api/manifesto").query({ empresa: "suspensa-teste" }),
      app.anonimo.get("/api/manifesto").query({ empresa: "Maiusculas_e;drop" }),
      app.anonimo.get("/api/manifesto").query({ empresa: "a".repeat(64) }),
      app.anonimo.get("/api/manifesto").query({ empresa: ["pyx", "pyx"] }),
      app.anonimo.get("/api/manifesto"),
    ]);

    for (const res of respostas) {
      expect(res.status).toBe(404);
      expect(res.body).toEqual(respostas[0]!.body);
      expect(res.headers["set-cookie"]).toBeUndefined();
    }
  });
});
