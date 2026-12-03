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

describe("envio de WhatsApp na entrada de desenvolvimento", () => {
  it("garantirEnvioSemRede troca qualquer provedor real pelo modo log e deixa o log como está", async () => {
    const { garantirEnvioSemRede } = await import("../src/dev");
    const ambiente = { whatsappProvider: "cloud" };
    expect(garantirEnvioSemRede(ambiente)).toBe(true);
    expect(ambiente.whatsappProvider).toBe("log");
    expect(garantirEnvioSemRede(ambiente)).toBe(false);
    expect(ambiente.whatsappProvider).toBe("log");
    const evolution = { whatsappProvider: "evolution" };
    expect(garantirEnvioSemRede(evolution)).toBe(true);
    expect(evolution.whatsappProvider).toBe("log");
  });

  it("mesmo com um provedor real configurado, responder e disparar não chamam a rede", async () => {
    // Prepara o pior caso: provedor "cloud" com credenciais (falsas). O fetch do teste lança em
    // qualquer chamada de rede; se o envio tentasse a Cloud API, a resposta seria 502.
    const { env } = await import("../src/lib/env");
    const ambiente = env as unknown as Record<string, string>;
    const original = { ...ambiente };
    Object.assign(ambiente, {
      whatsappProvider: "cloud",
      cloudPhoneNumberId: "000000000000000",
      cloudAccessToken: "token-falso-de-teste",
    });
    const { criarAppDeDesenvolvimento } = await import("../src/dev");
    const devApp = request.agent(criarAppDeDesenvolvimento());
    expect(env.whatsappProvider).toBe("log");

    const empresa = await app.banco.sql.query("select id from empresas where slug = 'pyx'");
    const conversa = await app.banco.sql.query(
      "insert into conversations (empresa_id, channel, contact_key) values ($1, 'whatsapp', '5581999991777') returning id",
      [empresa.rows[0].id],
    );
    const resposta = await devApp
      .post(`/api/conversations/${conversa.rows[0].id}/messages`)
      .set("X-Dev-Usuario", "dev_admin")
      .send({ body: "Mensagem de teste" });
    expect(resposta.status).toBe(201);
    expect(resposta.body.providerMessageId).toMatch(/^log-/);

    const campanha = await devApp
      .post("/api/campaigns")
      .set("X-Dev-Usuario", "dev_admin")
      .send({ name: "Campanha de teste", messageTemplate: "Oi {{nome}}, tudo bem por aí?" });
    expect(campanha.status).toBe(201);
    await devApp
      .post(`/api/campaigns/${campanha.body.id}/contacts`)
      .set("X-Dev-Usuario", "dev_admin")
      .send({ contacts: [{ name: "Maria", phone: "81999991778" }] });
    await devApp
      .patch(`/api/campaigns/${campanha.body.id}`)
      .set("X-Dev-Usuario", "dev_admin")
      .send({ status: "ativa", windowStartHour: 0, windowEndHour: 24 });
    const disparo = await devApp
      .post(`/api/campaigns/${campanha.body.id}/dispatch`)
      .set("X-Dev-Usuario", "dev_admin");
    expect(disparo.status).toBe(200);
    expect(disparo.body.sent).toBe(1);
    const contato = await app.banco.sql.query("select status from contacts where campaign_id = $1", [campanha.body.id]);
    expect(contato.rows[0].status).toBe("enviado");
    Object.assign(ambiente, original);
  });
});
