import request from "supertest";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { iniciarApp, type AppDeTeste } from "./apoio";

let app: AppDeTeste;

// 12:00 em America/Recife (UTC-3), dentro da janela padrão das 9h às 18h.
const MEIO_DIA = new Date("2031-06-10T15:00:00.000Z");
// 22:00 em America/Recife, fora da janela padrão.
const NOITE = new Date("2031-06-11T01:00:00.000Z");

beforeAll(async () => {
  app = await iniciarApp();
});

afterAll(async () => {
  await app.encerrar();
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(MEIO_DIA);
});

afterEach(async () => {
  vi.useRealTimers();
  await app.banco.sql.query("update campaigns set status = 'pausada' where status = 'ativa'");
});

type Linha = Record<string, any>;

async function consultar(sql: string, valores: unknown[] = []): Promise<Linha[]> {
  return (await app.banco.sql.query(sql, valores)).rows;
}

const TEMPLATE = "Oi {{nome}}, aqui é a PYX Energia. Posso mostrar quanto você economiza em {{cidade}}?";

async function criarCampanha(sobrescrever: Record<string, unknown> = {}): Promise<Linha> {
  const res = await app.agente
    .post("/api/campaigns")
    .send({ name: "Campanha Teste", messageTemplate: TEMPLATE, ...sobrescrever });
  expect(res.status).toBe(201);
  return res.body;
}

async function importar(
  campanhaId: number,
  contatos: Array<{ name: string; phone: string; city?: string }>,
): Promise<Linha> {
  const res = await app.agente.post(`/api/campaigns/${campanhaId}/contacts`).send({ contacts: contatos });
  expect(res.status).toBe(201);
  return res.body;
}

async function ativar(campanhaId: number): Promise<void> {
  const res = await app.agente.patch(`/api/campaigns/${campanhaId}`).send({ status: "ativa" });
  expect(res.status).toBe(200);
}

async function disparar(campanhaId: number): Promise<Linha> {
  const res = await app.agente.post(`/api/campaigns/${campanhaId}/dispatch`);
  expect(res.status).toBe(200);
  return res.body;
}

async function contatosDaCampanha(campanhaId: number): Promise<Linha[]> {
  return consultar("select * from contacts where campaign_id = $1 order by id", [campanhaId]);
}

async function enviosDaCampanha(campanhaId: number): Promise<Linha[]> {
  return consultar(
    `select m.* from messages m
       join conversations c on c.id = m.conversation_id
       join contacts k on k.phone = c.contact_key
      where k.campaign_id = $1 and m.direction = 'saida'
      order by m.id`,
    [campanhaId],
  );
}

