import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { iniciarApp, type AppDeTeste } from "./apoio";

const ALERTA = "5581900000099";

let app: AppDeTeste;
let logger: typeof import("../src/lib/logger").logger;

beforeAll(async () => {
  app = await iniciarApp({ variaveis: { PYX_ALERT_WHATSAPP: ALERTA } });
  ({ logger } = await import("../src/lib/logger"));
});

afterAll(async () => {
  await app.encerrar();
});

afterEach(() => {
  vi.restoreAllMocks();
});

type Linha = Record<string, any>;

async function consultar(sql: string, valores: unknown[] = []): Promise<Linha[]> {
  return (await app.banco.sql.query(sql, valores)).rows;
}

function evolutionTexto(telefone: string, texto: string) {
  return {
    event: "messages.upsert",
    data: {
      key: { remoteJid: `${telefone}@s.whatsapp.net`, fromMe: false },
      pushName: "Cliente Teste",
      message: { conversation: texto },
    },
  };
}

async function webhook(telefone: string, texto: string) {
  const res = await app.anonimo.post("/api/webhooks/whatsapp?token=teste").send(evolutionTexto(telefone, texto));
  expect(res.status).toBe(200);
  return res;
}

/** Lead e conversa de WhatsApp com um histórico em que a última fala do robô é `falas`. */
async function cenario(
  telefone: string,
  lead: Record<string, unknown>,
  falas: string[],
): Promise<{ leadId: number; conversaId: number }> {
  const colunas = { name: "Cliente Teste", phone: telefone, ...lead };
  const nomes = Object.keys(colunas);
  const [criado] = await consultar(
    `insert into leads (${nomes.join(", ")}) values (${nomes.map((_, i) => `$${i + 1}`).join(", ")}) returning id`,
    Object.values(colunas),
  );
  const [conversa] = await consultar(
    "insert into conversations (channel, contact_key, lead_id) values ('whatsapp', $1, $2) returning id",
    [telefone, criado.id],
  );
  for (const [i, fala] of falas.entries()) {
    await consultar(
      `insert into messages (conversation_id, direction, body, from_agent, created_at)
       values ($1, 'saida', $2, true, now() - make_interval(mins => $3))`,
      [conversa.id, fala, 60 - i],
    );
  }
  return { leadId: criado.id, conversaId: conversa.id };
}

async function saidasDepoisDoCenario(conversaId: number, quantasDoCenario: number): Promise<string[]> {
  const linhas = await consultar(
    "select body from messages where conversation_id = $1 and direction = 'saida' order by id",
    [conversaId],
  );
  return linhas.slice(quantasDoCenario).map((l) => l.body as string);
}

describe("indicação e cadastro de representante", () => {
  it("indicação: o telefone da resposta vira um lead novo de origem indicacao, com tarefa e atividade", async () => {
    const telefone = "5581999993001";
    const { leadId, conversaId } = await cenario(telefone, { name: "Ana Indica" }, [
      "Que ótimo! Me passa o nome e o WhatsApp com DDD de quem você quer indicar.",
    ]);

    const res = await webhook(telefone, "Carla Souza 81 98888-7701");

    expect(res.body).toEqual({ received: true });
    const [indicado] = await consultar("select id, name, phone, source, origem, etapa, stage, empresa_id from leads where phone = '5581988887701'");
    expect(indicado).toMatchObject({ name: "Carla Souza", phone: "5581988887701", source: "indicacao", origem: "indicação", etapa: "novo_lead", stage: "novo" });
    expect(await consultar("select title, completed from follow_up_tasks where lead_id = $1", [indicado.id])).toEqual([
      { title: "Contatar indicação de Ana Indica", completed: false },
    ]);
    expect(await consultar("select type, content from activities where lead_id = $1 order by id", [leadId])).toEqual([
      { type: "whatsapp", content: "Indicação registrada: Carla Souza (5581988887701)." },
    ]);
    expect(await saidasDepoisDoCenario(conversaId, 1)).toEqual([
      "Indicação registrada! A PYX entra em contato com Carla para apresentar as condições. Quando fechar o contrato, sua comissão é garantida.",
    ]);
    const [remetente] = await consultar("select name, phone, stage from leads where id = $1", [leadId]);
    expect(remetente).toEqual({ name: "Ana Indica", phone: telefone, stage: "novo" });
  });

  it("representante: completa a cidade em branco, registra atividade e tarefa; o nome junto da cidade não é lido", async () => {
    const telefone = "5581999993002";
    const { leadId, conversaId } = await cenario(telefone, { name: "Contato sem nome" }, [
      "Que bom que você quer ser representante! Me passa seu nome, sua cidade e seu WhatsApp com DDD para o cadastro de representantes.",
    ]);

    await webhook(telefone, "Rafael Lima, moro em Caruaru, 81 97777-6602");

    const [lead] = await consultar("select name, city, phone, stage from leads where id = $1", [leadId]);
    expect(lead).toEqual({ name: "Contato sem nome", city: "Caruaru", phone: telefone, stage: "novo" });
    expect(await consultar("select type, content from activities where lead_id = $1", [leadId])).toEqual([
      { type: "whatsapp", content: "Cadastro de representante registrado pelo robô." },
    ]);
    expect(await consultar("select title from follow_up_tasks where lead_id = $1", [leadId])).toEqual([
      { title: "Concluir cadastro de representante" },
    ]);
    expect(await consultar("select 1 from leads where phone = '5581977776602'")).toEqual([]);
    const [resposta] = await saidasDepoisDoCenario(conversaId, 1);
    expect(resposta).toMatch(/^Cadastro registrado! Você entra na seleção de representantes/);
  });
});

