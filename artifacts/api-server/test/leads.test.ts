import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { baixarBytes, iniciarApp, type AppDeTeste } from "./apoio";
import { gerarCnpj } from "./documentos-de-teste";

const CNPJ_DE_TESTE = gerarCnpj([1, 2, 3, 4, 5, 6, 7, 8, 0, 0, 0, 1]);

const CONSENTIMENTO =
  "Autorizo a PYX Energia a tratar meus dados para contato comercial e simulação de economia, conforme a LGPD.";

function corpoDeLead(sobrescrever: Record<string, unknown> = {}) {
  return {
    name: "Ana Teste",
    phone: "(81) 99999-0001",
    customerType: "CPF",
    state: "PE",
    city: "Recife",
    averageBill: 800,
    estimatedMonthlySavings: 160,
    estimatedAnnualSavings: 1920,
    consentAccepted: true,
    consentText: CONSENTIMENTO,
    ...sobrescrever,
  };
}

let app: AppDeTeste;

beforeAll(async () => {
  app = await iniciarApp();
});

afterAll(async () => {
  await app.encerrar();
});

async function criarLead(sobrescrever: Record<string, unknown> = {}): Promise<number> {
  const res = await app.anonimo.post("/api/leads").send(corpoDeLead(sobrescrever));
  expect(res.status).toBe(201);
  return res.body.id as number;
}

describe("POST /api/leads", () => {
  it("cria o lead com telefone em E.164, consentimento preenchido e o texto recebido", async () => {
    const antes = Date.now();
    const res = await app.anonimo.post("/api/leads").send(corpoDeLead());

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      name: "Ana Teste",
      phone: "5581999990001",
      stage: "novo",
      source: "calculator",
      city: "Recife",
      state: "PE",
      averageBill: 800,
    });

    const { rows } = await app.banco.sql.query(
      "select name, phone, customer_type, state, city, average_bill, estimated_monthly_savings, estimated_annual_savings, source, origem, etapa, stage, consent_at, consent_text from leads where id = $1",
      [res.body.id],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      name: "Ana Teste",
      phone: "5581999990001",
      customer_type: "CPF",
      state: "PE",
      city: "Recife",
      average_bill: 800,
      estimated_monthly_savings: 160,
      estimated_annual_savings: 1920,
      source: "calculator",
      origem: "site",
      etapa: "novo_lead",
      stage: "novo",
      consent_text: CONSENTIMENTO,
    });
    expect(rows[0].consent_at).toBeInstanceOf(Date);
    expect(rows[0].consent_at.getTime()).toBeGreaterThanOrEqual(antes - 1000);
    expect(rows[0].consent_at.getTime()).toBeLessThanOrEqual(Date.now() + 1000);
  });

  it("formulário com parâmetro de anúncio na origem grava a origem anúncio", async () => {
    const res = await app.anonimo
      .post("/api/leads")
      .send(corpoDeLead({ phone: "81 99999-0004", source: "calculator | gclid=abc" }));

    expect(res.status).toBe(201);
    const { rows } = await app.banco.sql.query("select source, origem from leads where id = $1", [res.body.id]);
    expect(rows).toEqual([{ source: "calculator | gclid=abc", origem: "anúncio" }]);
  });

  it("com o mesmo telefone, em outro formato, não cria um segundo lead", async () => {
    const primeira = await app.anonimo
      .post("/api/leads")
      .send(corpoDeLead({ name: "Bruno Teste", phone: "81 99999-0002" }));
    const segunda = await app.anonimo
      .post("/api/leads")
      .send(corpoDeLead({ name: "Bruno Teste", phone: "+55 81 99999-0002", averageBill: 900 }));

    expect(primeira.status).toBe(201);
    expect(segunda.status).toBe(201);
    expect(segunda.body.id).toBe(primeira.body.id);

    const { rows } = await app.banco.sql.query(
      "select id, average_bill from leads where phone = '5581999990002'",
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe(primeira.body.id);
  });

  it("com telefone inválido responde 400 e não grava nada", async () => {
    const res = await app.anonimo.post("/api/leads").send(corpoDeLead({ phone: "12345678" }));

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "Telefone inválido" });
    const { rows } = await app.banco.sql.query("select count(*)::int as total from leads where name = 'Ana Teste' and phone like '%12345678'");
    expect(rows[0].total).toBe(0);
  });

  it("sem aceite do consentimento responde 400", async () => {
    const res = await app.anonimo
      .post("/api/leads")
      .send(corpoDeLead({ phone: "81 99999-0003", consentAccepted: false }));

    expect(res.status).toBe(400);
    const { rows } = await app.banco.sql.query("select count(*)::int as total from leads where phone = '5581999990003'");
    expect(rows[0].total).toBe(0);
  });
});

