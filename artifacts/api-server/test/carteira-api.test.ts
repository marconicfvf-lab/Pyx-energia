import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { criarEmpresa, iniciarApp, vincularUsuario, type AppDeTeste } from "./apoio";

type Linha = Record<string, any>;

let app: AppDeTeste;
let empresa: number;
let outraEmpresa: number;
let membroV1: number;
let membroV2: number;
let leadV1: number;
let leadV2: number;
let leadSemDono: number;
let conversaV1: number;
let conversaV2: number;

const NOME_V2 = "Lead Do Vendedor Dois";
const NOME_SEM_DONO = "Lead Sem Dono";
const TELEFONE_V2 = "5581991110002";
const TELEFONE_SEM_DONO = "5581991110003";

async function consultar(sql: string, valores: unknown[] = []): Promise<Linha[]> {
  return (await app.banco.sql.query(sql, valores)).rows;
}

async function inserirLead(nome: string, telefone: string, responsavel: number | null, etapa = "novo_lead") {
  const [linha] = await consultar(
    `insert into leads (empresa_id, name, phone, etapa, origem, responsavel_membro_id)
     values ($1, $2, $3, $4, 'site', $5) returning id`,
    [empresa, nome, telefone, etapa, responsavel],
  );
  return linha.id as number;
}

async function inserirConversa(leadId: number, contato: string): Promise<number> {
  const [linha] = await consultar(
    "insert into conversations (empresa_id, lead_id, channel, contact_key) values ($1, $2, 'whatsapp', $3) returning id",
    [empresa, leadId, contato],
  );
  return linha.id;
}

beforeAll(async () => {
  app = await iniciarApp({ variaveis: { EMPRESA_PADRAO_SLUG: "pyx" } });
  empresa = await criarEmpresa(app.banco, "carteira");
  outraEmpresa = await criarEmpresa(app.banco, "outra-carteira");
  await consultar("update empresas set configuracoes = configuracoes || $2::jsonb where id = $1", [
    empresa,
    JSON.stringify({ origensLead: ["site", "indicação"], diasLeadParado: 4 }),
  ]);
  await vincularUsuario(app.banco, "admin_c", empresa, "administrador");
  ({ membroId: membroV1 } = await vincularUsuario(app.banco, "vendedor_1", empresa, "vendedor"));
  ({ membroId: membroV2 } = await vincularUsuario(app.banco, "vendedor_2", empresa, "vendedor"));
  await vincularUsuario(app.banco, "gerador_c", empresa, "gerador");
  await vincularUsuario(app.banco, "admin_outra", outraEmpresa, "administrador");

  leadV1 = await inserirLead("Lead Do Vendedor Um", "5581991110001", membroV1, "fatura_recebida");
  leadV2 = await inserirLead(NOME_V2, TELEFONE_V2, membroV2, "assinatura");
  leadSemDono = await inserirLead(NOME_SEM_DONO, TELEFONE_SEM_DONO, null);
  conversaV1 = await inserirConversa(leadV1, "5581991110001");
  conversaV2 = await inserirConversa(leadV2, TELEFONE_V2);
});

afterAll(async () => {
  await app.encerrar();
});

const v1 = () => app.comoUsuario("vendedor_1");
const admin = () => app.comoUsuario("admin_c");

