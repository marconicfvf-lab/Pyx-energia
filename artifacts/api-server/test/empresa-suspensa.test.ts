import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { iniciarApp, type AppDeTeste } from "./apoio";

let app: AppDeTeste;
let provedor: ReturnType<typeof vi.fn>;

beforeAll(async () => {
  app = await iniciarApp({
    variaveis: {
      WHATSAPP_PROVIDER: "evolution",
      EVOLUTION_API_URL: "https://evolution.exemplo.test",
      EVOLUTION_API_KEY: "chave-de-teste",
      EVOLUTION_INSTANCE: "instancia-teste",
    },
  });
  provedor = vi.fn(async () => new Response(JSON.stringify({ key: { id: "id-do-provedor" } }), { status: 200 }));
  vi.stubGlobal("fetch", provedor);
});

afterAll(async () => {
  await app.encerrar();
});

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

async function comEmpresaSuspensa<T>(fn: () => Promise<T>): Promise<T> {
  await app.banco.sql.query("update empresas set situacao = 'suspensa' where slug = 'pyx'");
  try {
    return await fn();
  } finally {
    await app.banco.sql.query("update empresas set situacao = 'ativa' where slug = 'pyx'");
  }
}

describe("empresa suspensa", () => {
  it("o provedor de WhatsApp não é chamado nem para responder nem para o SAIR", async () => {
    provedor.mockClear();
    await comEmpresaSuspensa(async () => {
      const oi = await app.anonimo.post("/api/webhooks/whatsapp?token=teste").send(mensagem("5581999994001", "oi"));
      const sair = await app.anonimo.post("/api/webhooks/whatsapp?token=teste").send(mensagem("5581999994002", "SAIR"));
      expect([oi.status, sair.status]).toEqual([200, 200]);
    });
    expect(provedor).not.toHaveBeenCalled();
  });

  it("empresa ativa chama o provedor (o espião funciona)", async () => {
    provedor.mockClear();
    const res = await app.anonimo.post("/api/webhooks/whatsapp?token=teste").send(mensagem("5581999994003", "oi"));
    expect(res.status).toBe(200);
    expect(provedor).toHaveBeenCalled();
    const [url] = provedor.mock.calls[0] as [string];
    expect(url).toBe("https://evolution.exemplo.test/message/sendText/instancia-teste");
  });
});