describe("GET /api/leads", () => {
  let idMaria: number;
  let idCarlos: number;

  beforeAll(async () => {
    idMaria = await criarLead({ name: "Maria Listagem", phone: "81 99999-0011", state: "CE" });
    idCarlos = await criarLead({
      name: "Carlos Listagem",
      phone: "81 99999-0012",
      customerType: "CNPJ",
      averageBill: 6000,
    });
    await app.agente.patch(`/api/leads/${idCarlos}`).send({ stage: "fatura" });
  });

  it("sem login responde 401", async () => {
    const res = await app.anonimo.get("/api/leads");

    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: "Autenticação necessária" });
  });

  it("com login devolve os leads, do mais novo para o mais antigo", async () => {
    const res = await app.agente.get("/api/leads");

    expect(res.status).toBe(200);
    const nomes = (res.body as Array<{ name: string }>).map((l) => l.name);
    expect(nomes).toEqual(expect.arrayContaining(["Ana Teste", "Maria Listagem", "Carlos Listagem"]));
    const ids = (res.body as Array<{ id: number }>).map((l) => l.id);
    expect(ids.indexOf(idCarlos)).toBeLessThan(ids.indexOf(idMaria));
  });

  it("filtra por etapa", async () => {
    const res = await app.agente.get("/api/leads").query({ stage: "fatura" });

    expect(res.status).toBe(200);
    expect((res.body as Array<{ id: number }>).map((l) => l.id)).toEqual([idCarlos]);
  });

  it("filtra por busca no nome e no telefone", async () => {
    const porNome = await app.agente.get("/api/leads").query({ search: "maria list" });
    const porTelefone = await app.agente.get("/api/leads").query({ search: "5581999990012" });

    expect((porNome.body as Array<{ id: number }>).map((l) => l.id)).toEqual([idMaria]);
    expect((porTelefone.body as Array<{ id: number }>).map((l) => l.id)).toEqual([idCarlos]);
  });

  it("filtra por estado, tipo de cliente e conta mínima", async () => {
    const porEstado = await app.agente.get("/api/leads").query({ state: "CE" });
    const porTipo = await app.agente.get("/api/leads").query({ customerType: "CNPJ" });
    const porConta = await app.agente.get("/api/leads").query({ minBill: 5000 });

    expect((porEstado.body as Array<{ id: number }>).map((l) => l.id)).toEqual([idMaria]);
    expect((porTipo.body as Array<{ id: number }>).map((l) => l.id)).toEqual([idCarlos]);
    expect((porConta.body as Array<{ id: number }>).map((l) => l.id)).toEqual([idCarlos]);
  });
});

describe("GET /api/leads/:id", () => {
  it("devolve o lead com atividades e tarefas, e 404 para um id que não existe", async () => {
    const id = await criarLead({ name: "Detalhe Teste", phone: "81 99999-0021" });
    await app.agente.post(`/api/leads/${id}/activities`).send({ type: "nota", content: "Primeira nota" });

    const res = await app.agente.get(`/api/leads/${id}`);
    const inexistente = await app.agente.get("/api/leads/999999");
    const semLogin = await app.anonimo.get(`/api/leads/${id}`);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id, name: "Detalhe Teste", tasks: [] });
    expect(res.body.activities).toHaveLength(1);
    expect(inexistente.status).toBe(404);
    expect(inexistente.body).toEqual({ erro: "nao_encontrado", error: "Não encontrado" });
    expect(semLogin.status).toBe(401);
  });
});