describe("campanha: criação e importação de contatos", () => {
  it("cria a campanha em rascunho com os limites padrão", async () => {
    const campanha = await criarCampanha();

    expect(campanha).toMatchObject({
      name: "Campanha Teste",
      messageTemplate: TEMPLATE,
      status: "rascunho",
      dailyLimit: 80,
      minIntervalSeconds: 90,
      windowStartHour: 9,
      windowEndHour: 18,
      lastSentAt: null,
    });
    const lista = await app.agente.get("/api/campaigns");
    expect((lista.body as Array<{ id: number }>).map((c) => c.id)).toContain(campanha.id);
  });

  it("exige login e dados válidos para criar", async () => {
    const semLogin = await app.anonimo.post("/api/campaigns").send({ name: "Campanha Teste", messageTemplate: TEMPLATE });
    const invalida = await app.agente.post("/api/campaigns").send({ name: "x", messageTemplate: "curta" });

    expect(semLogin.status).toBe(401);
    expect(invalida.status).toBe(400);
  });

  it("importa de lista e de CSV, normalizando telefones e contando duplicados, inválidos e descadastrados", async () => {
    const campanha = await criarCampanha({ name: "Importação Teste" });
    await app.banco.sql.query("insert into opt_outs (phone, reason) values ('5581999990204', 'teste')");

    const res = await app.agente.post(`/api/campaigns/${campanha.id}/contacts`).send({
      csv: "nome;telefone;cidade\nCarla Teste;81 99999-0203;Olinda",
      contacts: [
        { name: "Ana Teste", phone: "(81) 99999-0201", city: "Recife" },
        { name: "Ana Teste Repetida", phone: "+55 81 99999-0201" },
        { name: "Bruno Teste", phone: "81999990202" },
        { name: "Dora Teste", phone: "81 99999-0204" },
        { name: "Sem Número", phone: "12345678" },
      ],
    });

    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      imported: 3,
      duplicates: 1,
      invalid: 1,
      optedOut: 1,
      errors: ["Telefone inválido: 12345678"],
    });
    const contatos = await contatosDaCampanha(campanha.id);
    expect(contatos.map((c) => [c.name, c.phone, c.city, c.status])).toEqual([
      ["Carla Teste", "5581999990203", "Olinda", "novo"],
      ["Ana Teste", "5581999990201", "Recife", "novo"],
      ["Bruno Teste", "5581999990202", null, "novo"],
    ]);
    const lista = await app.agente.get(`/api/campaigns/${campanha.id}/contacts`);
    expect(lista.status).toBe(200);
    expect(lista.body).toHaveLength(3);
  });

  it("recusa importação vazia (400) e campanha inexistente (404)", async () => {
    const campanha = await criarCampanha({ name: "Importação Vazia Teste" });

    const vazia = await app.agente.post(`/api/campaigns/${campanha.id}/contacts`).send({ csv: "" });
    const inexistente = await app.agente
      .post("/api/campaigns/999999/contacts")
      .send({ contacts: [{ name: "Ana Teste", phone: "81 99999-0201" }] });

    expect(vazia.status).toBe(400);
    expect(vazia.body).toEqual({ error: "Nenhum contato válido encontrado" });
    expect(inexistente.status).toBe(404);
  });
});

