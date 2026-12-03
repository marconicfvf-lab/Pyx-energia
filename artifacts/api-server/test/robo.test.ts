import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { esperar, iniciarApp, type AppDeTeste } from "./apoio";

let app: AppDeTeste;

beforeAll(async () => {
  app = await iniciarApp();
});

afterAll(async () => {
  await app.encerrar();
});

type Linha = Record<string, any>;

async function consultar(sql: string, valores: unknown[] = []): Promise<Linha[]> {
  return (await app.banco.sql.query(sql, valores)).rows;
}

async function leadPorTelefone(telefone: string): Promise<Linha | undefined> {
  return (await consultar("select * from leads where phone = $1", [telefone]))[0];
}

async function mensagensDoTelefone(telefone: string): Promise<Linha[]> {
  return consultar(
    `select m.* from messages m
       join conversations c on c.id = m.conversation_id
      where c.channel = 'whatsapp' and c.contact_key = $1
      order by m.id`,
    [telefone],
  );
}

function webhook(corpo: unknown, token: string | null = "teste") {
  const rota = token === null ? "/api/webhooks/whatsapp" : `/api/webhooks/whatsapp?token=${token}`;
  return app.anonimo.post(rota).send(corpo as object);
}

function evolutionTexto(telefone: string, texto: string, extra: Record<string, unknown> = {}) {
  return {
    event: "messages.upsert",
    data: {
      key: { remoteJid: `${telefone}@s.whatsapp.net`, fromMe: false, ...(extra.key as object) },
      pushName: "Ana Teste",
      message: { conversation: texto },
    },
  };
}

function metaTexto(telefone: string, texto: string, id: string, nome = "Bruno Teste") {
  return {
    object: "whatsapp_business_account",
    entry: [
      {
        changes: [
          {
            value: {
              contacts: [{ profile: { name: nome } }],
              messages: [{ from: telefone, id, type: "text", text: { body: texto } }],
            },
          },
        ],
      },
    ],
  };
}

async function chat(sessionId: string, message: string, extra: Record<string, unknown> = {}) {
  return app.anonimo.post("/api/chat/messages").send({ sessionId, message, ...extra });
}

