import request from "supertest";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { criarBancoDeTeste } from "@workspace/db/teste";
import { clerkFalso, criarEmpresa, iniciarApp, vincularUsuario, type AppDeTeste } from "./apoio";

type Linha = Record<string, any>;

let app: AppDeTeste;
let empresaA: number;
let empresaB: number;
let empresaSuspensa: number;
let empresaVencida: number;
let leadA: number;
let leadB: number;
let documentoB: number;
let leadVencida: number;

// 12:00 em America/Recife, dentro da janela padrão das campanhas.
const MEIO_DIA = new Date("2031-06-10T15:00:00.000Z");

async function consultar(sql: string, valores: unknown[] = []): Promise<Linha[]> {
  return (await app.banco.sql.query(sql, valores)).rows;
}

async function inserirLead(empresaId: number, nome: string, telefone: string): Promise<number> {
  const [linha] = await consultar(
    "insert into leads (empresa_id, name, phone) values ($1, $2, $3) returning id",
    [empresaId, nome, telefone],
  );
  return linha.id;
}

beforeAll(async () => {
  app = await iniciarApp({
    variaveis: { EMPRESA_PADRAO_SLUG: "empresa-a", SUPER_ADMIN_EMAILS: "superteste@exemplo.test" },
  });
  empresaA = await criarEmpresa(app.banco, "empresa-a");
  empresaB = await criarEmpresa(app.banco, "empresa-b");
  empresaSuspensa = await criarEmpresa(app.banco, "empresa-suspensa", { situacao: "suspensa" });
  empresaVencida = await criarEmpresa(app.banco, "empresa-vencida", {
    assinaturaVenceEm: new Date(Date.now() - 86_400_000),
  });

  await vincularUsuario(app.banco, "admin_a", empresaA, "administrador");
  await vincularUsuario(app.banco, "admin_b", empresaB, "administrador");
  await vincularUsuario(app.banco, "vendedor_a", empresaA, "vendedor");
  await vincularUsuario(app.banco, "membro_ab", empresaA, "administrador");
  await vincularUsuario(app.banco, "membro_ab", empresaB, "administrador");
  await vincularUsuario(app.banco, "admin_suspensa", empresaSuspensa, "administrador");
  await vincularUsuario(app.banco, "admin_vencida", empresaVencida, "administrador");

  leadA = await inserirLead(empresaA, "Lead A Teste", "5581999991001");
  leadB = await inserirLead(empresaB, "Lead B Teste", "5581999991002");
  leadVencida = await inserirLead(empresaVencida, "Lead Vencida Teste", "5581999991003");
  const [documento] = await consultar(
    `insert into lead_documents (empresa_id, lead_id, kind, mime_type, file_name, content)
     values ($1, $2, 'fatura', 'application/pdf', 'fatura-b.pdf', '\\x255044462d'::bytea) returning id`,
    [empresaB, leadB],
  );
  documentoB = documento.id;
});

afterAll(async () => {
  await app.encerrar();
});

afterEach(() => {
  vi.useRealTimers();
});

const ROTAS_DE_DADOS: Array<["get" | "post" | "patch", string]> = [
  ["get", "/api/leads"],
  ["get", "/api/leads/1"],
  ["patch", "/api/leads/1"],
  ["get", "/api/leads/1/activities"],
  ["post", "/api/leads/1/activities"],
  ["get", "/api/leads/1/tasks"],
  ["post", "/api/leads/1/tasks"],
  ["patch", "/api/tasks/1"],
  ["get", "/api/leads/1/documents"],
  ["get", "/api/documents/1/download"],
  ["get", "/api/dashboard/kpis"],
  ["get", "/api/conversations"],
  ["get", "/api/conversations/1"],
  ["patch", "/api/conversations/1"],
  ["post", "/api/conversations/1/messages"],
  ["get", "/api/campaigns"],
  ["post", "/api/campaigns"],
  ["patch", "/api/campaigns/1"],
  ["get", "/api/campaigns/1/contacts"],
  ["post", "/api/campaigns/1/contacts"],
  ["post", "/api/campaigns/1/dispatch"],
];