describe("campanha: disparo", () => {
  it("dentro da janela envia um contato: mensagem, lead, atividade e marcações", async () => {
    const campanha = await criarCampanha({ name: "Disparo Teste", dailyLimit: 10, minIntervalSeconds: 60 });
    await importar(campanha.id, [
      { name: "Ana Teste", phone: "81 99999-0301", city: "Recife" },
      { name: "Bruno Teste", phone: "81 99999-0302" },
    ]);
    await ativar(campanha.id);

    const resultado = await disparar(campanha.id);

    expect(resultado).toEqual({ sent: 1, skipped: 0, remaining: 1, reason: null });
    const [primeiro, segundo] = await contatosDaCampanha(campanha.id);
    expect(primeiro).toMatchObject({ name: "Ana Teste", status: "enviado" });
    expect(primeiro.sent_at.toISOString()).toBe(MEIO_DIA.toISOString());
    expect(segundo).toMatchObject({ name: "Bruno Teste", status: "novo", sent_at: null });
    const envios = await enviosDaCampanha(campanha.id);
    expect(envios).toHaveLength(1);
    expect(envios[0]).toMatchObject({ from_agent: true });
    expect(envios[0].body).toBe(
      "Oi Ana, aqui é a PYX Energia. Posso mostrar quanto você economiza em Recife?\n\nSe não quiser receber mensagens, responda SAIR.",
    );
    expect(envios[0].provider_message_id).toMatch(/^log-\d+$/);
    const lead = (await consultar("select * from leads where phone = '5581999990301'"))[0];
    expect(lead).toMatchObject({ name: "Ana Teste", source: "campanha:Disparo Teste", origem: "campanha", city: "Recife" });
    expect(primeiro.lead_id).toBe(lead.id);
    const atividades = await consultar("select type, content from activities where lead_id = $1", [lead.id]);
    expect(atividades).toEqual([
      { type: "whatsapp", content: `Campanha "Disparo Teste" enviada: ${envios[0].body}` },
    ]);
    const conversa = (await consultar("select lead_id from conversations where contact_key = '5581999990301'"))[0];
    expect(conversa.lead_id).toBe(lead.id);
    const campanhaNoBanco = (await consultar("select last_sent_at from campaigns where id = $1", [campanha.id]))[0];
    expect(campanhaNoBanco.last_sent_at.toISOString()).toBe(MEIO_DIA.toISOString());
  });

  it("respeita o limite diário", async () => {
    const campanha = await criarCampanha({ name: "Limite Teste", dailyLimit: 1, minIntervalSeconds: 5 });
    await importar(campanha.id, [
      { name: "Ana Teste", phone: "81 99999-0311" },
      { name: "Bruno Teste", phone: "81 99999-0312" },
    ]);
    await ativar(campanha.id);

    const primeiro = await disparar(campanha.id);
    vi.setSystemTime(new Date(MEIO_DIA.getTime() + 60_000));
    const segundo = await disparar(campanha.id);

    expect(primeiro).toMatchObject({ sent: 1, remaining: 1, reason: null });
    expect(segundo).toEqual({ sent: 0, skipped: 0, remaining: 1, reason: "Limite diário atingido" });
    expect(await enviosDaCampanha(campanha.id)).toHaveLength(1);
    expect((await contatosDaCampanha(campanha.id)).map((c) => c.status)).toEqual(["enviado", "novo"]);
  });

  it("respeita o intervalo mínimo entre mensagens", async () => {
    const campanha = await criarCampanha({ name: "Intervalo Teste", dailyLimit: 10, minIntervalSeconds: 60 });
    await importar(campanha.id, [
      { name: "Ana Teste", phone: "81 99999-0321" },
      { name: "Bruno Teste", phone: "81 99999-0322" },
      { name: "Carla Teste", phone: "81 99999-0323" },
    ]);
    await ativar(campanha.id);

    const primeiro = await disparar(campanha.id);
    vi.setSystemTime(new Date(MEIO_DIA.getTime() + 30_000));
    const cedo = await disparar(campanha.id);
    expect(await enviosDaCampanha(campanha.id)).toHaveLength(1);
    vi.setSystemTime(new Date(MEIO_DIA.getTime() + 61_000));
    const depois = await disparar(campanha.id);

    expect(primeiro).toMatchObject({ sent: 1, remaining: 2 });
    expect(cedo).toEqual({
      sent: 0,
      skipped: 0,
      remaining: 2,
      reason: "Aguardando o intervalo mínimo entre mensagens",
    });
    expect(depois).toMatchObject({ sent: 1, remaining: 1, reason: null });
    expect((await contatosDaCampanha(campanha.id)).map((c) => c.status)).toEqual(["enviado", "enviado", "novo"]);
  });

  it("fora da janela de horário não envia nada", async () => {
    const campanha = await criarCampanha({ name: "Janela Teste", minIntervalSeconds: 5 });
    await importar(campanha.id, [{ name: "Ana Teste", phone: "81 99999-0331" }]);
    await ativar(campanha.id);
    vi.setSystemTime(NOITE);

    const resultado = await disparar(campanha.id);

    expect(resultado).toEqual({
      sent: 0,
      skipped: 0,
      remaining: 1,
      reason: "Fora da janela de horário comercial",
    });
    expect(await enviosDaCampanha(campanha.id)).toHaveLength(0);
    const campanhaNoBanco = (await consultar("select last_sent_at from campaigns where id = $1", [campanha.id]))[0];
    expect(campanhaNoBanco.last_sent_at).toBeNull();
  });

  it("campanha que não está ativa não envia; sem contatos pendentes ela é concluída", async () => {
    const campanha = await criarCampanha({ name: "Estado Teste", minIntervalSeconds: 5 });
    await importar(campanha.id, [{ name: "Ana Teste", phone: "81 99999-0341" }]);

    const rascunho = await disparar(campanha.id);
    await ativar(campanha.id);
    await disparar(campanha.id);
    vi.setSystemTime(new Date(MEIO_DIA.getTime() + 60_000));
    const esgotada = await disparar(campanha.id);

    expect(rascunho).toEqual({ sent: 0, skipped: 0, remaining: 1, reason: "Campanha não está ativa" });
    expect(esgotada).toEqual({
      sent: 0,
      skipped: 0,
      remaining: 0,
      reason: "Todos os contatos já foram trabalhados",
    });
    const campanhaNoBanco = (await consultar("select status from campaigns where id = $1", [campanha.id]))[0];
    expect(campanhaNoBanco.status).toBe("concluida");
  });

  it("exige login e responde 404 para campanha inexistente", async () => {
    const semLogin = await app.anonimo.post("/api/campaigns/1/dispatch");
    const inexistente = await app.agente.post("/api/campaigns/999999/dispatch");

    expect(semLogin.status).toBe(401);
    expect(inexistente.status).toBe(404);
    expect(inexistente.body).toEqual({ error: "Campanha não encontrada" });
  });
});