describe("PATCH /api/leads/:id", () => {
  it("muda a etapa e grava uma atividade mudanca_etapa", async () => {
    const id = await criarLead({ name: "Etapa Teste", phone: "81 99999-0031" });

    const res = await app.agente.patch(`/api/leads/${id}`).send({ stage: "proposta" });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id, stage: "proposta" });
    const lead = await app.banco.sql.query("select stage from leads where id = $1", [id]);
    expect(lead.rows[0].stage).toBe("proposta");
    const atividades = await app.banco.sql.query(
      "select type, content from activities where lead_id = $1",
      [id],
    );
    expect(atividades.rows).toEqual([
      { type: "mudanca_etapa", content: "Etapa alterada de Novo lead para Proposta enviada." },
    ]);
  });

  it("repetir a mesma etapa não grava nova atividade", async () => {
    const id = await criarLead({ name: "Repete Teste", phone: "81 99999-0032" });
    await app.agente.patch(`/api/leads/${id}`).send({ stage: "fatura" });

    const res = await app.agente.patch(`/api/leads/${id}`).send({ stage: "fatura" });

    expect(res.status).toBe(200);
    const atividades = await app.banco.sql.query(
      "select count(*)::int as total from activities where lead_id = $1",
      [id],
    );
    expect(atividades.rows[0].total).toBe(1);
  });

  it("grava observações sem mexer na etapa, responde 404 se o lead não existe e 401 sem login", async () => {
    const id = await criarLead({ name: "Observacao Teste", phone: "81 99999-0033" });

    const res = await app.agente.patch(`/api/leads/${id}`).send({ notes: "Prefere contato à tarde" });
    const inexistente = await app.agente.patch("/api/leads/999999").send({ stage: "fatura" });
    const semLogin = await app.anonimo.patch(`/api/leads/${id}`).send({ stage: "fatura" });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ notes: "Prefere contato à tarde", stage: "novo" });
    expect(inexistente.status).toBe(404);
    expect(semLogin.status).toBe(401);
    const atividades = await app.banco.sql.query(
      "select count(*)::int as total from activities where lead_id = $1",
      [id],
    );
    expect(atividades.rows[0].total).toBe(0);
  });
});

describe("notas do lead", () => {
  it("cria notas com o autor logado e lista da mais nova para a mais antiga", async () => {
    const id = await criarLead({ name: "Notas Teste", phone: "81 99999-0041" });

    const primeira = await app.agente
      .post(`/api/leads/${id}/activities`)
      .send({ type: "nota", content: "Ligou pedindo retorno" });
    const segunda = await app.agente
      .post(`/api/leads/${id}/activities`)
      .send({ type: "ligacao", content: "Retornei a ligação" });
    const lista = await app.agente.get(`/api/leads/${id}/activities`);

    expect(primeira.status).toBe(201);
    expect(primeira.body).toMatchObject({
      leadId: id,
      type: "nota",
      content: "Ligou pedindo retorno",
      authorId: "user_teste",
    });
    expect(segunda.status).toBe(201);
    expect(lista.status).toBe(200);
    expect((lista.body as Array<{ content: string }>).map((a) => a.content)).toEqual([
      "Retornei a ligação",
      "Ligou pedindo retorno",
    ]);
  });

  it("rejeita nota sem conteúdo (400), lead inexistente (404) e falta de login (401)", async () => {
    const id = await criarLead({ name: "Notas Erro Teste", phone: "81 99999-0042" });

    const semConteudo = await app.agente.post(`/api/leads/${id}/activities`).send({ type: "nota" });
    const inexistente = await app.agente
      .post("/api/leads/999999/activities")
      .send({ type: "nota", content: "x" });
    const listaInexistente = await app.agente.get("/api/leads/999999/activities");
    const semLogin = await app.anonimo
      .post(`/api/leads/${id}/activities`)
      .send({ type: "nota", content: "x" });

    expect(semConteudo.status).toBe(400);
    expect(inexistente.status).toBe(404);
    expect(listaInexistente.status).toBe(404);
    expect(semLogin.status).toBe(401);
  });
});

