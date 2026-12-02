import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { iniciarApp, type AppDeTeste } from "./apoio";

const ALERTA = "5581900000099";
const DIA = 24 * 3600 * 1000;

let app: AppDeTeste;
let provedor: ReturnType<typeof vi.fn>;

beforeAll(async () => {
  app = await iniciarApp({
    variaveis: {
      WHATSAPP_PROVIDER: "evolution",
      EVOLUTION_API_URL: "https://evolution.exemplo.test",
      EVOLUTION_API_KEY: "chave-de-teste",
      EVOLUTION_INSTANCE: "instancia-teste",
      PYX_ALERT_WHATSAPP: ALERTA,
    },
  });
  provedor = vi.fn(async () => new Response(JSON.stringify({ key: { id: "id-do-provedor" } }), { status: 200 }));
  vi.stubGlobal("fetch", provedor);
});

afterAll(async () => {
  await app.encerrar();
});

afterEach(async () => {
  await app.banco.sql.query("update empresas set situacao = 'ativa', assinatura_vence_em = null where slug = 'pyx'");
});

type Linha = Record<string, any>;

async function consultar(sql: string, valores: unknown[] = []): Promise<Linha[]> {
  return (await app.banco.sql.query(sql, valores)).rows;
}

function mensagem(telefone: string, texto: string) {
  return {
    event: "messages.upsert",
    data: {
      key: { remoteJid: `${telefone}@s.whatsapp.net`, fromMe: false },
      pushName: "Ana Teste",
      message: { conversation: texto },
    },
  };
}

type Situacao = "vencida" | "suspensa" | "em dia";

async function comEmpresa<T>(situacao: Situacao, fn: () => Promise<T>): Promise<T> {
  if (situacao === "vencida") {
    await app.banco.sql.query("update empresas set assinatura_vence_em = now() - interval '1 second' where slug = 'pyx'");
  } else if (situacao === "suspensa") {
    await app.banco.sql.query("update empresas set situacao = 'suspensa' where slug = 'pyx'");
  }
  return await fn();
}

async function falasDaConversa(canal: string, chave: string): Promise<Array<{ direction: string; body: string }>> {
  return (await consultar(
    `select m.direction, m.body from messages m join conversations c on c.id = m.conversation_id
      where c.channel = $1 and c.contact_key = $2 order by m.id`,
    [canal, chave],
  )) as Array<{ direction: string; body: string }>;
}

describe("assinatura vencida: robô do WhatsApp", () => {
  it("a mensagem fica gravada, o robô não responde e nada é enviado, nem para o SAIR", async () => {
    provedor.mockClear();
    await comEmpresa("vencida", async () => {
      const oi = await app.anonimo.post("/api/webhooks/whatsapp?token=teste").send(mensagem("5581999995001", "oi"));
      const sair = await app.anonimo.post("/api/webhooks/whatsapp?token=teste").send(mensagem("5581999995002", "SAIR"));
      expect([oi.status, sair.status]).toEqual([200, 200]);
    });

    expect(provedor).not.toHaveBeenCalled();
    expect(await falasDaConversa("whatsapp", "5581999995001")).toEqual([{ direction: "entrada", body: "oi" }]);
    expect(await falasDaConversa("whatsapp", "5581999995002")).toEqual([{ direction: "entrada", body: "SAIR" }]);
    expect(await consultar("select phone from opt_outs where phone = '5581999995002'")).toHaveLength(1);
  });

  it("renovada a assinatura, o robô volta a responder", async () => {
    provedor.mockClear();
    await app.banco.sql.query("update empresas set assinatura_vence_em = now() + interval '1 day' where slug = 'pyx'");
    const res = await app.anonimo.post("/api/webhooks/whatsapp?token=teste").send(mensagem("5581999995003", "oi"));
    expect(res.status).toBe(200);
    expect(provedor).toHaveBeenCalled();
    const falas = await falasDaConversa("whatsapp", "5581999995003");
    expect(falas.map((f) => f.direction)).toEqual(["entrada", "saida"]);
  });
});

describe("assinatura vencida: chat do site", () => {
  it("a mensagem do visitante fica gravada e o robô não responde", async () => {
    provedor.mockClear();
    const sessao = "sessao-vencida-5010";
    const res = await comEmpresa("vencida", () =>
      app.anonimo.post("/api/chat/messages").send({ sessionId: sessao, message: "oi" }),
    );

    expect(res.status).toBe(200);
    expect(provedor).not.toHaveBeenCalled();
    expect(await falasDaConversa("site", sessao)).toEqual([{ direction: "entrada", body: "oi" }]);
  });

  it("em dia, o robô responde e grava a resposta (o controle funciona)", async () => {
    const sessao = "sessao-em-dia-5011";
    const res = await app.anonimo.post("/api/chat/messages").send({ sessionId: sessao, message: "oi" });
    expect(res.status).toBe(200);
    expect((await falasDaConversa("site", sessao)).map((f) => f.direction)).toEqual(["entrada", "saida"]);
  });
});

describe("aviso de conta alta pelo formulário do site", () => {
  async function formulario(telefone: string) {
    return app.anonimo.post("/api/leads").send({
      name: "Conta Alta Teste",
      phone: telefone,
      customerType: "CNPJ",
      state: "PE",
      city: "Recife",
      averageBill: 6000,
      estimatedMonthlySavings: 1200,
      estimatedAnnualSavings: 14400,
      consentAccepted: true,
      consentText: "Autorizo o contato comercial conforme a LGPD.",
    });
  }

  it("em dia, o aviso sai para o número de alerta (o espião funciona)", async () => {
    provedor.mockClear();
    const res = await formulario("(81) 99999-5020");
    expect(res.status).toBe(201);
    expect(provedor).toHaveBeenCalledTimes(1);
  });

  for (const situacao of ["vencida", "suspensa"] as const) {
    it(`empresa ${situacao}: o lead é gravado, mas o aviso automático não sai`, async () => {
      provedor.mockClear();
      const telefone = situacao === "vencida" ? "(81) 99999-5021" : "(81) 99999-5022";
      const res = await comEmpresa(situacao, () => formulario(telefone));

      expect(res.status).toBe(201);
      const leads = await consultar("select id, average_bill from leads where id = $1", [res.body.id]);
      expect(leads).toHaveLength(1);
      expect(provedor).not.toHaveBeenCalled();
    });
  }
});
