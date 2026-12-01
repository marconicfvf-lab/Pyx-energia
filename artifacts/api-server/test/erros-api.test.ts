import { randomBytes } from "node:crypto";
import request from "supertest";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { aplicarMigracoes } from "@workspace/db/migrar";
import { clerkFalso, iniciarBanco, vincularUsuario, type BancoDeTeste } from "./apoio";

let banco: BancoDeTeste;
const urlOriginal = () => banco.url;

beforeAll(async () => {
  banco = await iniciarBanco();
});

afterEach(async () => {
  const bd = await import("@workspace/db");
  await bd.encerrarConexoes();
  process.env.DATABASE_URL = urlOriginal();
  vi.restoreAllMocks();
});

afterAll(async () => {
  await banco.destruir();
  vi.unstubAllGlobals();
});

async function appCom(url: string, clerkUserId: string | null = null) {
  const anterior = await import("@workspace/db");
  await anterior.encerrarConexoes();
  process.env.DATABASE_URL = url;
  vi.resetModules();
  const { criarApp } = await import("../src/app");
  const { logger } = await import("../src/lib/logger");
  return { agente: request(criarApp({ autenticar: () => clerkUserId, clerk: clerkFalso() })), logger };
}

const MENSAGEM = {
  event: "messages.upsert",
  data: {
    key: { remoteJid: "5581999992001@s.whatsapp.net", fromMe: false },
    pushName: "Ana Teste",
    message: { conversation: "oi" },
  },
};

describe("banco fora do ar", () => {
  it("guarda responde 503 banco_indisponivel, sem guardar em cache, e o webhook responde 200", async () => {
    const nome = `pyx_teste_${randomBytes(6).toString("hex")}`;
    const alvo = new URL(banco.url);
    alvo.pathname = `/${nome}`;
    const { agente, logger } = await appCom(alvo.toString());
    const erros = vi.spyOn(logger, "error");

    const leads = await agente.get("/api/leads");
    const formulario = await agente.post("/api/leads").send({});
    const webhook = await agente.post("/api/webhooks/whatsapp?token=teste").send(MENSAGEM);

    expect(leads.status).toBe(503);
    expect(leads.body).toEqual({ erro: "banco_indisponivel", error: expect.any(String) });
    expect(formulario.status).toBe(503);
    expect(webhook.status).toBe(200);
    expect(webhook.body).toEqual({ received: true });
    expect(JSON.stringify(erros.mock.calls)).not.toContain("5581999992001");

    await banco.sql.query(`create database ${nome} owner pyx_dono_teste`);
    try {
      await aplicarMigracoes(alvo.toString());
      const depois = await agente.get("/api/healthz");
      const anonimo = await agente.get("/api/leads");
      expect(depois.status).toBe(200);
      expect(anonimo.status).toBe(401);
    } finally {
      const bd = await import("@workspace/db");
      await bd.encerrarConexoes();
      await banco.sql.query(`drop database if exists ${nome} with (force)`);
    }
  });
});

describe("tratador central de erros", () => {
  it("responde 500 erro_interno e registra só nome, código e rota, sem os parâmetros da consulta", async () => {
    const telefone = "5581999992002";
    const { rows } = await banco.sql.query("select id from empresas where slug = 'pyx'");
    await vincularUsuario(banco, "admin_erro", rows[0].id as number, "administrador");
    await banco.sql.query("insert into leads (name, phone) values ('Lead Erro', $1)", [telefone]);
    await banco.sql.query("alter table leads rename column notes to notes_quebrada");
    try {
      const { agente, logger } = await appCom(banco.url, "admin_erro");
      const erros = vi.spyOn(logger, "error");

      const res = await agente.get(`/api/leads?search=${telefone}`);

      expect(res.status).toBe(500);
      expect(res.body).toEqual({ erro: "erro_interno", error: "Erro interno." });
      expect(erros).toHaveBeenCalledTimes(1);
      const [dados] = erros.mock.calls[0] as [Record<string, unknown>];
      expect(dados).toEqual({ nome: expect.any(String), code: "42703", rota: "/api/leads" });
      expect(JSON.stringify(erros.mock.calls)).not.toContain(telefone);
    } finally {
      await banco.sql.query("alter table leads rename column notes_quebrada to notes");
    }
  });
});