describe("representante só com nome e telefone", () => {
  it("completa o nome em branco", async () => {
    const telefone = "5581999993003";
    const { leadId } = await cenario(telefone, { name: "Contato sem nome" }, [
      "Que bom que você quer ser representante! Me passa seu nome e seu WhatsApp com DDD para o cadastro de representantes.",
    ]);

    await webhook(telefone, "Rafael Lima 81 97777-6603");

    const [lead] = await consultar("select name, city from leads where id = $1", [leadId]);
    expect(lead).toEqual({ name: "Rafael Lima", city: null });
  });
});

describe("telefone informado no chat do site", () => {
  it("é anexado ao lead do site quando nenhum outro lead usa o número", async () => {
    const sessao = "sessao-fluxos-0001";
    const primeira = await app.anonimo.post("/api/chat/messages").send({ sessionId: sessao, message: "oi" });
    const leadId = primeira.body.leadId as number;
    expect((await consultar("select phone from leads where id = $1", [leadId]))[0].phone).toBe(
      `site:${primeira.body.conversationId}`,
    );

    await app.anonimo.post("/api/chat/messages").send({ sessionId: sessao, message: "meu whatsapp é 81 96666-5503" });

    const [lead] = await consultar("select phone from leads where id = $1", [leadId]);
    expect(lead.phone).toBe("5581966665503");
  });

  it("não é anexado quando o número já pertence a outro lead", async () => {
    await consultar("insert into leads (name, phone) values ('Dono do Número', '5581966665504')");
    const sessao = "sessao-fluxos-0002";
    const primeira = await app.anonimo.post("/api/chat/messages").send({ sessionId: sessao, message: "oi" });
    const leadId = primeira.body.leadId as number;

    await app.anonimo.post("/api/chat/messages").send({ sessionId: sessao, message: "meu whatsapp é 81 96666-5504" });

    const [lead] = await consultar("select phone from leads where id = $1", [leadId]);
    expect(lead.phone).toBe(`site:${primeira.body.conversationId}`);
    expect(await consultar("select name from leads where phone = '5581966665504'")).toEqual([{ name: "Dono do Número" }]);
  });
});