describe("POST /api/chat/messages", () => {
  it("cria conversa e lead e extrai nome, cidade, tipo e valor da conta aos poucos", async () => {
    const sessao = "sessao-teste-0001";

    const primeira = await chat(sessao, "oi");
    expect(primeira.status).toBe(200);
    expect(primeira.body).toMatchObject({ sessionId: sessao, handoff: false });
    expect(primeira.body.reply).toContain("Como é o seu nome?");
    const conversaId = primeira.body.conversationId as number;
    const leadId = primeira.body.leadId as number;

    const conversa = (await consultar("select * from conversations where id = $1", [conversaId]))[0];
    expect(conversa).toMatchObject({
      channel: "site",
      contact_key: sessao,
      status: "bot",
      bot_enabled: true,
      lead_id: leadId,
    });
    let lead = (await consultar("select * from leads where id = $1", [leadId]))[0];
    expect(lead).toMatchObject({
      name: "Contato sem nome",
      phone: `site:${conversaId}`,
      source: "chat-site",
      origem: "site",
      etapa: "novo_lead",
      stage: "novo",
      city: null,
      customer_type: null,
      average_bill: null,
    });
    expect(
      await consultar("select 1 from activities where lead_id = $1 and type = 'mudanca_etapa'", [leadId]),
    ).toEqual([]);

    const nome = await chat(sessao, "Ana Teste");
    expect(nome.body.reply).toBe("Prazer, Ana Teste! Em qual cidade fica o imóvel?");
    lead = (await consultar("select * from leads where id = $1", [leadId]))[0];
    expect(lead).toMatchObject({ name: "Ana Teste", city: null });

    const cidade = await chat(sessao, "Recife");
    expect(cidade.body.reply).toBe("A conta de luz está no CPF ou no CNPJ?");
    lead = (await consultar("select * from leads where id = $1", [leadId]))[0];
    expect(lead).toMatchObject({ city: "Recife", customer_type: null });

    const tipo = await chat(sessao, "CPF");
    expect(tipo.body.reply).toBe("Perfeito, Ana Teste. Qual é o valor médio da sua conta de luz por mês?");
    lead = (await consultar("select * from leads where id = $1", [leadId]))[0];
    expect(lead).toMatchObject({ customer_type: "CPF", average_bill: null, etapa: "novo_lead", stage: "novo" });

    const conta = await chat(sessao, "R$ 800");
    expect(conta.body.reply).toMatch(/R\$\s*28 por mês \(R\$\s*339 por ano\)/);
    expect(conta.body.reply).toContain("Me passa seu WhatsApp com DDD");
    lead = (await consultar("select * from leads where id = $1", [leadId]))[0];
    expect(lead).toMatchObject({
      name: "Ana Teste",
      city: "Recife",
      customer_type: "CPF",
      average_bill: 800,
      estimated_monthly_savings: 28.25,
      estimated_annual_savings: 339,
      etapa: "proposta_enviada",
      stage: "proposta",
    });

    const mensagens = await consultar(
      "select direction, from_agent from messages where conversation_id = $1 order by id",
      [conversaId],
    );
    expect(mensagens).toHaveLength(10);
    expect(mensagens.filter((m) => m.direction === "entrada")).toHaveLength(5);
    expect(mensagens.filter((m) => m.direction === "saida" && m.from_agent)).toHaveLength(5);
    const tarefas = await consultar(
      "select title, completed from follow_up_tasks where lead_id = $1",
      [leadId],
    );
    expect(tarefas).toEqual([{ title: "Retomar conversa do robô", completed: false }]);
    const etapas = await consultar(
      "select content from activities where lead_id = $1 and type = 'mudanca_etapa' order by id",
      [leadId],
    );
    expect(etapas.map((a) => a.content)).toEqual([
      "Etapa alterada de Novo lead para Proposta enviada pelo robô.",
    ]);
  });

  it("reconhece empresa como CNPJ e lê tudo de uma vez numa frase só", async () => {
    const sessao = "sessao-teste-0002";

    const res = await chat(
      sessao,
      "Meu nome é Carlos Teste, moro em Fortaleza, a empresa paga R$ 2.000 de luz",
    );

    expect(res.status).toBe(200);
    const lead = (await consultar("select * from leads where id = $1", [res.body.leadId]))[0];
    expect(lead).toMatchObject({
      name: "Carlos Teste",
      city: "Fortaleza",
      customer_type: "CNPJ",
      average_bill: 2000,
      etapa: "proposta_enviada",
      stage: "proposta",
    });
    expect(lead.estimated_monthly_savings).toBeGreaterThan(0);
    expect(lead.estimated_annual_savings).toBeCloseTo(lead.estimated_monthly_savings * 12, 2);
  });

  it("com telefone informado já cria o lead com o número em E.164 e liga à conversa", async () => {
    const res = await chat("sessao-teste-0003", "oi", { name: "Dora Teste", phone: "(81) 99999-0301" });

    expect(res.status).toBe(200);
    const lead = await leadPorTelefone("5581999990301");
    expect(lead).toMatchObject({ name: "Dora Teste", source: "chat-site", origem: "site" });
    expect(res.body.leadId).toBe(lead!.id);
    const conversa = (await consultar("select lead_id from conversations where id = $1", [res.body.conversationId]))[0];
    expect(conversa.lead_id).toBe(lead!.id);
  });

  it("pedido de atendente humano passa a conversa para uma pessoa e o robô fica calado depois", async () => {
    const sessao = "sessao-teste-0004";

    const pedido = await chat(sessao, "quero falar com um atendente");
    const depois = await chat(sessao, "alguém aí?");

    expect(pedido.body.handoff).toBe(true);
    expect(pedido.body.reply).toBe("Claro! Já estou chamando um consultor da PYX para falar com você por aqui.");
    const conversa = (await consultar("select status, bot_enabled from conversations where id = $1", [pedido.body.conversationId]))[0];
    expect(conversa).toEqual({ status: "humano", bot_enabled: false });
    expect(depois.status).toBe(200);
    expect(depois.body.handoff).toBe(true);
    expect(depois.body.reply).toBe(
      "Já chamei um consultor da PYX para continuar com você por aqui. Um instante!",
    );
    const saidas = await consultar(
      "select 1 from messages where conversation_id = $1 and direction = 'saida'",
      [pedido.body.conversationId],
    );
    expect(saidas).toHaveLength(1);
  });

  it("mensagem vazia responde 400", async () => {
    const res = await chat("sessao-teste-0005", "");

    expect(res.status).toBe(400);
  });
});