describe("acesso às rotas de dados", () => {
  it("usuário logado sem vínculo recebe 403 sem_acesso em todas as rotas de dados", async () => {
    const semVinculo = app.comoUsuario("sem_vinculo");
    for (const [metodo, rota] of ROTAS_DE_DADOS) {
      const res = await semVinculo[metodo](rota).send({});
      expect({ rota: `${metodo} ${rota}`, status: res.status, erro: res.body.erro }).toEqual({
        rota: `${metodo} ${rota}`,
        status: 403,
        erro: "sem_acesso",
      });
    }
    const [usuario] = await consultar("select id from usuarios where clerk_user_id = 'sem_vinculo'");
    expect(usuario).toBeDefined();
  });

  it("administrador da empresa A lista só os leads de A", async () => {
    const res = await app.comoUsuario("admin_a").get("/api/leads");

    expect(res.status).toBe(200);
    const ids = (res.body as Array<{ id: number }>).map((l) => l.id);
    expect(ids).toContain(leadA);
    expect(ids).not.toContain(leadB);
    expect(ids).not.toContain(leadVencida);
    const empresas = await consultar("select distinct empresa_id from leads where id = any($1)", [ids]);
    expect(empresas).toEqual([{ empresa_id: empresaA }]);
  });

  it("administrador de A recebe 404 ao pedir, alterar ou baixar documento de lead de B", async () => {
    const adminA = app.comoUsuario("admin_a");

    const detalhe = await adminA.get(`/api/leads/${leadB}`);
    const alteracao = await adminA.patch(`/api/leads/${leadB}`).send({ stage: "perdido" });
    const documentos = await adminA.get(`/api/leads/${leadB}/documents`);
    const download = await adminA.get(`/api/documents/${documentoB}/download`);
    const nota = await adminA.post(`/api/leads/${leadB}/activities`).send({ type: "nota", content: "x" });

    expect(detalhe.status).toBe(404);
    expect(alteracao.status).toBe(404);
    expect(documentos.status).toBe(404);
    expect(download.status).toBe(404);
    expect(nota.status).toBe(404);
    const [lead] = await consultar("select stage from leads where id = $1", [leadB]);
    expect(lead.stage).toBe("novo");
    expect(await consultar("select 1 from activities where lead_id = $1", [leadB])).toHaveLength(0);
  });

  it("membro de A e de B sem cabeçalho recebe 400 empresa_invalida", async () => {
    const membro = app.comoUsuario("membro_ab");

    const semCabecalho = await membro.get("/api/leads");
    const comB = await membro.get("/api/leads").set("X-Empresa-Id", String(empresaB));

    expect(semCabecalho.status).toBe(400);
    expect(semCabecalho.body.erro).toBe("empresa_invalida");
    expect(comB.status).toBe(200);
    const ids = (comB.body as Array<{ id: number }>).map((l) => l.id);
    expect(ids).toContain(leadB);
    expect(ids).not.toContain(leadA);
  });

  it("cabeçalho de empresa de onde não é membro recebe 403 sem_acesso", async () => {
    const res = await app.comoUsuario("admin_a").get("/api/leads").set("X-Empresa-Id", String(empresaB));

    expect(res.status).toBe(403);
    expect(res.body.erro).toBe("sem_acesso");
  });

  it("cabeçalho 'abc' recebe 400 empresa_invalida", async () => {
    const res = await app.comoUsuario("admin_a").get("/api/leads").set("X-Empresa-Id", "abc");

    expect(res.status).toBe(400);
    expect(res.body.erro).toBe("empresa_invalida");
  });

  it("vendedor recebe 403 perfil_sem_permissao em /api/leads", async () => {
    const res = await app.comoUsuario("vendedor_a").get("/api/leads");

    expect(res.status).toBe(403);
    expect(res.body.erro).toBe("perfil_sem_permissao");
  });

  it("empresa suspensa: 403 empresa_suspensa", async () => {
    const res = await app.comoUsuario("admin_suspensa").get("/api/leads");

    expect(res.status).toBe(403);
    expect(res.body.erro).toBe("empresa_suspensa");
  });

  it("assinatura vencida: GET funciona, POST/PATCH respondem 403 assinatura_vencida", async () => {
    const admin = app.comoUsuario("admin_vencida");

    const lista = await admin.get("/api/leads");
    const nota = await admin.post(`/api/leads/${leadVencida}/activities`).send({ type: "nota", content: "x" });
    const alteracao = await admin.patch(`/api/leads/${leadVencida}`).send({ stage: "perdido" });

    expect(lista.status).toBe(200);
    expect((lista.body as Array<{ id: number }>).map((l) => l.id)).toEqual([leadVencida]);
    expect(nota.status).toBe(403);
    expect(nota.body.erro).toBe("assinatura_vencida");
    expect(alteracao.status).toBe(403);
    expect(alteracao.body.erro).toBe("assinatura_vencida");
    const [lead] = await consultar("select stage from leads where id = $1", [leadVencida]);
    expect(lead.stage).toBe("novo");
  });
});