describe("simulação, usina, plano e contrato", () => {
  const SIMULACAO = "[PDF] Simulação de economia · ref. PYX-TESTE";

  it("aprovação da simulação com uma única usina no estado envia contrato e termo e avança para assinatura", async () => {
    const telefone = "5586999993010";
    const { leadId, conversaId } = await cenario(
      telefone,
      { name: "Paulo Piaui", state: "PI", average_bill: 800, stage: "fatura", customer_type: "CPF" },
      [SIMULACAO],
    );

    await webhook(telefone, "aprovo");

    const saidas = await saidasDepoisDoCenario(conversaId, 1);
    expect(saidas).toHaveLength(3);
    expect(saidas[0]).toMatch(/^\[PDF\] Seu contrato de adesão · ref\. /);
    expect(saidas[1]).toMatch(/^\[PDF\] Termo de adesão · ref\. /);
    expect(saidas[2]).toMatch(/^Perfeito! Acabei de te enviar dois documentos: o contrato de adesão e o termo de adesão/);
    const [lead] = await consultar("select etapa, stage, generator_name from leads where id = $1", [leadId]);
    expect(lead).toEqual({ etapa: "assinatura", stage: "assinatura", generator_name: "Joa Energia" });
    expect(await consultar("select content from activities where lead_id = $1 and type = 'mudanca_etapa'", [leadId])).toEqual([
      { content: "Etapa alterada de Fatura recebida para Assinatura pelo robô." },
    ]);
  });

  it("aprovação da simulação com duas usinas no estado pergunta qual usina, sem contrato", async () => {
    const telefone = "5581999993011";
    const { leadId, conversaId } = await cenario(
      telefone,
      { name: "Pedro Pernambuco", state: "PE", average_bill: 800, stage: "fatura" },
      [SIMULACAO],
    );

    await webhook(telefone, "aprovo");

    const saidas = await saidasDepoisDoCenario(conversaId, 1);
    expect(saidas).toHaveLength(1);
    expect(saidas[0]).toMatch(/^\[ESCOLHA-USINA\] Antes de eu gerar seu contrato: no seu estado atendemos com duas usinas parceiras\. Altis Energia: .*\. Já a Conecta Energia: .*\. Qual você prefere\?$/);
    const [lead] = await consultar("select etapa, stage, generator_name from leads where id = $1", [leadId]);
    expect(lead).toEqual({ etapa: "fatura_recebida", stage: "fatura", generator_name: null });
  });

  it("escolha da usina com plano inequívoco grava usina e plano, envia o contrato e avança para assinatura", async () => {
    const telefone = "5581999993012";
    const { leadId, conversaId } = await cenario(
      telefone,
      { name: "Clara Conecta", state: "PE", average_bill: 800, stage: "fatura" },
      [SIMULACAO, "[ESCOLHA-USINA] Antes de eu gerar seu contrato: no seu estado atendemos com duas usinas parceiras. Qual você prefere?"],
    );

    await webhook(telefone, "Quero a Conecta com fidelidade");

    const saidas = await saidasDepoisDoCenario(conversaId, 2);
    expect(saidas.map((s) => s.slice(0, 22))).toEqual(["[PDF] Seu contrato de ", "[PDF] Termo de adesão ", "Anotado: usina Conecta"]);
    expect(saidas[2]).toMatch(/^Anotado: usina Conecta Energia! Acabei de te enviar o contrato e o termo de adesão/);
    const [lead] = await consultar("select etapa, stage, generator_name, contract_years from leads where id = $1", [leadId]);
    expect(lead).toEqual({ etapa: "assinatura", stage: "assinatura", generator_name: "Conecta Energia", contract_years: 1 });
  });

  it("escolha ambígua do plano pede confirmação; a confirmação inequívoca envia o contrato", async () => {
    const telefone = "5581999993013";
    const { leadId, conversaId } = await cenario(
      telefone,
      { name: "Bruna Duvida", state: "PE", average_bill: 800, stage: "fatura" },
      [SIMULACAO, "[ESCOLHA-USINA] Antes de eu gerar seu contrato: no seu estado atendemos com duas usinas parceiras. Qual você prefere?"],
    );

    await webhook(telefone, "Conecta, mas não sei se com fidelidade ou sem fidelidade");

    let saidas = await saidasDepoisDoCenario(conversaId, 2);
    expect(saidas).toEqual([
      "[CONFIRMA-PLANO] Anotado: Conecta Energia! Só pra eu gerar o contrato certinho: você prefere com fidelidade de 1 ano (25% de desconto) ou sem fidelidade (20%)?",
    ]);
    let [lead] = await consultar("select etapa, stage, generator_name, contract_years from leads where id = $1", [leadId]);
    expect(lead).toEqual({ etapa: "fatura_recebida", stage: "fatura", generator_name: "Conecta Energia", contract_years: null });

    await webhook(telefone, "sem fidelidade");

    saidas = await saidasDepoisDoCenario(conversaId, 3);
    expect(saidas).toHaveLength(3);
    expect(saidas[0]).toMatch(/^\[PDF\] Seu contrato de adesão/);
    expect(saidas[2]).toMatch(/^Anotado: usina Conecta Energia!/);
    [lead] = await consultar("select etapa, stage, generator_name, contract_years from leads where id = $1", [leadId]);
    expect(lead).toEqual({ etapa: "assinatura", stage: "assinatura", generator_name: "Conecta Energia", contract_years: 0 });
  });
});