describe("POST /api/webhooks/whatsapp", () => {
  it("formato Evolution: grava a mensagem, a resposta do robô e liga ao lead pelo telefone", async () => {
    const telefone = "5581999990101";

    const res = await webhook(
      evolutionTexto(telefone, "oi", { key: { id: "EVO-TESTE-0101" } }),
    );

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ received: true });
    const mensagens = await esperar(async () => {
      const linhas = await mensagensDoTelefone(telefone);
      return linhas.length >= 2 ? linhas : null;
    });
    expect(mensagens).toHaveLength(2);
    expect(mensagens[0]).toMatchObject({
      direction: "entrada",
      body: "oi",
      from_agent: false,
      provider_message_id: "EVO-TESTE-0101",
    });
    expect(mensagens[1]).toMatchObject({ direction: "saida", from_agent: true });
    expect(mensagens[1].body).toBe("Prazer, Ana Teste! Em qual cidade fica o imóvel?");
    expect(mensagens[1].provider_message_id).toMatch(/^log-\d+$/);

    const lead = await leadPorTelefone(telefone);
    expect(lead).toMatchObject({ name: "Ana Teste", source: "whatsapp", origem: "WhatsApp" });
    const conversa = (
      await consultar("select * from conversations where channel = 'whatsapp' and contact_key = $1", [telefone])
    )[0];
    expect(conversa).toMatchObject({
      lead_id: lead!.id,
      display_name: "Ana Teste",
      status: "bot",
      bot_enabled: true,
    });
  });

  it("formato Meta: grava a mensagem, a resposta do robô e liga ao lead pelo telefone", async () => {
    const telefone = "5581999990102";

    const res = await webhook(metaTexto(telefone, "oi", "wamid.TESTE0102"));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ received: true });
    const mensagens = await esperar(async () => {
      const linhas = await mensagensDoTelefone(telefone);
      return linhas.length >= 2 ? linhas : null;
    });
    expect(mensagens[0]).toMatchObject({
      direction: "entrada",
      body: "oi",
      provider_message_id: "wamid.TESTE0102",
    });
    expect(mensagens[1]).toMatchObject({ direction: "saida", from_agent: true });
    expect(mensagens[1].body).toBe("Prazer, Bruno Teste! Em qual cidade fica o imóvel?");
    expect(mensagens[1].provider_message_id).toMatch(/^log-\d+$/);
    const lead = await leadPorTelefone(telefone);
    expect(lead).toMatchObject({ name: "Bruno Teste", source: "whatsapp", origem: "WhatsApp" });
    const conversa = (
      await consultar("select lead_id from conversations where channel = 'whatsapp' and contact_key = $1", [telefone])
    )[0];
    expect(conversa.lead_id).toBe(lead!.id);
  });

  it("segue a conversa pelo WhatsApp e extrai cidade, tipo e valor da conta", async () => {
    const telefone = "5581999990103";
    await webhook(evolutionTexto(telefone, "oi"));

    await webhook(evolutionTexto(telefone, "Recife"));
    await webhook(evolutionTexto(telefone, "CNPJ"));
    const ultima = await webhook(evolutionTexto(telefone, "R$ 3.000"));

    expect(ultima.status).toBe(200);
    const lead = await leadPorTelefone(telefone);
    expect(lead).toMatchObject({
      city: "Recife",
      customer_type: "CNPJ",
      average_bill: 3000,
      etapa: "proposta_enviada",
      stage: "proposta",
    });
    const mensagens = await mensagensDoTelefone(telefone);
    const ultimaResposta = mensagens[mensagens.length - 1];
    expect(ultimaResposta.direction).toBe("saida");
    expect(ultimaResposta.body).toContain("contrato social");
  });

  it("sem token ou com token errado responde 401 e não grava nada", async () => {
    const telefone = "5581999990111";

    const semToken = await webhook(evolutionTexto(telefone, "oi"), null);
    const tokenErrado = await webhook(evolutionTexto(telefone, "oi"), "errado");

    expect(semToken.status).toBe(401);
    expect(semToken.body).toEqual({ error: "Token de webhook inválido" });
    expect(tokenErrado.status).toBe(401);
    expect((await consultar("select 1 from conversations where contact_key = $1", [telefone]))).toHaveLength(0);
    expect((await consultar("select 1 from leads where phone = $1", [telefone]))).toHaveLength(0);
    expect((await mensagensDoTelefone(telefone))).toHaveLength(0);
  });

  it("GET de verificação devolve o desafio só com o token certo", async () => {
    const certo = await app.anonimo.get("/api/webhooks/whatsapp").query({
      "hub.mode": "subscribe",
      "hub.verify_token": "teste",
      "hub.challenge": "desafio-123",
    });
    const errado = await app.anonimo.get("/api/webhooks/whatsapp").query({
      "hub.mode": "subscribe",
      "hub.verify_token": "errado",
      "hub.challenge": "desafio-123",
    });

    expect(certo.status).toBe(200);
    expect(certo.text).toBe("desafio-123");
    expect(errado.status).toBe(403);
  });

  it("ignora payload sem mensagem e telefone inválido, respondendo 200 sem gravar", async () => {
    const vazio = await webhook({ event: "connection.update" });
    const invalido = await webhook(evolutionTexto("123", "oi"));

    expect(vazio.status).toBe(200);
    expect(invalido.status).toBe(200);
    expect(await consultar("select 1 from conversations where contact_key = '123'")).toHaveLength(0);
  });

  it("mensagem repetida com o mesmo id do provedor é gravada de novo (sem deduplicação de entrada)", async () => {
    const telefone = "5581999990112";

    await webhook(evolutionTexto(telefone, "oi", { key: { id: "EVO-REPETIDA" } }));
    await webhook(evolutionTexto(telefone, "oi", { key: { id: "EVO-REPETIDA" } }));

    const entradas = (await mensagensDoTelefone(telefone)).filter((m) => m.direction === "entrada");
    expect(entradas).toHaveLength(2);
  });

  it("mídia com legenda de fatura vira documento fatura, avança a etapa e registra atividade", async () => {
    const telefone = "5581999990121";
    const bytes = Buffer.from("conteudo-ficticio-de-fatura");

    const res = await webhook({
      event: "messages.upsert",
      data: {
        key: { remoteJid: `${telefone}@s.whatsapp.net`, fromMe: false, id: "EVO-IMG-0121" },
        pushName: "Ana Teste",
        base64: bytes.toString("base64"),
        message: { imageMessage: { mimetype: "image/jpeg", caption: "minha fatura de energia" } },
      },
    });

    expect(res.status).toBe(200);
    const documento = await esperar(async () => {
      const linhas = await consultar("select * from lead_documents order by id desc limit 1");
      return linhas[0]?.provider_message_id === "EVO-IMG-0121" ? linhas[0] : null;
    });
    expect(documento).toMatchObject({
      kind: "fatura",
      mime_type: "image/jpeg",
      caption: "minha fatura de energia",
      file_name: null,
    });
    expect(Buffer.compare(documento.content, bytes)).toBe(0);
    const lead = (await leadPorTelefone(telefone))!;
    expect(documento.lead_id).toBe(lead.id);
    expect(lead.etapa).toBe("fatura_recebida");
    expect(lead.stage).toBe("fatura");
    const atividades = await consultar(
      "select type, content from activities where lead_id = $1 order by id",
      [lead.id],
    );
    expect(atividades).toEqual([
      { type: "whatsapp", content: "Fatura recebida pelo WhatsApp (image/jpeg, 1 KB)." },
      { type: "mudanca_etapa", content: "Etapa alterada de Novo lead para Fatura recebida pelo robô." },
    ]);
    const mensagens = await mensagensDoTelefone(telefone);
    expect(mensagens[mensagens.length - 1]).toMatchObject({ direction: "saida", from_agent: true });
    expect(mensagens[mensagens.length - 1].body).toMatch(/^Fatura recebida, obrigado!/);
    const tarefas = await consultar("select title from follow_up_tasks where lead_id = $1", [lead.id]);
    expect(tarefas).toEqual([{ title: "Analisar documentos recebidos" }]);
  });

  it("mídia no formato Meta sem conteúdo baixável é registrada e o robô pede para reenviar", async () => {
    const telefone = "5581999990122";

    const res = await webhook({
      object: "whatsapp_business_account",
      entry: [
        {
          changes: [
            {
              value: {
                contacts: [{ profile: { name: "Bruno Teste" } }],
                messages: [
                  {
                    from: telefone,
                    id: "wamid.MIDIA0122",
                    type: "document",
                    document: { id: "midia-inexistente", mime_type: "application/pdf", filename: "fatura.pdf" },
                  },
                ],
              },
            },
          ],
        },
      ],
    });

    expect(res.status).toBe(200);
    const mensagens = await mensagensDoTelefone(telefone);
    expect(mensagens[0]).toMatchObject({ direction: "entrada", body: "[arquivo]" });
    expect(mensagens[1].body).toBe(
      "Recebi seu arquivo, mas não consegui abrir o conteúdo. Pode enviar de novo como foto ou PDF?",
    );
    const lead = (await leadPorTelefone(telefone))!;
    expect(await consultar("select 1 from lead_documents where lead_id = $1", [lead.id])).toHaveLength(0);
    expect(lead.etapa).toBe("novo_lead");
    expect(lead.stage).toBe("novo");
  });

  it("lead perdido que manda uma conta de luz continua perdido, com o documento guardado e sem mudança de etapa", async () => {
    const telefone = "5581999990124";
    const [criado] = await consultar(
      "insert into leads (name, phone, source, etapa, motivo_perda) values ('Paula Perdida', $1, 'whatsapp', 'perdido', 'Sem interesse') returning id",
      [telefone],
    );

    await webhook({
      event: "messages.upsert",
      data: {
        key: { remoteJid: `${telefone}@s.whatsapp.net`, fromMe: false, id: "EVO-IMG-0124" },
        pushName: "Paula Perdida",
        base64: Buffer.from("fatura-ficticia-perdida").toString("base64"),
        message: { imageMessage: { mimetype: "image/jpeg", caption: "minha fatura de energia" } },
      },
    });

    const documentos = await consultar("select kind from lead_documents where lead_id = $1", [criado.id]);
    expect(documentos).toEqual([{ kind: "fatura" }]);
    const lead = (await leadPorTelefone(telefone))!;
    expect(lead.etapa).toBe("perdido");
    expect(lead.stage).toBe("perdido");
    expect(
      await consultar("select 1 from activities where lead_id = $1 and type = 'mudanca_etapa'", [criado.id]),
    ).toEqual([]);
  });

  it("fatura de quem já tem valor da conta devolve o PDF da simulação", async () => {
    const telefone = "5581999990123";
    await app.banco.sql.query(
      "insert into leads (name, phone, source, average_bill, state) values ('Elisa Teste', $1, 'whatsapp', 800, 'PE')",
      [telefone],
    );

    await webhook({
      event: "messages.upsert",
      data: {
        key: { remoteJid: `${telefone}@s.whatsapp.net`, fromMe: false, id: "EVO-IMG-0123" },
        pushName: "Elisa Teste",
        base64: Buffer.from("fatura-ficticia").toString("base64"),
        message: { imageMessage: { mimetype: "image/jpeg", caption: "fatura" } },
      },
    });

    const mensagens = await mensagensDoTelefone(telefone);
    const pdf = mensagens.find((m) => m.direction === "saida" && m.body.startsWith("[PDF] Simulação de economia"));
    expect(pdf).toBeDefined();
    expect(pdf!.from_agent).toBe(true);
    expect(pdf!.provider_message_id).toMatch(/^log-\d+$/);
    expect(mensagens[mensagens.length - 1].body).toMatch(/^Fatura recebida! Acabei de te mandar um PDF/);
  });

  it("SAIR cria o descadastro, fecha a conversa, desliga o robô e a mensagem seguinte não recebe resposta", async () => {
    const telefone = "5581999990131";
    await webhook(evolutionTexto(telefone, "oi"));

    const sair = await webhook(evolutionTexto(telefone, "SAIR"));

    expect(sair.status).toBe(200);
    const optOut = await consultar("select phone, reason from opt_outs where phone = $1", [telefone]);
    expect(optOut).toEqual([{ phone: telefone, reason: "Solicitado pelo contato" }]);
    const conversa = (
      await consultar("select status, bot_enabled from conversations where contact_key = $1", [telefone])
    )[0];
    expect(conversa).toEqual({ status: "encerrada", bot_enabled: false });
    let mensagens = await mensagensDoTelefone(telefone);
    expect(mensagens[mensagens.length - 1]).toMatchObject({
      direction: "saida",
      from_agent: true,
      body: "Tudo bem, não vamos mais te enviar mensagens. Obrigado!",
    });
    const saidasAntes = mensagens.filter((m) => m.direction === "saida").length;

    const seguinte = await webhook(evolutionTexto(telefone, "oi, voltei"));

    expect(seguinte.status).toBe(200);
    mensagens = await esperar(async () => {
      const linhas = await mensagensDoTelefone(telefone);
      return linhas.some((m) => m.body === "oi, voltei") ? linhas : null;
    });
    expect(mensagens.filter((m) => m.direction === "saida")).toHaveLength(saidasAntes);
    expect(mensagens[mensagens.length - 1]).toMatchObject({ direction: "entrada", body: "oi, voltei" });
  });

  it("mensagem digitada pela equipe no celular (eco) entra como saída e tira o robô da conversa", async () => {
    const telefone = "5581999990141";
    await webhook(evolutionTexto(telefone, "oi"));

    const eco = await webhook({
      event: "messages.upsert",
      data: {
        key: { remoteJid: `${telefone}@s.whatsapp.net`, fromMe: true, id: "EVO-ECO-0141" },
        message: { conversation: "Olá, aqui é a equipe da PYX" },
      },
    });

    expect(eco.status).toBe(200);
    const conversa = await esperar(async () => {
      const linhas = await consultar(
        "select status, bot_enabled from conversations where contact_key = $1",
        [telefone],
      );
      return linhas[0]?.status === "humano" ? linhas[0] : null;
    });
    expect(conversa).toEqual({ status: "humano", bot_enabled: false });
    const mensagens = await mensagensDoTelefone(telefone);
    expect(mensagens[mensagens.length - 1]).toMatchObject({
      direction: "saida",
      from_agent: false,
      body: "Olá, aqui é a equipe da PYX",
      provider_message_id: "EVO-ECO-0141",
    });
  });
});