describe("tarefas do lead", () => {
  it("cria tarefa, atualiza o próximo retorno do lead e lista por vencimento", async () => {
    const id = await criarLead({ name: "Tarefas Teste", phone: "81 99999-0051" });

    const tardia = await app.agente
      .post(`/api/leads/${id}/tasks`)
      .send({ title: "Enviar proposta", dueAt: "2031-03-10T15:00:00.000Z" });
    const cedo = await app.agente
      .post(`/api/leads/${id}/tasks`)
      .send({ title: "Ligar de manhã", dueAt: "2031-03-05T12:00:00.000Z" });
    const lista = await app.agente.get(`/api/leads/${id}/tasks`);

    expect(tardia.status).toBe(201);
    expect(tardia.body).toMatchObject({ leadId: id, title: "Enviar proposta", completed: false });
    expect(cedo.status).toBe(201);
    expect((lista.body as Array<{ title: string }>).map((t) => t.title)).toEqual([
      "Ligar de manhã",
      "Enviar proposta",
    ]);
    const lead = await app.banco.sql.query("select next_follow_up_at from leads where id = $1", [id]);
    expect(lead.rows[0].next_follow_up_at.toISOString()).toBe("2031-03-05T12:00:00.000Z");
  });

  it("PATCH /api/tasks/:id conclui e reabre a tarefa", async () => {
    const id = await criarLead({ name: "Concluir Teste", phone: "81 99999-0052" });
    const tarefa = await app.agente
      .post(`/api/leads/${id}/tasks`)
      .send({ title: "Confirmar fatura", dueAt: "2031-04-01T12:00:00.000Z" });

    const concluida = await app.agente.patch(`/api/tasks/${tarefa.body.id}`).send({ completed: true });
    const noBanco = await app.banco.sql.query("select completed, completed_at from follow_up_tasks where id = $1", [tarefa.body.id]);
    const reaberta = await app.agente.patch(`/api/tasks/${tarefa.body.id}`).send({ completed: false });

    expect(concluida.status).toBe(200);
    expect(concluida.body.completed).toBe(true);
    expect(concluida.body.completedAt).not.toBeNull();
    expect(noBanco.rows[0].completed).toBe(true);
    expect(noBanco.rows[0].completed_at).toBeInstanceOf(Date);
    expect(reaberta.status).toBe(200);
    expect(reaberta.body).toMatchObject({ completed: false, completedAt: null });
  });

  it("rejeita lead ou tarefa inexistentes (404) e falta de login (401)", async () => {
    const id = await criarLead({ name: "Tarefas Erro Teste", phone: "81 99999-0053" });

    const leadInexistente = await app.agente
      .post("/api/leads/999999/tasks")
      .send({ title: "x", dueAt: "2031-04-01T12:00:00.000Z" });
    const tarefaInexistente = await app.agente.patch("/api/tasks/999999").send({ completed: true });
    const semLogin = await app.anonimo
      .post(`/api/leads/${id}/tasks`)
      .send({ title: "x", dueAt: "2031-04-01T12:00:00.000Z" });

    expect(leadInexistente.status).toBe(404);
    expect(tarefaInexistente.status).toBe(404);
    expect(tarefaInexistente.body).toEqual({ erro: "nao_encontrado", error: "Não encontrado" });
    expect(semLogin.status).toBe(401);
  });
});