describe("campanha: descadastro", () => {
  it("quem respondeu SAIR depois da importação não recebe e libera a vez do próximo", async () => {
    const campanha = await criarCampanha({ name: "Descadastro Teste", dailyLimit: 1, minIntervalSeconds: 5 });
    await importar(campanha.id, [
      { name: "Ana Teste", phone: "81 99999-0351" },
      { name: "Bruno Teste", phone: "81 99999-0352" },
    ]);
    await ativar(campanha.id);

    const sair = await app.anonimo
      .post("/api/webhooks/whatsapp?token=teste")
      .send({
        event: "messages.upsert",
        data: {
          key: { remoteJid: "5581999990351@s.whatsapp.net", fromMe: false },
          pushName: "Ana Teste",
          message: { conversation: "SAIR" },
        },
      });
    const resultado = await disparar(campanha.id);

    expect(sair.status).toBe(200);
    expect(resultado).toEqual({ sent: 1, skipped: 0, remaining: 0, reason: null });
    const [ana, bruno] = await contatosDaCampanha(campanha.id);
    expect(ana).toMatchObject({ status: "optout", sent_at: null });
    expect(bruno).toMatchObject({ status: "enviado" });
    const envios = await enviosDaCampanha(campanha.id);
    expect(envios.some((m) => m.body.startsWith("Oi Ana"))).toBe(false);
    expect(envios.some((m) => m.body.startsWith("Oi Bruno"))).toBe(true);
  });

  it("descadastro registrado depois da importação é visto no disparo, devolve o intervalo e o próximo recebe", async () => {
    const campanha = await criarCampanha({ name: "Descadastro Tardio Teste", dailyLimit: 1, minIntervalSeconds: 300 });
    await importar(campanha.id, [
      { name: "Ana Teste", phone: "81 99999-0361" },
      { name: "Bruno Teste", phone: "81 99999-0362" },
    ]);
    await ativar(campanha.id);
    await app.banco.sql.query("insert into opt_outs (phone, reason) values ('5581999990361', 'teste')");

    const primeiro = await disparar(campanha.id);

    expect(primeiro).toEqual({
      sent: 0,
      skipped: 1,
      remaining: 1,
      reason: "Contato na lista de opt-out",
    });
    let [ana, bruno] = await contatosDaCampanha(campanha.id);
    expect(ana).toMatchObject({ status: "optout", sent_at: null });
    expect(bruno).toMatchObject({ status: "novo" });
    const campanhaNoBanco = (await consultar("select last_sent_at from campaigns where id = $1", [campanha.id]))[0];
    expect(campanhaNoBanco.last_sent_at).toBeNull();
    expect(await enviosDaCampanha(campanha.id)).toHaveLength(0);

    const segundo = await disparar(campanha.id);

    expect(segundo).toMatchObject({ sent: 1, remaining: 0, reason: null });
    [ana, bruno] = await contatosDaCampanha(campanha.id);
    expect(ana.status).toBe("optout");
    expect(bruno.status).toBe("enviado");
    expect(await enviosDaCampanha(campanha.id)).toHaveLength(1);
  });
});