describe("carteira do vendedor: leitura", () => {
  it("V1 vê em GET /leads só os leads dele; nada do lead de V2 nem do sem responsável aparece", async () => {
    const res = await v1().get("/api/leads");

    expect(res.status).toBe(200);
    expect((res.body as Array<{ id: number }>).map((l) => l.id)).toEqual([leadV1]);
    const texto = JSON.stringify(res.body);
    for (const proibido of [NOME_V2, NOME_SEM_DONO, TELEFONE_V2, TELEFONE_SEM_DONO]) {
      expect(texto).not.toContain(proibido);
    }
    expect(res.body[0]).toMatchObject({ etapa: "fatura_recebida", responsavelMembroId: membroV1 });
  });

  it("GET /leads/:id de lead alheio ou sem responsável responde 404; o próprio responde 200", async () => {
    const alheio = await v1().get(`/api/leads/${leadV2}`);
    const semDono = await v1().get(`/api/leads/${leadSemDono}`);
    const proprio = await v1().get(`/api/leads/${leadV1}`);

    expect(alheio.status).toBe(404);
    expect(alheio.body).toEqual({ erro: "nao_encontrado", error: "Não encontrado" });
    expect(semDono.status).toBe(404);
    expect(proprio.status).toBe(200);
    expect(proprio.body.id).toBe(leadV1);
  });

  it("os filtros do V1 não alcançam além da carteira dele", async () => {
    const semResponsavel = await v1().get("/api/leads").query({ responsavelMembroId: 0 });
    const doOutro = await v1().get("/api/leads").query({ responsavelMembroId: membroV2 });
    const porEtapa = await v1().get("/api/leads").query({ etapa: "assinatura" });
    const busca = await v1().get("/api/leads").query({ search: "Dois" });

    for (const res of [semResponsavel, doOutro, porEtapa, busca]) {
      expect(res.status).toBe(200);
      expect(res.body).toEqual([]);
    }
  });

  it("GET /leads/resumo de V1 conta só a carteira dele", async () => {
    const res = await v1().get("/api/leads/resumo");

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      porEtapa: {
        novo_lead: 0,
        fatura_recebida: 1,
        proposta_enviada: 0,
        assinatura: 0,
        cliente_ativo: 0,
        perdido: 0,
      },
      parados: 0,
      semResponsavel: 0,
    });
    const doAdmin = await admin().get("/api/leads/resumo");
    expect(doAdmin.body.semResponsavel).toBeGreaterThanOrEqual(1);
    expect(doAdmin.body.porEtapa.assinatura).toBe(1);
  });

  it("V1 vê em GET /conversations só as conversas dos leads dele", async () => {
    const lista = await v1().get("/api/conversations");
    const propria = await v1().get(`/api/conversations/${conversaV1}`);
    const alheia = await v1().get(`/api/conversations/${conversaV2}`);

    expect(lista.status).toBe(200);
    expect((lista.body as Array<{ id: number }>).map((c) => c.id)).toEqual([conversaV1]);
    expect(propria.status).toBe(200);
    expect(alheia.status).toBe(404);
  });

  it("GET /eu de V1 traz configuracoes só com origensLead e diasLeadParado", async () => {
    const res = await v1().get("/api/eu");

    expect(res.status).toBe(200);
    expect(res.body.empresaAtiva.perfil).toBe("vendedor");
    expect(res.body.empresaAtiva.configuracoes).toEqual({ origensLead: ["site", "indicação"], diasLeadParado: 4 });
  });

  it("o lead passa a aparecer para V1 quando o administrador o entrega a ele", async () => {
    const id = await inserirLead("Lead Repassado", "5581991110004", null);
    const antes = await v1().get(`/api/leads/${id}`);
    await admin().put(`/api/leads/${id}/responsavel`).send({ membroId: membroV1 });
    const depois = await v1().get(`/api/leads/${id}`);

    expect(antes.status).toBe(404);
    expect(depois.status).toBe(200);
    expect(depois.body.responsavelMembroId).toBe(membroV1);
  });
});

