import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { criarEmpresa, iniciarApp, type AppDeTeste } from "./apoio";

let app: AppDeTeste;
let podeEnviar: typeof import("../src/services/empresaDoCanal").empresaPodeEnviarAutomaticamente;
let assinaturaVencida: typeof import("../src/services/identidade").assinaturaVencida;
let runCampaignPass: typeof import("../src/services/campaigns").runCampaignPass;

// 12:00 em America/Recife, dentro da janela padrão das campanhas.
const MEIO_DIA = new Date("2031-06-10T15:00:00.000Z");
const SEGUNDO = 1000;

beforeAll(async () => {
  app = await iniciarApp({ variaveis: { EMPRESA_PADRAO_SLUG: "pyx" } });
  ({ empresaPodeEnviarAutomaticamente: podeEnviar } = await import("../src/services/empresaDoCanal"));
  ({ assinaturaVencida } = await import("../src/services/identidade"));
  ({ runCampaignPass } = await import("../src/services/campaigns"));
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
  await app.banco.sql.query("update empresas set situacao = 'ativa', assinatura_vence_em = null where slug = 'pyx'");
});

type Linha = Record<string, any>;

async function consultar(sql: string, valores: unknown[] = []): Promise<Linha[]> {
  return (await app.banco.sql.query(sql, valores)).rows;
}

describe("assinaturaVencida (a comparação do somente leitura)", () => {
  it("sem vencimento nunca vence; vence só depois do instante do vencimento", () => {
    const agora = MEIO_DIA.getTime();
    expect(assinaturaVencida(null, agora)).toBe(false);
    expect(assinaturaVencida(new Date(agora + SEGUNDO), agora)).toBe(false);
    expect(assinaturaVencida(new Date(agora), agora)).toBe(false);
    expect(assinaturaVencida(new Date(agora - SEGUNDO), agora)).toBe(true);
  });
});

describe("empresaPodeEnviarAutomaticamente", () => {
  async function situacaoDaEmpresa(situacao: "ativa" | "suspensa", vence: Date | null): Promise<number> {
    await app.banco.sql.query("update empresas set situacao = $1, assinatura_vence_em = $2 where slug = 'pyx'", [
      situacao,
      vence,
    ]);
    const [empresa] = await consultar("select id from empresas where slug = 'pyx'");
    return empresa.id as number;
  }

  it("empresa em dia, com ou sem vencimento futuro, pode", async () => {
    const agora = MEIO_DIA.getTime();
    const id = await situacaoDaEmpresa("ativa", null);
    expect(await podeEnviar(id, agora)).toBe(true);
    await situacaoDaEmpresa("ativa", new Date(agora + 30 * 24 * 3600 * SEGUNDO));
    expect(await podeEnviar(id, agora)).toBe(true);
  });

  it("empresa suspensa não pode, mesmo com assinatura em dia", async () => {
    const agora = MEIO_DIA.getTime();
    const id = await situacaoDaEmpresa("suspensa", new Date(agora + 30 * 24 * 3600 * SEGUNDO));
    expect(await podeEnviar(id, agora)).toBe(false);
  });

  it("empresa inexistente não pode", async () => {
    expect(await podeEnviar(999999, MEIO_DIA.getTime())).toBe(false);
  });

  it("o limite: vencimento exatamente agora ainda pode; um segundo antes não; um segundo depois pode", async () => {
    const agora = MEIO_DIA.getTime();
    const id = await situacaoDaEmpresa("ativa", new Date(agora));
    expect(await podeEnviar(id, agora)).toBe(true);
    await situacaoDaEmpresa("ativa", new Date(agora - SEGUNDO));
    expect(await podeEnviar(id, agora)).toBe(false);
    await situacaoDaEmpresa("ativa", new Date(agora + SEGUNDO));
    expect(await podeEnviar(id, agora)).toBe(true);
  });
});