describe("POST /api/leads com telefone de lead existente", () => {
  it("não devolve ao anônimo nenhum dado interno do lead que já existia", async () => {
    const { rows } = await app.banco.sql.query(
      `insert into leads (name, phone, customer_type, company, job_title, segment, unit_count, state, city,
         distributor, average_bill, source, stage, notes, next_follow_up_at, contract_years, generator_name,
         estimated_monthly_savings, estimated_annual_savings, created_at, updated_at)
       values ('Nome Antigo', '5581999990071', 'CNPJ', 'Empresa Antiga', 'Diretor Antigo', 'clinica', 3, 'PE',
         'Olinda', 'Neoenergia Pernambuco', 5000, 'whatsapp', 'proposta', 'Nota interna sigilosa',
         now() + interval '2 days', 5, 'Usina Antiga', 999, 11988,
         now() - interval '30 days', now() - interval '10 days')
       returning id`,
    );
    const id = rows[0].id as number;
    const antes = Date.now();

    const res = await app.anonimo
      .post("/api/leads")
      .send(corpoDeLead({ name: "Visitante", phone: "(81) 99999-0071", customerType: "CPF", city: "Recife" }));

    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      id,
      name: "Visitante",
      phone: "5581999990071",
      customerType: "CPF",
      cpfCnpj: null,
      company: null,
      jobTitle: null,
      segment: null,
      unitCount: null,
      state: "PE",
      city: "Recife",
      distributor: null,
      averageBill: 800,
      estimatedMonthlySavings: 160,
      estimatedAnnualSavings: 1920,
      source: "calculator",
      stage: "novo",
      consentAt: expect.any(String),
      consentText: CONSENTIMENTO,
      createdAt: expect.any(String),
      updatedAt: expect.any(String),
      nextFollowUpAt: null,
      notes: null,
    });
    for (const campo of ["consentAt", "createdAt", "updatedAt"] as const) {
      expect(new Date(res.body[campo]).getTime(), campo).toBeGreaterThanOrEqual(antes - 1000);
    }
    const texto = JSON.stringify(res.body);
    for (const antigo of ["Nome Antigo", "Empresa Antiga", "Diretor Antigo", "Nota interna", "proposta", "whatsapp", "Neoenergia", "Usina Antiga"]) {
      expect(texto).not.toContain(antigo);
    }
  });

  it("devolve os campos opcionais que esta submissão informou", async () => {
    await app.banco.sql.query(
      "insert into leads (name, phone, stage, notes) values ('Outro Antigo', '5581999990072', 'fatura', 'nota')",
    );
    const res = await app.anonimo.post("/api/leads").send(
      corpoDeLead({
        phone: "81 99999-0072",
        customerType: "CNPJ",
        cpfCnpj: CNPJ_DE_TESTE,
        company: "Farmácia Nova",
        jobTitle: "Sócia",
        segment: "farmacia",
        unitCount: 2,
        distributor: "Neoenergia Pernambuco",
      }),
    );
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      customerType: "CNPJ",
      cpfCnpj: CNPJ_DE_TESTE,
      company: "Farmácia Nova",
      jobTitle: "Sócia",
      segment: "farmacia",
      unitCount: 2,
      distributor: "Neoenergia Pernambuco",
      stage: "novo",
      notes: null,
    });
  });
});