describe("carteira do vendedor: cadastro manual", () => {
  it("V1 cadastra: origem vendedor e ele como responsável, mesmo enviando origem site", async () => {
    const res = await v1()
      .post("/api/leads/cadastrar")
      .send({ name: "Cadastrado Por V1", phone: "(81) 99111-0010", origem: "site" });

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      name: "Cadastrado Por V1",
      phone: "5581991110010",
      origem: "vendedor",
      source: "painel",
      etapa: "novo_lead",
      responsavelMembroId: membroV1,
    });
    const [lead] = await consultar("select origem, responsavel_membro_id, source from leads where id = $1", [res.body.id]);
    expect(lead).toEqual({ origem: "vendedor", responsavel_membro_id: membroV1, source: "painel" });
    const [auditoria] = await consultar("select perfil, membro_id from auditoria where acao = 'lead.criar' and entidade_id = $1", [
      String(res.body.id),
    ]);
    expect(auditoria).toEqual({ perfil: "vendedor", membro_id: membroV1 });
    const lista = await v1().get("/api/leads");
    expect((lista.body as Array<{ id: number }>).map((l) => l.id)).toContain(res.body.id);
  });

  it("V1 cadastra o telefone que é dele: 409 lead_ja_existe com o id dele", async () => {
    const res = await v1().post("/api/leads/cadastrar").send({ name: "Repetido Meu", phone: "81 99111-0001" });

    expect(res.status).toBe(409);
    expect(res.body).toEqual({ erro: "lead_ja_existe", error: expect.any(String), leadId: leadV1 });
  });

  it("V1 cadastra o telefone de um lead de V2: 409 contato_em_atendimento só com erro e error, e o administrador é avisado uma vez", async () => {
    const tentativa = () => v1().post("/api/leads/cadastrar").send({ name: "Quero Esse", phone: "(81) 99111-0002" });

    const res = await tentativa();

    expect(res.status).toBe(409);
    expect(Object.keys(res.body).sort()).toEqual(["erro", "error"]);
    expect(res.body.erro).toBe("contato_em_atendimento");
    const texto = JSON.stringify(res.body);
    expect(texto).not.toContain(NOME_V2);
    expect(texto).not.toContain(String(leadV2));
    expect(texto).not.toContain(TELEFONE_V2);
    const [{ n }] = await consultar("select count(*)::int as n from leads where phone = $1", [TELEFONE_V2]);
    expect(n).toBe(1);

    const avisos = await admin().get("/api/avisos").query({ abertos: "true" });
    expect(avisos.status).toBe(200);
    const doLead = (avisos.body as Array<Linha>).filter((a) => a.leadId === leadV2);
    expect(doLead).toEqual([
      {
        id: expect.any(Number),
        tipo: "contato_repetido",
        leadId: leadV2,
        leadNome: NOME_V2,
        solicitanteNome: "vendedor1@exemplo.test",
        criadoEm: expect.any(String),
        resolvidoEm: null,
      },
    ]);

    const repetida = await tentativa();
    expect(repetida.status).toBe(409);
    const depois = await admin().get("/api/avisos").query({ abertos: "true" });
    expect((depois.body as Array<Linha>).filter((a) => a.leadId === leadV2)).toHaveLength(1);

    const resolvido = await admin().post(`/api/avisos/${doLead[0].id}/resolver`);
    expect(resolvido.status).toBe(200);
    expect(resolvido.body.resolvidoEm).toEqual(expect.any(String));
    const abertos = await admin().get("/api/avisos").query({ abertos: "true" });
    expect((abertos.body as Array<Linha>).filter((a) => a.leadId === leadV2)).toEqual([]);
  });

  it("o telefone de um lead sem responsável também responde contato_em_atendimento ao vendedor", async () => {
    const res = await v1().post("/api/leads/cadastrar").send({ name: "Quero Esse Tambem", phone: "81 99111-0003" });

    expect(res.status).toBe(409);
    expect(Object.keys(res.body).sort()).toEqual(["erro", "error"]);
    const avisos = await admin().get("/api/avisos").query({ abertos: "true" });
    expect((avisos.body as Array<Linha>).some((a) => a.leadId === leadSemDono)).toBe(true);
  });

  it("telefone inválido responde 400 telefone_invalido", async () => {
    const res = await v1().post("/api/leads/cadastrar").send({ name: "Sem Telefone", phone: "12345678" });

    expect(res.status).toBe(400);
    expect(res.body.erro).toBe("telefone_invalido");
  });

  it("V1 não escolhe o responsável: chave responsavelMembroId responde 400 corpo_invalido", async () => {
    const res = await v1()
      .post("/api/leads/cadastrar")
      .send({ name: "Escolhe Dono", phone: "81 99111-0011", responsavelMembroId: membroV2 });

    expect(res.status).toBe(400);
    expect(res.body.erro).toBe("corpo_invalido");
  });
});

describe("carteira do vendedor: o que é só do administrador", () => {
  it("PATCH com stage responde 403 perfil_sem_permissao e o lead não muda", async () => {
    const res = await v1().patch(`/api/leads/${leadV1}`).send({ stage: "ganho" });

    expect(res.status).toBe(403);
    expect(res.body.erro).toBe("perfil_sem_permissao");
    const [lead] = await consultar("select etapa, stage from leads where id = $1", [leadV1]);
    expect(lead).toEqual({ etapa: "fatura_recebida", stage: "fatura" });
  });

  it("PATCH com etapa, responsável ou motivo responde 400 corpo_invalido", async () => {
    for (const corpo of [{ etapa: "assinatura" }, { responsavelMembroId: membroV2 }, { motivoPerda: "Outro" }]) {
      const res = await v1().patch(`/api/leads/${leadV1}`).send(corpo);
      expect({ corpo, status: res.status, erro: res.body.erro }).toEqual({
        corpo,
        status: 400,
        erro: "corpo_invalido",
      });
    }
  });

  it("etapa, responsável, exclusão, avisos, auditoria, campanhas, kpis e envio de mensagem respondem 403 perfil_sem_permissao", async () => {
    const chamadas: Array<[string, string, unknown?]> = [
      ["post", `/api/leads/${leadV1}/etapa`, { etapa: "assinatura" }],
      ["put", `/api/leads/${leadV1}/responsavel`, { membroId: membroV2 }],
      ["delete", `/api/leads/${leadV1}`],
      ["get", "/api/avisos"],
      ["post", "/api/avisos/1/resolver"],
      ["get", "/api/auditoria"],
      ["get", "/api/campaigns"],
      ["post", "/api/campaigns", { name: "x" }],
      ["get", "/api/dashboard/kpis"],
      ["patch", `/api/conversations/${conversaV1}`, { botEnabled: false }],
      ["post", `/api/conversations/${conversaV1}/messages`, { body: "oi" }],
      ["get", "/api/membros"],
    ];
    for (const [metodo, rota, corpo] of chamadas) {
      const res = await (v1() as any)[metodo](rota).send(corpo ?? {});
      expect({ rota: `${metodo} ${rota}`, status: res.status, erro: res.body.erro }).toEqual({
        rota: `${metodo} ${rota}`,
        status: 403,
        erro: "perfil_sem_permissao",
      });
    }
    const [lead] = await consultar("select etapa, responsavel_membro_id from leads where id = $1", [leadV1]);
    expect(lead).toEqual({ etapa: "fatura_recebida", responsavel_membro_id: membroV1 });
    const mensagens = await consultar("select count(*)::int as n from messages where conversation_id = $1", [conversaV1]);
    expect(mensagens[0].n).toBe(0);
  });
});