describe("mensagem enviada pelo painel", () => {
  it("aparece na conversa, vai pelo provedor e não desliga o robô sozinha", async () => {
    const telefone = "5581999990151";
    await webhook(evolutionTexto(telefone, "oi"));
    const conversa = (
      await consultar("select id from conversations where contact_key = $1", [telefone])
    )[0];

    const enviada = await app.agente
      .post(`/api/conversations/${conversa.id}/messages`)
      .send({ body: "Olá, aqui é a equipe da PYX" });

    expect(enviada.status).toBe(201);
    expect(enviada.body).toMatchObject({
      conversationId: conversa.id,
      direction: "saida",
      body: "Olá, aqui é a equipe da PYX",
      fromAgent: false,
    });
    expect(enviada.body.providerMessageId).toMatch(/^log-\d+$/);
    const detalhe = await app.agente.get(`/api/conversations/${conversa.id}`);
    expect(detalhe.status).toBe(200);
    expect(detalhe.body.messages.map((m: { body: string }) => m.body)).toContain(
      "Olá, aqui é a equipe da PYX",
    );
    expect(detalhe.body).toMatchObject({ botEnabled: true, status: "bot" });
  });

  it("assumir a conversa pelo painel tira o robô: a mensagem seguinte do cliente não recebe resposta", async () => {
    const telefone = "5581999990152";
    await webhook(evolutionTexto(telefone, "oi"));
    const conversa = (
      await consultar("select id from conversations where contact_key = $1", [telefone])
    )[0];
    await app.agente
      .post(`/api/conversations/${conversa.id}/messages`)
      .send({ body: "Assumi a conversa, pode falar comigo" });

    const assumida = await app.agente
      .patch(`/api/conversations/${conversa.id}`)
      .send({ botEnabled: false, status: "humano" });
    const antes = (await mensagensDoTelefone(telefone)).filter((m) => m.direction === "saida").length;
    await webhook(evolutionTexto(telefone, "Recife"));

    expect(assumida.status).toBe(200);
    expect(assumida.body).toMatchObject({ botEnabled: false, status: "humano" });
    const mensagens = await mensagensDoTelefone(telefone);
    expect(mensagens[mensagens.length - 1]).toMatchObject({ direction: "entrada", body: "Recife" });
    expect(mensagens.filter((m) => m.direction === "saida")).toHaveLength(antes);
    const lead = (await leadPorTelefone(telefone))!;
    expect(lead.city).toBeNull();
  });

  it("em conversa do site grava a mensagem sem passar pelo WhatsApp", async () => {
    const aberta = await chat("sessao-teste-0006", "oi");

    const enviada = await app.agente
      .post(`/api/conversations/${aberta.body.conversationId}/messages`)
      .send({ body: "Posso ajudar?" });

    expect(enviada.status).toBe(201);
    expect(enviada.body.providerMessageId).toBeNull();
  });

  it("exige login e responde 404 para conversa inexistente", async () => {
    const semLogin = await app.anonimo.post("/api/conversations/1/messages").send({ body: "x" });
    const inexistente = await app.agente.post("/api/conversations/999999/messages").send({ body: "x" });
    const listaSemLogin = await app.anonimo.get("/api/conversations");

    expect(semLogin.status).toBe(401);
    expect(inexistente.status).toBe(404);
    expect(inexistente.body).toEqual({ erro: "nao_encontrado", error: "Não encontrado" });
    expect(listaSemLogin.status).toBe(401);
  });

  it("GET /api/conversations lista e filtra por canal e status", async () => {
    const todas = await app.agente.get("/api/conversations");
    const doSite = await app.agente.get("/api/conversations").query({ channel: "site" });
    const encerradas = await app.agente.get("/api/conversations").query({ status: "encerrada" });

    expect(todas.status).toBe(200);
    expect(doSite.body.length).toBeGreaterThan(0);
    expect(doSite.body.every((c: { channel: string }) => c.channel === "site")).toBe(true);
    expect(encerradas.body.every((c: { status: string }) => c.status === "encerrada")).toBe(true);
    expect(encerradas.body.length).toBeGreaterThan(0);
  });
});