describe("flagHighValueLead", () => {
  it("conta alta no formulário do site cria a tarefa de ligar, a atividade e o alerta para a equipe", async () => {
    const info = vi.spyOn(logger, "info");
    const res = await app.anonimo.post("/api/leads").send({
      name: "Conta Alta Teste",
      phone: "(81) 99999-3020",
      customerType: "CNPJ",
      state: "PE",
      city: "Recife",
      averageBill: 6000,
      estimatedMonthlySavings: 1200,
      estimatedAnnualSavings: 14400,
      consentAccepted: true,
      consentText: "Autorizo o contato comercial conforme a LGPD.",
    });
    expect(res.status).toBe(201);
    const leadId = res.body.id as number;

    const tarefas = await consultar("select title, due_at from follow_up_tasks where lead_id = $1", [leadId]);
    expect(tarefas.map((t) => t.title)).toEqual(["Ligar agora: conta de R$\u00a06.000/mês"]);
    const [lead] = await consultar("select next_follow_up_at from leads where id = $1", [leadId]);
    expect(lead.next_follow_up_at.getTime()).toBe(tarefas[0].due_at.getTime());
    expect(await consultar("select type, content from activities where lead_id = $1", [leadId])).toEqual([
      { type: "nota", content: "Lead de alto consumo (R$\u00a06.000/mês) — prioridade de contato." },
    ]);
    const alertas = info.mock.calls.filter(([dados]) => (dados as { phone?: string })?.phone === ALERTA);
    expect(alertas).toHaveLength(1);
    expect((alertas[0][0] as { text: string }).text).toMatch(/^Lead de alto consumo na PYX\nConta Alta Teste\n/);

    await app.anonimo.post("/api/leads").send({
      name: "Conta Alta Teste",
      phone: "(81) 99999-3020",
      customerType: "CNPJ",
      state: "PE",
      city: "Recife",
      averageBill: 6000,
      estimatedMonthlySavings: 1200,
      estimatedAnnualSavings: 14400,
      consentAccepted: true,
      consentText: "Autorizo o contato comercial conforme a LGPD.",
    });
    expect(await consultar("select 1 from follow_up_tasks where lead_id = $1", [leadId])).toHaveLength(1);
  });

  it("conta abaixo do limite não cria tarefa nem alerta", async () => {
    const info = vi.spyOn(logger, "info");
    const res = await app.anonimo.post("/api/leads").send({
      name: "Conta Baixa Teste",
      phone: "(81) 99999-3021",
      customerType: "CPF",
      state: "PE",
      city: "Recife",
      averageBill: 4999,
      estimatedMonthlySavings: 900,
      estimatedAnnualSavings: 10800,
      consentAccepted: true,
      consentText: "Autorizo o contato comercial conforme a LGPD.",
    });
    expect(await consultar("select 1 from follow_up_tasks where lead_id = $1", [res.body.id])).toEqual([]);
    expect(info.mock.calls.filter(([dados]) => (dados as { phone?: string })?.phone === ALERTA)).toEqual([]);
  });

  it("erro ao sinalizar é engolido: o lead é criado e responde 201 sem a tarefa", async () => {
    await consultar(`create function falha_tarefa() returns trigger language plpgsql as $$
      begin raise exception 'falha proposital'; end $$`);
    await consultar("create trigger falha_tarefa before insert on follow_up_tasks for each row execute function falha_tarefa()");
    try {
      const res = await app.anonimo.post("/api/leads").send({
        name: "Conta Alta Falha",
        phone: "(81) 99999-3022",
        customerType: "CNPJ",
        state: "PE",
        city: "Recife",
        averageBill: 9000,
        estimatedMonthlySavings: 1800,
        estimatedAnnualSavings: 21600,
        consentAccepted: true,
        consentText: "Autorizo o contato comercial conforme a LGPD.",
      });
      expect(res.status).toBe(201);
      expect(await consultar("select 1 from activities where lead_id = $1", [res.body.id])).toEqual([]);
      expect(await consultar("select next_follow_up_at from leads where id = $1", [res.body.id])).toEqual([
        { next_follow_up_at: null },
      ]);
    } finally {
      await consultar("drop trigger falha_tarefa on follow_up_tasks");
      await consultar("drop function falha_tarefa()");
    }
  });
});