describe("carteira do vendedor: o lead dele", () => {
  it("V1 corrige o nome do próprio lead e a alteração é auditada como dele", async () => {
    const id = await inserirLead("Nome Errado", "5581991110020", membroV1);

    const res = await v1().patch(`/api/leads/${id}`).send({ name: "Nome Certo", city: "Recife" });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id, name: "Nome Certo", city: "Recife", responsavelMembroId: membroV1 });
    const [registro] = await consultar("select perfil, membro_id from auditoria where acao = 'lead.alterar' and entidade_id = $1", [
      String(id),
    ]);
    expect(registro).toEqual({ perfil: "vendedor", membro_id: membroV1 });
  });

  it("V1 não altera lead alheio: 404, e o nome continua o mesmo", async () => {
    const res = await v1().patch(`/api/leads/${leadV2}`).send({ name: "Invadido" });

    expect(res.status).toBe(404);
    const [lead] = await consultar("select name from leads where id = $1", [leadV2]);
    expect(lead.name).toBe(NOME_V2);
  });

  it("V1 inclui nota e tarefa no próprio lead: 201, atividade com o autor V1", async () => {
    const nota = await v1().post(`/api/leads/${leadV1}/activities`).send({ type: "ligacao", content: "Liguei hoje" });
    const tarefa = await v1()
      .post(`/api/leads/${leadV1}/tasks`)
      .send({ title: "Retornar", dueAt: "2031-01-10T12:00:00.000Z" });

    expect(nota.status).toBe(201);
    expect(nota.body).toMatchObject({ leadId: leadV1, type: "ligacao", content: "Liguei hoje" });
    expect(tarefa.status).toBe(201);
    const [atividade] = await consultar("select autor_membro_id, type from activities where id = $1", [nota.body.id]);
    expect(atividade).toEqual({ autor_membro_id: membroV1, type: "ligacao" });

    const detalhe = await v1().get(`/api/leads/${leadV1}`);
    expect(detalhe.body.proximaAcao).toEqual({ titulo: "Retornar", em: "2031-01-10T12:00:00.000Z" });
    const concluida = await v1().patch(`/api/tasks/${tarefa.body.id}`).send({ completed: true });
    expect(concluida.status).toBe(200);
    expect(concluida.body.completed).toBe(true);
    const timeline = await v1().get(`/api/leads/${leadV1}/activities`);
    expect(timeline.status).toBe(200);
    const tarefas = await v1().get(`/api/leads/${leadV1}/tasks`);
    expect(tarefas.status).toBe(200);
  });

  it("V1 não escreve nem lê a timeline de lead alheio: 404", async () => {
    const [tarefaAlheia] = await consultar(
      "insert into follow_up_tasks (empresa_id, lead_id, title, due_at) values ($1, $2, 'Do V2', now()) returning id",
      [empresa, leadV2],
    );

    const respostas = await Promise.all([
      v1().post(`/api/leads/${leadV2}/activities`).send({ type: "nota", content: "Intrusa" }),
      v1().post(`/api/leads/${leadV2}/tasks`).send({ title: "Intrusa", dueAt: "2031-01-10T12:00:00.000Z" }),
      v1().get(`/api/leads/${leadV2}/activities`),
      v1().get(`/api/leads/${leadV2}/tasks`),
      v1().get(`/api/leads/${leadV2}/documents`),
      v1().patch(`/api/tasks/${tarefaAlheia.id}`).send({ completed: true }),
    ]);

    for (const res of respostas) expect(res.status).toBe(404);
    const [{ n }] = await consultar("select count(*)::int as n from activities where lead_id = $1 and content = 'Intrusa'", [leadV2]);
    expect(n).toBe(0);
    const [tarefa] = await consultar("select completed from follow_up_tasks where id = $1", [tarefaAlheia.id]);
    expect(tarefa.completed).toBe(false);
  });

  it("atividade do tipo mudanca_etapa ou mudanca_responsavel não é aceita: 400 corpo_invalido", async () => {
    for (const type of ["mudanca_etapa", "mudanca_responsavel"]) {
      const res = await v1().post(`/api/leads/${leadV1}/activities`).send({ type, content: "forjada" });
      expect({ type, status: res.status, erro: res.body.erro }).toEqual({ type, status: 400, erro: "corpo_invalido" });
    }
  });
});