describe("documentos do lead", () => {
  const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
  const HTML = Buffer.from("<script>alert(1)</script>");

  async function inserir(
    leadId: number,
    doc: { kind: string; mime: string; nome: string | null; legenda: string | null; bytes: Buffer },
  ): Promise<number> {
    const { rows } = await app.banco.sql.query(
      "insert into lead_documents (lead_id, kind, mime_type, file_name, caption, content) values ($1, $2, $3, $4, $5, $6) returning id",
      [leadId, doc.kind, doc.mime, doc.nome, doc.legenda, doc.bytes],
    );
    return rows[0].id;
  }

  it("lista só os metadados e baixa os bytes, com imagem aberta no navegador", async () => {
    const id = await criarLead({ name: "Documentos Teste", phone: "81 99999-0061" });
    const docId = await inserir(id, {
      kind: "fatura",
      mime: "image/jpeg",
      nome: "fatura março.jpg",
      legenda: "minha fatura",
      bytes: JPEG,
    });

    const lista = await app.agente.get(`/api/leads/${id}/documents`);
    const download = await app.agente
      .get(`/api/documents/${docId}/download`)
      .buffer(true)
      .parse(baixarBytes);

    expect(lista.status).toBe(200);
    expect(lista.body).toHaveLength(1);
    expect(lista.body[0]).toMatchObject({
      id: docId,
      kind: "fatura",
      mimeType: "image/jpeg",
      fileName: "fatura março.jpg",
      caption: "minha fatura",
    });
    expect(lista.body[0]).not.toHaveProperty("content");
    expect(download.status).toBe(200);
    expect(download.headers["content-type"]).toBe("image/jpeg");
    expect(download.headers["x-content-type-options"]).toBe("nosniff");
    expect(download.headers["content-disposition"]).toBe(
      "inline; filename=\"fatura mar_o.jpg\"; filename*=UTF-8''fatura%20mar%C3%A7o.jpg",
    );
    expect(Buffer.compare(download.body as Buffer, JPEG)).toBe(0);
  });

  it("força download de anexo para o que não é imagem nem PDF", async () => {
    const id = await criarLead({ name: "Anexo Teste", phone: "81 99999-0062" });
    const docId = await inserir(id, {
      kind: "outro",
      mime: "text/html",
      nome: null,
      legenda: null,
      bytes: HTML,
    });

    const download = await app.agente
      .get(`/api/documents/${docId}/download`)
      .buffer(true)
      .parse(baixarBytes);

    expect(download.status).toBe(200);
    expect(download.headers["content-disposition"]).toBe(
      `attachment; filename="documento-${docId}"; filename*=UTF-8''documento-${docId}`,
    );
    expect(Buffer.compare(download.body as Buffer, HTML)).toBe(0);
  });

  it("SVG baixa como anexo, com CSP sandbox", async () => {
    const id = await criarLead({ name: "Svg Teste", phone: "81 99999-0064" });
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    const docId = await inserir(id, { kind: "fatura", mime: "image/svg+xml", nome: "f.svg", legenda: null, bytes: svg });

    const download = await app.agente.get(`/api/documents/${docId}/download`).buffer(true).parse(baixarBytes);

    expect(download.status).toBe(200);
    expect(download.headers["content-disposition"]).toBe("attachment; filename=\"f.svg\"; filename*=UTF-8''f.svg");
    expect(download.headers["content-security-policy"]).toBe("sandbox");
  });

  it("PNG, JPEG, WEBP, GIF e PDF abrem inline; só o PDF fica sem CSP sandbox", async () => {
    const id = await criarLead({ name: "Inline Teste", phone: "81 99999-0065" });
    for (const mime of ["image/png", "image/jpeg", "image/webp", "image/gif", "application/pdf"]) {
      const docId = await inserir(id, { kind: "fatura", mime, nome: "a", legenda: null, bytes: JPEG });
      const download = await app.agente.get(`/api/documents/${docId}/download`).buffer(true).parse(baixarBytes);
      expect(download.headers["content-disposition"], mime).toBe("inline; filename=\"a\"; filename*=UTF-8''a");
      if (mime === "application/pdf") expect(download.headers["content-security-policy"], mime).toBeUndefined();
      else expect(download.headers["content-security-policy"], mime).toBe("sandbox");
    }
    const docId = await inserir(id, { kind: "fatura", mime: "image/bmp", nome: "a", legenda: null, bytes: JPEG });
    const bmp = await app.agente.get(`/api/documents/${docId}/download`).buffer(true).parse(baixarBytes);
    expect(bmp.headers["content-disposition"]).toBe("attachment; filename=\"a\"; filename*=UTF-8''a");
  });

  it("PDF baixa sem CSP; imagem e HTML mantêm sandbox", async () => {
    const id = await criarLead({ name: "Pdf Teste", phone: "81 99999-0066" });
    const pdf = await inserir(id, { kind: "fatura", mime: "application/pdf", nome: "f.pdf", legenda: null, bytes: JPEG });
    const png = await inserir(id, { kind: "fatura", mime: "image/png", nome: "f.png", legenda: null, bytes: JPEG });
    const html = await inserir(id, { kind: "outro", mime: "text/html", nome: "f.html", legenda: null, bytes: HTML });

    const baixar = (docId: number) =>
      app.agente.get(`/api/documents/${docId}/download`).buffer(true).parse(baixarBytes);
    const [resPdf, resPng, resHtml] = [await baixar(pdf), await baixar(png), await baixar(html)];

    expect(resPdf.headers["content-security-policy"]).toBeUndefined();
    expect(resPng.headers["content-security-policy"]).toBe("sandbox");
    expect(resHtml.headers["content-security-policy"]).toBe("sandbox");
  });

  it("id fora do limite do inteiro responde 400", async () => {
    const lead = await app.agente.get("/api/leads/99999999999");
    const download = await app.agente.get("/api/documents/99999999999/download");
    const tarefa = await app.agente.patch("/api/tasks/99999999999").send({ completed: true });

    expect(lead.status).toBe(400);
    expect(download.status).toBe(400);
    expect(tarefa.status).toBe(400);
  });

  it("responde 404 para lead ou documento inexistentes e 401 sem login", async () => {
    const id = await criarLead({ name: "Documentos Erro Teste", phone: "81 99999-0063" });

    const leadInexistente = await app.agente.get("/api/leads/999999/documents");
    const documentoInexistente = await app.agente.get("/api/documents/999999/download");
    const listaSemLogin = await app.anonimo.get(`/api/leads/${id}/documents`);
    const downloadSemLogin = await app.anonimo.get("/api/documents/1/download");

    expect(leadInexistente.status).toBe(404);
    expect(documentoInexistente.status).toBe(404);
    expect(documentoInexistente.body).toEqual({ erro: "nao_encontrado", error: "Não encontrado" });
    expect(listaSemLogin.status).toBe(401);
    expect(downloadSemLogin.status).toBe(401);
  });
});