describe("GET/POST /api/cron/campaigns", () => {
  it("duas chamadas simultâneas resultam em exatamente um envio", async () => {
    const campanha = await criarCampanha({ name: "Cron Teste", dailyLimit: 10, minIntervalSeconds: 300 });
    await importar(campanha.id, [
      { name: "Ana Teste", phone: "81 99999-0371" },
      { name: "Bruno Teste", phone: "81 99999-0372" },
      { name: "Carla Teste", phone: "81 99999-0373" },
    ]);
    await ativar(campanha.id);

    const respostas = await Promise.all([
      app.anonimo.get("/api/cron/campaigns").set("authorization", "Bearer teste"),
      app.anonimo.post("/api/cron/campaigns").query({ token: "teste" }),
      app.anonimo.get("/api/cron/campaigns").query({ token: "teste" }),
    ]);

    expect(respostas.map((r) => r.status)).toEqual([200, 200, 200]);
    expect(respostas.map((r) => r.body)).toEqual([{ ok: true }, { ok: true }, { ok: true }]);
    expect((await contatosDaCampanha(campanha.id)).map((c) => c.status)).toEqual(["enviado", "novo", "novo"]);
    expect(await enviosDaCampanha(campanha.id)).toHaveLength(1);
    const atividades = await consultar(
      "select 1 from activities where type = 'whatsapp' and content like 'Campanha \"Cron Teste\"%'",
    );
    expect(atividades).toHaveLength(1);
  });

  it("sem segredo ou com segredo errado responde 401 e não envia", async () => {
    const campanha = await criarCampanha({ name: "Cron Segredo Teste", minIntervalSeconds: 5 });
    await importar(campanha.id, [{ name: "Ana Teste", phone: "81 99999-0381" }]);
    await ativar(campanha.id);

    const semSegredo = await app.anonimo.get("/api/cron/campaigns");
    const errado = await app.anonimo.get("/api/cron/campaigns").set("authorization", "Bearer errado");
    const queryErrada = await app.anonimo.post("/api/cron/campaigns").query({ token: "errado" });

    expect(semSegredo.status).toBe(401);
    expect(semSegredo.body).toEqual({ error: "Token de cron inválido" });
    expect(errado.status).toBe(401);
    expect(queryErrada.status).toBe(401);
    expect((await contatosDaCampanha(campanha.id)).map((c) => c.status)).toEqual(["novo"]);
    expect(await enviosDaCampanha(campanha.id)).toHaveLength(0);
  });

  it("com o segredo certo roda o ciclo e envia; outros métodos respondem 405", async () => {
    const campanha = await criarCampanha({ name: "Cron Certo Teste", minIntervalSeconds: 5 });
    await importar(campanha.id, [{ name: "Ana Teste", phone: "81 99999-0391" }]);
    await ativar(campanha.id);

    const metodo = await app.anonimo.put("/api/cron/campaigns").query({ token: "teste" });
    const ok = await app.anonimo.get("/api/cron/campaigns").set("authorization", "Bearer teste");

    expect(metodo.status).toBe(405);
    expect(ok.status).toBe(200);
    expect((await contatosDaCampanha(campanha.id)).map((c) => c.status)).toEqual(["enviado"]);
  });

  it("com CRON_SECRET vazio o endpoint não existe (404), mesmo com token", async () => {
    const original = process.env.CRON_SECRET;
    vi.resetModules();
    process.env.CRON_SECRET = "";
    try {
      const { criarApp } = await import("../src/app");
      const semSegredo = request(criarApp({ autenticar: () => null }));

      const comToken = await semSegredo.get("/api/cron/campaigns").query({ token: "teste" });
      const comBearer = await semSegredo.post("/api/cron/campaigns").set("authorization", "Bearer teste");

      expect(comToken.status).toBe(404);
      expect(comToken.body).toEqual({ error: "Cron desabilitado" });
      expect(comBearer.status).toBe(404);
    } finally {
      process.env.CRON_SECRET = original;
      await (await import("@workspace/db")).encerrarConexoes();
    }
  });
});
