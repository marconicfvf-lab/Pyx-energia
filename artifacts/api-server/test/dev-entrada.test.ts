import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { iniciarApp, type AppDeTeste } from "./apoio";

let app: AppDeTeste;
let dev: ReturnType<typeof request.agent>;
let producao: ReturnType<typeof request.agent>;

beforeAll(async () => {
  // dev_admin tem o e-mail que o Clerk falso devolve e já é administrador da PYX.
  // Chaves obviamente falsas, só para o middleware do Clerk montar: nenhuma chamada de rede sai
  // daqui (o token "dev:..." nem é um JWT) e elas não valem em lugar nenhum.
  app = await iniciarApp({
    clerkUserId: "dev_admin",
    variaveis: {
      CLERK_PUBLISHABLE_KEY: "pk_test_Y2xlcmsuZXhlbXBsby50ZXN0JA==",
      CLERK_SECRET_KEY: "sk_test_chave_falsa_de_teste",
    },
  });
  const { criarAppDeDesenvolvimento } = await import("../src/dev");
  const { criarApp } = await import("../src/app");
  dev = request.agent(criarAppDeDesenvolvimento());
  // O app de produção: autenticação do Clerk, sem nenhuma dependência trocada.
  producao = request.agent(criarApp());
});

afterAll(async () => {
  await app.encerrar();
});

describe("entrada de desenvolvimento (dev.ts)", () => {
  it("autentica pelo cabeçalho X-Dev-Usuario", async () => {
    const res = await dev.get("/api/eu").set("X-Dev-Usuario", "dev_admin");
    expect(res.status).toBe(200);
  });

  it("autentica por Authorization: Bearer dev:<usuario>", async () => {
    const res = await dev.get("/api/eu").set("Authorization", "Bearer dev:dev_admin");
    expect(res.status).toBe(200);
    const mesmoDoCabecalho = await dev.get("/api/eu").set("X-Dev-Usuario", "dev_admin");
    expect(res.body).toEqual(mesmoDoCabecalho.body);
  });

  it("responde 401 sem usuário, com Bearer que não é de desenvolvimento ou com usuário vazio", async () => {
    expect((await dev.get("/api/eu")).status).toBe(401);
    expect((await dev.get("/api/eu").set("Authorization", "Bearer dev_admin")).status).toBe(401);
    expect((await dev.get("/api/eu").set("Authorization", "Bearer dev:")).status).toBe(401);
    expect((await dev.get("/api/eu").set("Authorization", "Basic dev:dev_admin")).status).toBe(401);
  });
});

describe("app de produção (criarApp padrão)", () => {
  it("não aceita o Bearer de desenvolvimento: responde 401", async () => {
    const res = await producao.get("/api/eu").set("Authorization", "Bearer dev:dev_admin");
    expect(res.status).toBe(401);
  });

  it("não aceita o cabeçalho X-Dev-Usuario", async () => {
    const res = await producao.get("/api/eu").set("X-Dev-Usuario", "dev_admin");
    expect(res.status).toBe(401);
  });
});