describe("GET /api/dashboard/kpis", () => {
  it("sem login responde 401", async () => {
    const res = await app.anonimo.get("/api/dashboard/kpis");

    expect(res.status).toBe(401);
  });

  it("conta leads por etapa, soma a economia mensal e conta retornos vencidos", async () => {
    await app.banco.sql.query("truncate leads restart identity cascade");
    await app.banco.sql.query(`
      insert into leads (name, phone, stage, estimated_monthly_savings) values
        ('Kpi Novo Um', '5581999990101', 'novo', 100),
        ('Kpi Novo Dois', '5581999990102', 'novo', 50),
        ('Kpi Qualificacao', '5581999990103', 'qualificacao', 200),
        ('Kpi Fatura', '5581999990104', 'fatura', null),
        ('Kpi Ganho', '5581999990105', 'ganho', 300),
        ('Kpi Perdido', '5581999990106', 'perdido', null)
    `);
    await app.banco.sql.query(`
      insert into follow_up_tasks (lead_id, title, due_at, completed) values
        (1, 'Vencida aberta', now() - interval '1 day', false),
        (1, 'Vencida concluída', now() - interval '1 day', true),
        (2, 'Futura aberta', now() + interval '1 day', false)
    `);

    const res = await app.agente.get("/api/dashboard/kpis");

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      totalLeads: 6,
      newLeads: 2,
      activeLeads: 4,
      wonLeads: 1,
      lostLeads: 1,
      monthlySavings: 650,
      dueFollowUps: 1,
    });
  });
});