describe("versão do esquema", () => {
  it("banco sem a migração requerida: 503 banco_desatualizado e /api/healthz continua 200", async () => {
    const antigo = await criarBancoDeTeste({ ate: "0003_empresa_nas_tabelas_de_negocio" });
    const urlOriginal = process.env.DATABASE_URL;
    vi.resetModules();
    process.env.DATABASE_URL = antigo.url;
    const bd = await import("@workspace/db");
    try {
      const { criarApp } = await import("../src/app");
      const desatualizado = request(criarApp({ autenticar: () => "admin_a", clerk: clerkFalso() }));

      const leads = await desatualizado.get("/api/leads");
      const formulario = await desatualizado.post("/api/leads").send({});
      const webhook = await desatualizado.post("/api/webhooks/whatsapp?token=teste").send({});
      const saude = await desatualizado.get("/api/healthz");

      expect(leads.status).toBe(503);
      expect(leads.body.erro).toBe("banco_desatualizado");
      expect(formulario.status).toBe(503);
      expect(webhook.status).toBe(503);
      expect(saude.status).toBe(200);
    } finally {
      await bd.encerrarConexoes();
      process.env.DATABASE_URL = urlOriginal;
      await antigo.destruir();
    }
  });
});

describe("canais sem usuário logado", () => {
  it("lead do site entra na empresa do canal", async () => {
    const res = await app.anonimo.post("/api/leads").send({
      name: "Visitante Teste",
      phone: "(81) 99999-1101",
      customerType: "CPF",
      state: "PE",
      city: "Recife",
      averageBill: 800,
      estimatedMonthlySavings: 160,
      estimatedAnnualSavings: 1920,
      consentAccepted: true,
      consentText: "Autorizo o contato comercial conforme a LGPD.",
    });

    expect(res.status).toBe(201);
    const [lead] = await consultar("select empresa_id from leads where id = $1", [res.body.id]);
    expect(lead.empresa_id).toBe(empresaA);
  });

  it("webhook de empresa suspensa grava a mensagem e não gera resposta do robô", async () => {
    const telefone = "5581999991201";
    await consultar("update empresas set situacao = 'suspensa' where id = $1", [empresaA]);
    try {
      const res = await app.anonimo.post("/api/webhooks/whatsapp?token=teste").send({
        event: "messages.upsert",
        data: {
          key: { remoteJid: `${telefone}@s.whatsapp.net`, fromMe: false },
          pushName: "Ana Teste",
          message: { conversation: "oi, quero economizar" },
        },
      });

      expect(res.status).toBe(200);
    } finally {
      await consultar("update empresas set situacao = 'ativa' where id = $1", [empresaA]);
    }
    const mensagens = await consultar(
      `select m.direction, m.body, m.empresa_id from messages m
         join conversations c on c.id = m.conversation_id
        where c.contact_key = $1 order by m.id`,
      [telefone],
    );
    expect(mensagens).toEqual([
      { direction: "entrada", body: "oi, quero economizar", empresa_id: empresaA },
    ]);
  });

  it("empresa suspensa: SAIR registra o descadastro sem resposta do robô", async () => {
    const telefone = "5581999991202";
    await consultar("update empresas set situacao = 'suspensa' where id = $1", [empresaA]);
    try {
      const res = await app.anonimo.post("/api/webhooks/whatsapp?token=teste").send({
        event: "messages.upsert",
        data: {
          key: { remoteJid: `${telefone}@s.whatsapp.net`, fromMe: false },
          pushName: "Ana Teste",
          message: { conversation: "SAIR" },
        },
      });

      expect(res.status).toBe(200);
    } finally {
      await consultar("update empresas set situacao = 'ativa' where id = $1", [empresaA]);
    }
    expect(await consultar("select empresa_id from opt_outs where phone = $1", [telefone])).toEqual([
      { empresa_id: empresaA },
    ]);
    const mensagens = await consultar(
      "select m.direction from messages m join conversations c on c.id = m.conversation_id where c.contact_key = $1",
      [telefone],
    );
    expect(mensagens).toEqual([{ direction: "entrada" }]);
  });

  it("o disparo de campanhas percorre as empresas ativas, cada uma no seu contexto", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(MEIO_DIA);
    const modelo = "Oi {{nome}}, temos uma proposta de energia para {{cidade}}.";

    async function campanhaAtiva(clerkUserId: string, nome: string, telefone: string): Promise<number> {
      const agente = app.comoUsuario(clerkUserId);
      const criada = await agente.post("/api/campaigns").send({ name: nome, messageTemplate: modelo, minIntervalSeconds: 5 });
      expect(criada.status).toBe(201);
      const importada = await agente
        .post(`/api/campaigns/${criada.body.id}/contacts`)
        .send({ contacts: [{ name: `Contato ${nome}`, phone: telefone, city: "Recife" }] });
      expect(importada.status).toBe(201);
      const ativada = await agente.patch(`/api/campaigns/${criada.body.id}`).send({ status: "ativa" });
      expect(ativada.status).toBe(200);
      return criada.body.id;
    }

    const campanhaA = await campanhaAtiva("admin_a", "Campanha A Teste", "81 99999-1301");
    const campanhaB = await campanhaAtiva("admin_b", "Campanha B Teste", "81 99999-1302");
    const [suspensa] = await consultar(
      `insert into campaigns (empresa_id, name, message_template, status, min_interval_seconds)
       values ($1, 'Campanha Suspensa Teste', $2, 'ativa', 5) returning id`,
      [empresaSuspensa, modelo],
    );
    await consultar(
      "insert into contacts (empresa_id, campaign_id, name, phone) values ($1, $2, 'Contato Suspensa', '5581999991303')",
      [empresaSuspensa, suspensa.id],
    );

    const listaA = await app.comoUsuario("admin_a").get("/api/campaigns");
    expect((listaA.body as Array<{ id: number }>).map((c) => c.id)).toEqual([campanhaA]);

    const cron = await app.anonimo.get("/api/cron/campaigns").set("authorization", "Bearer teste");

    expect(cron.status).toBe(200);
    const contatos = await consultar(
      "select campaign_id, empresa_id, status, lead_id from contacts where campaign_id = any($1) order by campaign_id",
      [[campanhaA, campanhaB, suspensa.id]],
    );
    expect(contatos.map((c) => [c.campaign_id, c.empresa_id, c.status])).toEqual([
      [campanhaA, empresaA, "enviado"],
      [campanhaB, empresaB, "enviado"],
      [suspensa.id, empresaSuspensa, "novo"],
    ]);
    const leads = await consultar(
      "select phone, empresa_id, source from leads where phone in ('5581999991301', '5581999991302') order by phone",
    );
    expect(leads).toEqual([
      { phone: "5581999991301", empresa_id: empresaA, source: "campanha:Campanha A Teste" },
      { phone: "5581999991302", empresa_id: empresaB, source: "campanha:Campanha B Teste" },
    ]);
    const conversas = await consultar(
      `select c.contact_key, c.empresa_id, count(m.id)::int as mensagens from conversations c
         join messages m on m.conversation_id = c.id and m.empresa_id = c.empresa_id
        where c.contact_key in ('5581999991301', '5581999991302', '5581999991303')
        group by c.contact_key, c.empresa_id order by c.contact_key`,
    );
    expect(conversas).toEqual([
      { contact_key: "5581999991301", empresa_id: empresaA, mensagens: 1 },
      { contact_key: "5581999991302", empresa_id: empresaB, mensagens: 1 },
    ]);
  });
});

describe("exigirSuperAdmin", () => {
  it("sem login responde 401, usuário comum 403 sem_acesso e o super administrador passa", async () => {
    const express = (await import("express")).default;
    const { exigirSuperAdmin } = await import("../src/middlewares/contexto");
    await consultar(
      "insert into usuarios (clerk_user_id, email, super_admin) values ('super_teste', 'superteste@exemplo.test', true)",
    );
    const montar = (id: string | null) => {
      const mini = express();
      mini.get("/x", exigirSuperAdmin({ autenticar: () => id, clerk: clerkFalso() }), (_req, res) => {
        res.json({ ok: true });
      });
      return request(mini);
    };

    let anonimo, comum, comSuper;
    try {
      anonimo = await montar(null).get("/x");
      comum = await montar("admin_a").get("/x");
      comSuper = await montar("super_teste").get("/x");
    } finally {
      await (await import("@workspace/db")).encerrarConexoes();
    }

    expect(anonimo.status).toBe(401);
    expect(comum.status).toBe(403);
    expect(comum.body.erro).toBe("sem_acesso");
    expect(comSuper.status).toBe(200);
  });
});