describe("campanha com a assinatura vencida", () => {
  const TEMPLATE = "Oi {{nome}}, aqui é a PYX Energia. Posso mostrar quanto você economiza?";

  async function campanhaAtiva(nome: string, telefone: string): Promise<number> {
    const criada = await app.agente
      .post("/api/campaigns")
      .send({ name: nome, messageTemplate: TEMPLATE, dailyLimit: 10, minIntervalSeconds: 5 });
    expect(criada.status).toBe(201);
    const id = criada.body.id as number;
    const importada = await app.agente.post(`/api/campaigns/${id}/contacts`).send({
      contacts: [{ name: "Ana Teste", phone: telefone }],
    });
    expect(importada.status).toBe(201);
    const ativada = await app.agente.patch(`/api/campaigns/${id}`).send({ status: "ativa" });
    expect(ativada.status).toBe(200);
    return id;
  }

  async function estado(id: number): Promise<{ contatos: string[]; envios: number; campanha: string }> {
    const contatos = await consultar("select status from contacts where campaign_id = $1 order by id", [id]);
    const [envios] = await consultar(
      `select count(*)::int as n from messages m
         join conversations c on c.id = m.conversation_id
         join contacts k on k.phone = c.contact_key
        where k.campaign_id = $1 and m.direction = 'saida'`,
      [id],
    );
    const [campanha] = await consultar("select status from campaigns where id = $1", [id]);
    return { contatos: contatos.map((c) => c.status as string), envios: envios.n as number, campanha: campanha.status };
  }

  it("o passo do agendador não envia, o contato fica na fila e a campanha segue ativa; renovada, envia", async () => {
    const id = await campanhaAtiva("Vencida Teste", "81 99999-4101");
    await app.banco.sql.query("update empresas set assinatura_vence_em = $1 where slug = 'pyx'", [
      new Date(MEIO_DIA.getTime() - SEGUNDO),
    ]);

    await runCampaignPass(MEIO_DIA.getTime());

    expect(await estado(id)).toEqual({ contatos: ["novo"], envios: 0, campanha: "ativa" });

    await app.banco.sql.query("update empresas set assinatura_vence_em = $1 where slug = 'pyx'", [
      new Date(MEIO_DIA.getTime() + SEGUNDO),
    ]);
    await runCampaignPass(MEIO_DIA.getTime());

    expect(await estado(id)).toEqual({ contatos: ["enviado"], envios: 1, campanha: "ativa" });
  });

  it("sem vencimento (como o plano interno) envia", async () => {
    const id = await campanhaAtiva("Sem Vencimento Teste", "81 99999-4102");

    await runCampaignPass(MEIO_DIA.getTime());

    expect(await estado(id)).toEqual({ contatos: ["enviado"], envios: 1, campanha: "ativa" });
  });

  it("duas empresas no mesmo passo: a vencida não envia e a em dia envia", async () => {
    const idPyx = await campanhaAtiva("Em Dia Teste", "81 99999-4103");
    const outra = await criarEmpresa(app.banco, "vencida-teste", {
      assinaturaVenceEm: new Date(MEIO_DIA.getTime() - SEGUNDO),
    });
    const [campanhaOutra] = await consultar(
      `insert into campaigns (empresa_id, name, message_template, status, min_interval_seconds)
       values ($1, 'Campanha da vencida', $2, 'ativa', 5) returning id`,
      [outra, TEMPLATE],
    );
    await consultar("insert into contacts (empresa_id, campaign_id, name, phone) values ($1, $2, 'Bia Teste', '5581999994104')", [
      outra,
      campanhaOutra.id,
    ]);

    await runCampaignPass(MEIO_DIA.getTime());

    expect(await estado(idPyx)).toEqual({ contatos: ["enviado"], envios: 1, campanha: "ativa" });
    expect(await estado(campanhaOutra.id)).toEqual({ contatos: ["novo"], envios: 0, campanha: "ativa" });
  });
});