describe("carteira do vendedor: telefone no PATCH", () => {
  it("V1 troca para o telefone de um lead de V2: 409 contato_em_atendimento só com erro e error, nada muda", async () => {
    const id = await inserirLead("Quer Trocar Telefone", "5581991110040", membroV1);

    const res = await v1().patch(`/api/leads/${id}`).send({ phone: "(81) 99111-0002" });

    expect(res.status).toBe(409);
    expect(Object.keys(res.body).sort()).toEqual(["erro", "error"]);
    expect(res.body.erro).toBe("contato_em_atendimento");
    const [meu] = await consultar("select phone, name from leads where id = $1", [id]);
    expect(meu).toEqual({ phone: "5581991110040", name: "Quer Trocar Telefone" });
    const [dele] = await consultar("select phone, name, responsavel_membro_id from leads where id = $1", [leadV2]);
    expect(dele).toEqual({ phone: TELEFONE_V2, name: NOME_V2, responsavel_membro_id: membroV2 });
  });
});

describe("isolamento entre empresas e documentos fora da carteira", () => {
  it("o administrador de outra empresa não vê nem conta os leads desta", async () => {
    const outro = app.comoUsuario("admin_outra");
    const lista = await outro.get("/api/leads");
    const resumo = await outro.get("/api/leads/resumo");
    const detalhe = await outro.get(`/api/leads/${leadV1}`);

    expect(lista.status).toBe(200);
    expect(lista.body).toEqual([]);
    expect(resumo.body).toEqual({
      porEtapa: { novo_lead: 0, fatura_recebida: 0, proposta_enviada: 0, assinatura: 0, cliente_ativo: 0, perdido: 0 },
      parados: 0,
      semResponsavel: 0,
    });
    expect(detalhe.status).toBe(404);
  });

  it("V1 recebe 404 ao baixar documento de lead de V2 ou de lead sem responsável; o do próprio lead baixa", async () => {
    const documento = async (lead: number) => {
      const [d] = await consultar(
        `insert into lead_documents (empresa_id, lead_id, kind, mime_type, file_name, content)
         values ($1, $2, 'fatura', 'application/pdf', 'f.pdf', '\\x255044462d'::bytea) returning id`,
        [empresa, lead],
      );
      return d.id as number;
    };
    const deV2 = await documento(leadV2);
    const semDono = await documento(leadSemDono);
    const proprio = await documento(leadV1);

    expect((await v1().get(`/api/documents/${deV2}/download`)).status).toBe(404);
    expect((await v1().get(`/api/documents/${semDono}/download`)).status).toBe(404);
    expect((await v1().get(`/api/documents/${proprio}/download`)).status).toBe(200);
  });
});

describe("perfil gerador", () => {
  it("GET /leads, GET /leads/resumo, GET /conversations e POST /leads/cadastrar respondem 403", async () => {
    const gerador = app.comoUsuario("gerador_c");
    const respostas = [
      await gerador.get("/api/leads"),
      await gerador.get("/api/leads/resumo"),
      await gerador.get(`/api/leads/${leadV1}`),
      await gerador.get("/api/conversations"),
      await gerador.post("/api/leads/cadastrar").send({ name: "Gerador Cadastra", phone: "81 99111-0030" }),
      await gerador.get("/api/avisos"),
    ];

    for (const res of respostas) {
      expect(res.status).toBe(403);
      expect(res.body.erro).toBe("perfil_sem_permissao");
    }
    const [{ n }] = await consultar("select count(*)::int as n from leads where phone = '5581991110030'");
    expect(n).toBe(0);
  });

  it("GET /eu do gerador não traz configuracoes", async () => {
    const res = await app.comoUsuario("gerador_c").get("/api/eu");

    expect(res.status).toBe(200);
    expect(res.body.empresaAtiva.perfil).toBe("gerador");
    expect(res.body.empresaAtiva).not.toHaveProperty("configuracoes");
  });
});
