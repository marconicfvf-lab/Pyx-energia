import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { criarEmpresa, iniciarApp, vincularUsuario, type AppDeTeste } from "./apoio";
import { gerarCpf } from "./documentos-de-teste";

type Linha = Record<string, any>;

let app: AppDeTeste;
let empresaA: number;
let empresaB: number;
let empresaLista: number;
let empresaVencida: number;
let membroVendedorA: number;
let membroGeradorA: number;
let membroDesativadoA: number;
let membroAdminB: number;

async function consultar(sql: string, valores: unknown[] = []): Promise<Linha[]> {
  return (await app.banco.sql.query(sql, valores)).rows;
}

async function inserirLead(
  empresaId: number,
  nome: string,
  telefone: string,
  extra: { etapa?: string; origem?: string; diasSemMovimento?: number; responsavel?: number | null } = {},
): Promise<number> {
  const [linha] = await consultar(
    `insert into leads (empresa_id, name, phone, etapa, origem, responsavel_membro_id, ultima_movimentacao_em)
     values ($1, $2, $3, $4, $5, $6, now() - make_interval(secs => $7))
     returning id`,
    [
      empresaId,
      nome,
      telefone,
      extra.etapa ?? "novo_lead",
      extra.origem ?? "site",
      extra.responsavel ?? null,
      (extra.diasSemMovimento ?? 0) * 86_400,
    ],
  );
  return linha.id;
}

async function configurar(empresaId: number, ajustes: Record<string, unknown>): Promise<void> {
  await consultar("update empresas set configuracoes = configuracoes || $2::jsonb where id = $1", [
    empresaId,
    JSON.stringify(ajustes),
  ]);
}

beforeAll(async () => {
  app = await iniciarApp({ variaveis: { EMPRESA_PADRAO_SLUG: "pyx" } });
  empresaA = await criarEmpresa(app.banco, "empresa-a");
  empresaB = await criarEmpresa(app.banco, "empresa-b");
  empresaLista = await criarEmpresa(app.banco, "empresa-lista");
  empresaVencida = await criarEmpresa(app.banco, "empresa-vencida", {
    assinaturaVenceEm: new Date(Date.now() - 86_400_000),
  });
  for (const id of [empresaA, empresaLista]) {
    await configurar(id, {
      origensLead: ["site", "indicação", "campanha"],
      motivosPerda: ["Preço", "Outro"],
    });
  }

  await vincularUsuario(app.banco, "admin_a", empresaA, "administrador");
  ({ membroId: membroVendedorA } = await vincularUsuario(app.banco, "vendedor_a", empresaA, "vendedor"));
  ({ membroId: membroGeradorA } = await vincularUsuario(app.banco, "gerador_a", empresaA, "gerador"));
  ({ membroId: membroDesativadoA } = await vincularUsuario(app.banco, "vendedor_off_a", empresaA, "vendedor"));
  await consultar("update membros set ativo = false where id = $1", [membroDesativadoA]);
  ({ membroId: membroAdminB } = await vincularUsuario(app.banco, "admin_b", empresaB, "administrador"));
  await vincularUsuario(app.banco, "admin_lista", empresaLista, "administrador");
  await vincularUsuario(app.banco, "admin_vencida", empresaVencida, "administrador");
});

afterAll(async () => {
  await app.encerrar();
});

const admin = () => app.comoUsuario("admin_a");

describe("POST /api/leads/:id/etapa", () => {
  it("perdido exige motivo; com motivo grava; voltar a novo_lead limpa o motivo", async () => {
    const id = await inserirLead(empresaA, "Etapa Perda", "5581990000001");

    const semMotivo = await admin().post(`/api/leads/${id}/etapa`).send({ etapa: "perdido" });
    expect(semMotivo.status).toBe(400);
    expect(semMotivo.body.erro).toBe("motivo_obrigatorio");

    const comMotivo = await admin()
      .post(`/api/leads/${id}/etapa`)
      .send({ etapa: "perdido", motivoPerda: "Preço" });
    expect(comMotivo.status).toBe(200);
    expect(comMotivo.body).toMatchObject({ id, etapa: "perdido", motivoPerda: "Preço", stage: "perdido" });

    const reaberto = await admin().post(`/api/leads/${id}/etapa`).send({ etapa: "novo_lead" });
    expect(reaberto.status).toBe(200);
    expect(reaberto.body).toMatchObject({ etapa: "novo_lead", motivoPerda: null, observacaoPerda: null });
  });

  it("observação da perda: 500 caracteres passam; 501 é 400 corpo_invalido e não grava nada", async () => {
    const id = await inserirLead(empresaA, "Etapa Observacao", "5581990000999");

    const longa = await admin().post(`/api/leads/${id}/etapa`).send({ etapa: "perdido", motivoPerda: "Preço", observacaoPerda: "a".repeat(501) });
    expect(longa.status).toBe(400);
    expect(longa.body.erro).toBe("corpo_invalido");
    expect((await consultar("select etapa from leads where id = $1", [id]))[0]!.etapa).toBe("novo_lead");

    const limite = await admin().post(`/api/leads/${id}/etapa`).send({ etapa: "perdido", motivoPerda: "Preço", observacaoPerda: "a".repeat(500) });
    expect(limite.status).toBe(200);
    expect(limite.body.observacaoPerda).toHaveLength(500);
  });

  it("motivo fora da lista da empresa responde 400 motivo_invalido", async () => {
    const id = await inserirLead(empresaA, "Etapa Motivo", "5581990000002");

    const res = await admin().post(`/api/leads/${id}/etapa`).send({ etapa: "perdido", motivoPerda: "Chuva" });

    expect(res.status).toBe(400);
    expect(res.body.erro).toBe("motivo_invalido");
  });

  it("cliente_ativo sem cliente responde 400 cliente_obrigatorio", async () => {
    const id = await inserirLead(empresaA, "Etapa Cliente", "5581990000003");

    const res = await admin().post(`/api/leads/${id}/etapa`).send({ etapa: "cliente_ativo" });

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ erro: "cliente_obrigatorio", error: expect.any(String) });
    const [lead] = await consultar("select etapa from leads where id = $1", [id]);
    expect(lead.etapa).toBe("novo_lead");
  });

  it("id inexistente responde 404; corpo ou id inválidos respondem 400 corpo_invalido", async () => {
    const inexistente = await admin().post("/api/leads/2147483647/etapa").send({ etapa: "assinatura" });
    const etapaInvalida = await admin().post("/api/leads/1/etapa").send({ etapa: "ganho" });
    const chaveSobrando = await admin().post("/api/leads/1/etapa").send({ etapa: "assinatura", stage: "ganho" });
    const idInvalido = await admin().post("/api/leads/abc/etapa").send({ etapa: "assinatura" });

    expect(inexistente.status).toBe(404);
    expect(inexistente.body).toEqual({ erro: "nao_encontrado", error: "Não encontrado" });
    for (const res of [etapaInvalida, chaveSobrando, idInvalido]) {
      expect(res.status).toBe(400);
      expect(res.body).toEqual({ erro: "corpo_invalido", error: "Os dados enviados são inválidos" });
    }
  });

  it("lead de outra empresa responde 404", async () => {
    const idB = await inserirLead(empresaB, "Etapa Alheia", "5581990000004");

    const res = await admin().post(`/api/leads/${idB}/etapa`).send({ etapa: "assinatura" });

    expect(res.status).toBe(404);
    const [lead] = await consultar("select etapa from leads where id = $1", [idB]);
    expect(lead.etapa).toBe("novo_lead");
  });
});

describe("PUT /api/leads/:id/responsavel", () => {
  it("recusa gerador, membro desativado e membro de outra empresa com 400 responsavel_invalido", async () => {
    const id = await inserirLead(empresaA, "Resp Invalido", "5581990000011");

    for (const membroId of [membroGeradorA, membroDesativadoA, membroAdminB]) {
      const res = await admin().put(`/api/leads/${id}/responsavel`).send({ membroId });
      expect({ membroId, status: res.status, erro: res.body.erro }).toEqual({
        membroId,
        status: 400,
        erro: "responsavel_invalido",
      });
    }
    const [lead] = await consultar("select responsavel_membro_id from leads where id = $1", [id]);
    expect(lead.responsavel_membro_id).toBeNull();
  });

  it("vendedor ativo vira responsável, com nome, atividade e auditoria; null remove", async () => {
    const id = await inserirLead(empresaA, "Resp Valido", "5581990000012");

    const res = await admin().put(`/api/leads/${id}/responsavel`).send({ membroId: membroVendedorA });

    expect(res.status).toBe(200);
    expect(res.body.responsavelMembroId).toBe(membroVendedorA);
    expect(res.body.responsavelNome).toBe("vendedora@exemplo.test");
    const atividades = await consultar(
      "select type, content, autor_membro_id from activities where lead_id = $1 and type = 'mudanca_responsavel'",
      [id],
    );
    expect(atividades).toEqual([
      {
        type: "mudanca_responsavel",
        content: "Responsável alterado de ninguém para vendedora@exemplo.test.",
        autor_membro_id: expect.any(Number),
      },
    ]);
    const auditoria = await consultar(
      "select antes, depois from auditoria where acao = 'lead.responsavel' and entidade_id = $1",
      [String(id)],
    );
    expect(auditoria).toEqual([
      { antes: { responsavelMembroId: null }, depois: { responsavelMembroId: membroVendedorA } },
    ]);

    const limpo = await admin().put(`/api/leads/${id}/responsavel`).send({ membroId: null });
    expect(limpo.status).toBe(200);
    expect(limpo.body).toMatchObject({ responsavelMembroId: null, responsavelNome: null });
    const [ultima] = await consultar(
      "select content from activities where lead_id = $1 and type = 'mudanca_responsavel' order by id desc limit 1",
      [id],
    );
    expect(ultima.content).toBe("Responsável alterado de vendedora@exemplo.test para ninguém.");
  });

  it("lead inexistente responde 404", async () => {
    const res = await admin().put("/api/leads/2147483647/responsavel").send({ membroId: null });

    expect(res.status).toBe(404);
  });
});

describe("GET /api/leads e GET /api/leads/resumo", () => {
  const lista = () => app.comoUsuario("admin_lista");
  let idDe9Dias: number;
  let idDe5Dias: number;
  let idHoje: number;
  let idPerdido: number;
  let idAssinatura: number;
  let idCampanha: number;
  let idClienteAtivo: number;
  let idVendedor: number;
  let membroVendedor: number;

  beforeAll(async () => {
    ({ membroId: membroVendedor } = await vincularUsuario(app.banco, "vendedor_lista", empresaLista, "vendedor"));
    idDe9Dias = await inserirLead(empresaLista, "Parado Nove", "5581990000021", { diasSemMovimento: 9 });
    idDe5Dias = await inserirLead(empresaLista, "Parado Cinco", "5581990000022", { diasSemMovimento: 5 });
    idPerdido = await inserirLead(empresaLista, "Perdido Antigo", "5581990000023", {
      etapa: "perdido",
      diasSemMovimento: 30,
    });
    idClienteAtivo = await inserirLead(empresaLista, "Cliente Antigo", "5581990000024", {
      etapa: "cliente_ativo",
      diasSemMovimento: 40,
    });
    idHoje = await inserirLead(empresaLista, "Movido Hoje", "5581990000025");
    idAssinatura = await inserirLead(empresaLista, "Em Assinatura", "5581990000026", { etapa: "assinatura" });
    idCampanha = await inserirLead(empresaLista, "Da Campanha", "5581990000027", { origem: "campanha" });
    idVendedor = await inserirLead(empresaLista, "Do Vendedor", "5581990000028", { responsavel: membroVendedor });
    await consultar("update leads set created_at = now() - interval '2 days' where id = $1", [idDe9Dias]);
  });

  it("parados primeiro (movimentação mais antiga antes), depois os demais do mais novo ao mais antigo", async () => {
    const res = await lista().get("/api/leads");

    expect(res.status).toBe(200);
    const linhas = res.body as Array<{ id: number; diasParado: number | null }>;
    const ids = linhas.map((l) => l.id);
    expect(ids.slice(0, 2)).toEqual([idDe9Dias, idDe5Dias]);
    expect(ids.slice(2)).toEqual([idVendedor, idCampanha, idAssinatura, idHoje, idClienteAtivo, idPerdido].sort(
      (a, b) => b - a,
    ));
    const dias = Object.fromEntries(linhas.map((l) => [l.id, l.diasParado]));
    expect(dias[idDe9Dias]).toBe(9);
    expect(dias[idDe5Dias]).toBe(5);
    expect(dias[idHoje]).toBeNull();
    expect(dias[idPerdido]).toBeNull();
    expect(dias[idClienteAtivo]).toBeNull();
  });

  it("a fronteira do parado é a de diasParado(): 3 dias inteiros param, 2 dias e 23 h não", async () => {
    const quase = await inserirLead(empresaLista, "Quase Parado", "5581990000031", {
      diasSemMovimento: 3 - 60 / 86_400,
    });
    const exato = await inserirLead(empresaLista, "Parado Tres", "5581990000032", {
      diasSemMovimento: 3 + 60 / 86_400,
    });

    const res = await lista().get("/api/leads").query({ search: "Parado Tres" });
    const res2 = await lista().get("/api/leads").query({ search: "Quase Parado" });

    expect(res.body[0]).toMatchObject({ id: exato, diasParado: 3 });
    expect(res2.body[0]).toMatchObject({ id: quase, diasParado: null });
    const todos = await lista().get("/api/leads");
    const posicao = (id: number) => (todos.body as Array<{ id: number }>).findIndex((l) => l.id === id);
    expect(posicao(exato)).toBeLessThan(posicao(quase));
    expect(posicao(exato)).toBeLessThan(posicao(idHoje));
    // quase não é parado: entra entre os demais, por data de criação.
    expect(posicao(quase)).toBeGreaterThan(posicao(idDe5Dias));
    await consultar("delete from leads where id = any($1)", [[quase, exato]]);
  });

  it("filtra por etapa, por responsável (0 = sem responsável) e por origem", async () => {
    const porEtapa = await lista().get("/api/leads").query({ etapa: "assinatura" });
    const semResponsavel = await lista().get("/api/leads").query({ responsavelMembroId: 0 });
    const doVendedor = await lista().get("/api/leads").query({ responsavelMembroId: membroVendedor });
    const porOrigem = await lista().get("/api/leads").query({ origem: "campanha" });

    expect((porEtapa.body as Array<{ id: number }>).map((l) => l.id)).toEqual([idAssinatura]);
    const idsSem = (semResponsavel.body as Array<{ id: number }>).map((l) => l.id);
    expect(idsSem).toContain(idHoje);
    expect(idsSem).not.toContain(idVendedor);
    expect((doVendedor.body as Array<{ id: number }>).map((l) => l.id)).toEqual([idVendedor]);
    expect((porOrigem.body as Array<{ id: number }>).map((l) => l.id)).toEqual([idCampanha]);
    expect((doVendedor.body as Array<{ responsavelNome: string }>)[0].responsavelNome).toBe("vendedorlista@exemplo.test");
  });

  it("filtro inválido responde 400 corpo_invalido", async () => {
    const res = await lista().get("/api/leads").query({ etapa: "ganho" });

    expect(res.status).toBe(400);
    expect(res.body.erro).toBe("corpo_invalido");
  });

  it("traz a próxima ação: a tarefa em aberto de menor prazo", async () => {
    const id = await inserirLead(empresaLista, "Com Tarefa", "5581990000033");
    await consultar(
      `insert into follow_up_tasks (empresa_id, lead_id, title, due_at, completed) values
        ($1, $2, 'Depois', now() + interval '5 days', false),
        ($1, $2, 'Primeiro', now() + interval '1 day', false),
        ($1, $2, 'Já feita', now() - interval '1 day', true)`,
      [empresaLista, id],
    );

    const res = await lista().get(`/api/leads/${id}`);

    expect(res.status).toBe(200);
    expect(res.body.proximaAcao).toEqual({ titulo: "Primeiro", em: expect.any(String) });
    expect(res.body.tasks).toHaveLength(3);
    const semTarefa = await lista().get(`/api/leads/${idHoje}`);
    expect(semTarefa.body.proximaAcao).toBeNull();
  });

  it("traz clienteId do cliente ligado ao lead e null sem cliente", async () => {
    const id = await inserirLead(empresaLista, "Com Cliente", "5581990000034");
    const [entidade] = await consultar(
      "insert into entidades_faturadoras (empresa_id, nome, tipo) values ($1, 'Própria', 'propria') returning id",
      [empresaLista],
    );
    const [cliente] = await consultar(
      `insert into clientes (empresa_id, tipo_pessoa, nome, cpf_cnpj, entidade_faturadora_id, lead_id)
       values ($1, 'fisica', 'Com Cliente', $4, $2, $3) returning id`,
      [empresaLista, entidade.id, id, gerarCpf([2, 0, 0, 0, 0, 0, 0, 0, 2])],
    );

    const res = await lista().get(`/api/leads/${id}`);
    const sem = await lista().get(`/api/leads/${idHoje}`);

    expect(res.body.clienteId).toBe(cliente.id);
    expect(sem.body.clienteId).toBeNull();
  });

  it("o resumo conta por etapa, parados e sem responsável", async () => {
    const res = await lista().get("/api/leads/resumo");

    expect(res.status).toBe(200);
    const total = await consultar("select etapa, count(*)::int as n from leads where empresa_id = $1 group by etapa", [
      empresaLista,
    ]);
    const esperado = Object.fromEntries(
      ["novo_lead", "fatura_recebida", "proposta_enviada", "assinatura", "cliente_ativo", "perdido"].map((e) => [
        e,
        total.find((t) => t.etapa === e)?.n ?? 0,
      ]),
    );
    expect(res.body.porEtapa).toEqual(esperado);
    expect(res.body.porEtapa.perdido).toBe(1);
    expect(res.body.parados).toBe(2);
    const [sem] = await consultar(
      "select count(*)::int as n from leads where empresa_id = $1 and responsavel_membro_id is null",
      [empresaLista],
    );
    expect(res.body.semResponsavel).toBe(sem.n);
  });
});

describe("POST /api/leads/cadastrar (administrador)", () => {
  const corpo = (extra: Record<string, unknown> = {}) => ({
    name: "Cadastro Manual",
    phone: "(81) 99000-0041",
    ...extra,
  });

  it("sem origem ou com origem fora da lista responde 400 origem_invalida", async () => {
    const sem = await admin().post("/api/leads/cadastrar").send(corpo());
    const fora = await admin().post("/api/leads/cadastrar").send(corpo({ origem: "Rádio" }));

    for (const res of [sem, fora]) {
      expect(res.status).toBe(400);
      expect(res.body.erro).toBe("origem_invalida");
    }
    const [{ n }] = await consultar("select count(*)::int as n from leads where phone = '5581990000041'");
    expect(n).toBe(0);
  });

  it("telefone que não normaliza responde 400 telefone_invalido", async () => {
    const res = await admin().post("/api/leads/cadastrar").send(corpo({ origem: "site", phone: "12345678" }));

    expect(res.status).toBe(400);
    expect(res.body.erro).toBe("telefone_invalido");
  });

  it("com origem da lista cria o lead: source painel, telefone normalizado, sem responsável, com auditoria", async () => {
    const res = await admin()
      .post("/api/leads/cadastrar")
      .send(corpo({ origem: "indicação", city: "Recife", state: "PE", averageBill: 900, notes: "Indicado" }));

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      name: "Cadastro Manual",
      phone: "5581990000041",
      source: "painel",
      origemDetalhe: "painel",
      origem: "indicação",
      etapa: "novo_lead",
      responsavelMembroId: null,
      responsavelNome: null,
      diasParado: null,
      clienteId: null,
      proximaAcao: null,
      city: "Recife",
      state: "PE",
      averageBill: 900,
      notes: "Indicado",
    });
    const auditoria = await consultar(
      "select perfil, antes, depois from auditoria where acao = 'lead.criar' and entidade_id = $1",
      [String(res.body.id)],
    );
    expect(auditoria).toEqual([
      {
        perfil: "administrador",
        antes: null,
        depois: {
          name: "informado",
          phone: "informado",
          origem: "indicação",
          etapa: "novo_lead",
          responsavelMembroId: null,
        },
      },
    ]);
  });

  it("telefone que a empresa já tem responde 409 lead_ja_existe com o leadId", async () => {
    const existente = await inserirLead(empresaA, "Já Existe", "5581990000042");

    const res = await admin().post("/api/leads/cadastrar").send(corpo({ origem: "site", phone: "81 99000-0042" }));

    expect(res.status).toBe(409);
    expect(res.body).toEqual({ erro: "lead_ja_existe", error: expect.any(String), leadId: existente });
  });

  it("corpo com chave desconhecida responde 400 corpo_invalido", async () => {
    const res = await admin()
      .post("/api/leads/cadastrar")
      .send(corpo({ origem: "site", responsavelMembroId: membroVendedorA }));

    expect(res.status).toBe(400);
    expect(res.body.erro).toBe("corpo_invalido");
  });
});

describe("DELETE /api/leads/:id", () => {
  it("apaga o lead, as atividades, as tarefas e as conversas, e audita sem nome nem telefone", async () => {
    const id = await inserirLead(empresaA, "Nome Para Apagar", "5581990000051");
    await consultar("insert into activities (empresa_id, lead_id, type, content) values ($1, $2, 'nota', 'x')", [
      empresaA,
      id,
    ]);
    await consultar(
      "insert into follow_up_tasks (empresa_id, lead_id, title, due_at) values ($1, $2, 'Tarefa', now())",
      [empresaA, id],
    );
    const [conversa] = await consultar(
      "insert into conversations (empresa_id, lead_id, channel, contact_key) values ($1, $2, 'whatsapp', '5581990000051') returning id",
      [empresaA, id],
    );

    const res = await admin().delete(`/api/leads/${id}`);

    expect(res.status).toBe(204);
    expect(res.text).toBe("");
    const [{ leads }] = await consultar("select count(*)::int as leads from leads where id = $1", [id]);
    const [{ atividades }] = await consultar("select count(*)::int as atividades from activities where lead_id = $1", [id]);
    const [{ tarefas }] = await consultar("select count(*)::int as tarefas from follow_up_tasks where lead_id = $1", [id]);
    expect({ leads, atividades, tarefas }).toEqual({ leads: 0, atividades: 0, tarefas: 0 });
    expect(await consultar("select id from conversations where id = $1", [conversa.id])).toEqual([]);

    const registros = await consultar("select * from auditoria where acao = 'lead.excluir' and entidade_id = $1", [
      String(id),
    ]);
    expect(registros).toHaveLength(1);
    const texto = JSON.stringify(registros[0]);
    expect(texto).not.toContain("Nome Para Apagar");
    expect(texto).not.toContain("5581990000051");
    expect(registros[0]).toMatchObject({ entidade: "lead", perfil: "administrador" });

    const outraVez = await admin().delete(`/api/leads/${id}`);
    expect(outraVez.status).toBe(404);
  });

  it("apaga as conversas e mensagens do lead; as de outro lead e o descadastro do telefone ficam", async () => {
    const telefone = "5581990000053";
    const id = await inserirLead(empresaA, "Lead Com Conversa", telefone);
    const outro = await inserirLead(empresaA, "Lead Vizinho", "5581990000054");
    const novaConversa = async (lead: number, chave: string, corpos: string[]) => {
      const [conversa] = await consultar(
        "insert into conversations (empresa_id, lead_id, channel, contact_key) values ($1, $2, 'whatsapp', $3) returning id",
        [empresaA, lead, chave],
      );
      for (const corpo of corpos) {
        await consultar("insert into messages (empresa_id, conversation_id, direction, body) values ($1, $2, 'entrada', $3)", [
          empresaA,
          conversa.id,
          corpo,
        ]);
      }
      return conversa.id as number;
    };
    const conversaDoLead = await novaConversa(id, telefone, ["primeira mensagem", "segunda mensagem"]);
    const segundaConversa = await novaConversa(id, "sessao-site-do-lead", ["mensagem do site"]);
    const conversaDoOutro = await novaConversa(outro, "5581990000054", ["mensagem do vizinho"]);
    await consultar("insert into opt_outs (empresa_id, phone, reason) values ($1, $2, 'pediu para sair')", [empresaA, telefone]);

    const res = await admin().delete(`/api/leads/${id}`);

    expect(res.status).toBe(204);
    expect(await consultar("select id from conversations where id = $1", [conversaDoLead])).toEqual([]);
    expect(await consultar("select id from messages where conversation_id = $1", [conversaDoLead])).toEqual([]);
    expect(await consultar("select id from conversations where id = $1", [segundaConversa])).toEqual([]);
    expect(await consultar("select id from messages where conversation_id = $1", [segundaConversa])).toEqual([]);
    expect(await consultar("select 1 from conversations where id = $1", [conversaDoOutro])).toHaveLength(1);
    expect(await consultar("select body from messages where conversation_id = $1", [conversaDoOutro])).toEqual([
      { body: "mensagem do vizinho" },
    ]);
    expect(await consultar("select 1 from opt_outs where empresa_id = $1 and phone = $2", [empresaA, telefone])).toHaveLength(1);
  });

  it("lead de outra empresa responde 404 e não é apagado", async () => {
    const idB = await inserirLead(empresaB, "Lead Alheio", "5581990000052");

    const res = await admin().delete(`/api/leads/${idB}`);

    expect(res.status).toBe(404);
    const [{ n }] = await consultar("select count(*)::int as n from leads where id = $1", [idB]);
    expect(n).toBe(1);
  });
});

describe("PATCH /api/leads/:id (contrato antigo e dados de contato)", () => {
  it("stage ganho sem cliente responde 400 cliente_obrigatorio e não altera nada", async () => {
    const id = await inserirLead(empresaA, "Patch Ganho", "5581990000061");

    const res = await admin().patch(`/api/leads/${id}`).send({ name: "Outro Nome", stage: "ganho" });

    expect(res.status).toBe(400);
    expect(res.body.erro).toBe("cliente_obrigatorio");
    const [lead] = await consultar("select name, etapa from leads where id = $1", [id]);
    expect(lead).toEqual({ name: "Patch Ganho", etapa: "novo_lead" });
  });

  it("stage fatura vira etapa fatura_recebida, sem escrever outro stage", async () => {
    const id = await inserirLead(empresaA, "Patch Fatura", "5581990000062");

    const res = await admin().patch(`/api/leads/${id}`).send({ stage: "fatura" });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ etapa: "fatura_recebida", stage: "fatura" });
    const [atividade] = await consultar("select content, autor_membro_id from activities where lead_id = $1", [id]);
    expect(atividade.content).toBe("Etapa alterada de Novo lead para Fatura recebida.");
    expect(atividade.autor_membro_id).toEqual(expect.any(Number));
  });

  it("stage antigo sem equivalente exato usa a função do banco (documentos → assinatura)", async () => {
    const id = await inserirLead(empresaA, "Patch Documentos", "5581990000063");

    const res = await admin().patch(`/api/leads/${id}`).send({ stage: "documentos" });

    expect(res.status).toBe(200);
    expect(res.body.etapa).toBe("assinatura");
  });

  it("altera dados de contato e audita antes e depois com os pessoais como alterado", async () => {
    const id = await inserirLead(empresaA, "Nome Antigo", "5581990000064");

    const res = await admin()
      .patch(`/api/leads/${id}`)
      .send({ name: "Nome Novo", phone: "(81) 99000-0099", city: "Olinda" });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ name: "Nome Novo", phone: "5581990000099", city: "Olinda" });
    const [registro] = await consultar(
      "select antes, depois, perfil from auditoria where acao = 'lead.alterar' and entidade_id = $1",
      [String(id)],
    );
    expect(registro).toEqual({
      perfil: "administrador",
      antes: { name: "alterado", phone: "alterado", city: "alterado" },
      depois: { name: "alterado", phone: "alterado", city: "alterado" },
    });
    expect(JSON.stringify(registro)).not.toContain("Nome Novo");
  });

  it("telefone de outro lead da empresa responde 409 lead_ja_existe com o id dele", async () => {
    const outro = await inserirLead(empresaA, "Outro Lead", "5581990000065");
    const id = await inserirLead(empresaA, "Quer Trocar", "5581990000066");

    const res = await admin().patch(`/api/leads/${id}`).send({ phone: "81 99000-0065" });

    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ erro: "lead_ja_existe", leadId: outro });
  });

  it("telefone inválido responde 400 telefone_invalido; corpo vazio ou com chave desconhecida, 400 corpo_invalido", async () => {
    const id = await inserirLead(empresaA, "Patch Invalido", "5581990000067");

    const telefone = await admin().patch(`/api/leads/${id}`).send({ phone: "12345678" });
    const vazio = await admin().patch(`/api/leads/${id}`).send({});
    const desconhecida = await admin().patch(`/api/leads/${id}`).send({ etapa: "assinatura" });

    expect(telefone.body.erro).toBe("telefone_invalido");
    expect(vazio.body.erro).toBe("corpo_invalido");
    expect(desconhecida.body.erro).toBe("corpo_invalido");
    for (const res of [telefone, vazio, desconhecida]) expect(res.status).toBe(400);
  });
});

describe("GET /api/auditoria e GET /api/avisos", () => {
  it("devolve as ações do administrador, mais nova primeiro, e respeita limite e antesDe", async () => {
    const id = await inserirLead(empresaA, "Auditado", "5581990000071");
    await admin().put(`/api/leads/${id}/responsavel`).send({ membroId: membroVendedorA });
    await admin().post(`/api/leads/${id}/etapa`).send({ etapa: "assinatura" });
    await admin().delete(`/api/leads/${id}`);

    const res = await admin().get("/api/auditoria").query({ limite: 3 });

    expect(res.status).toBe(200);
    const entradas = res.body as Array<Record<string, any>>;
    expect(entradas.map((e) => e.acao)).toEqual(["lead.excluir", "lead.etapa", "lead.responsavel"]);
    expect(entradas.map((e) => e.entidadeId)).toEqual([String(id), String(id), String(id)]);
    expect(entradas[0]).toMatchObject({ perfil: "administrador", entidade: "lead", membroNome: "admina@exemplo.test" });
    expect(entradas[1]).toMatchObject({
      antes: { etapa: "novo_lead" },
      depois: { etapa: "assinatura" },
    });
    expect(entradas[2].depois).toEqual({ responsavelMembroId: membroVendedorA });
    const ids = entradas.map((e) => e.id);
    expect([...ids].sort((a, b) => b - a)).toEqual(ids);

    const pagina = await admin().get("/api/auditoria").query({ limite: 2, antesDe: ids[0] });
    expect((pagina.body as Array<{ id: number }>).map((e) => e.id)).toEqual(ids.slice(1));
    expect((pagina.body as Array<{ acao: string }>).map((e) => e.acao)).toEqual(["lead.etapa", "lead.responsavel"]);

    const padrao = await admin().get("/api/auditoria");
    expect(padrao.status).toBe(200);
    expect((padrao.body as unknown[]).length).toBeLessThanOrEqual(50);
  });

  it("só mostra a auditoria da própria empresa", async () => {
    const res = await app.comoUsuario("admin_b").get("/api/auditoria");

    expect(res.status).toBe(200);
    const empresas = await consultar("select distinct empresa_id from auditoria where id = any($1)", [
      (res.body as Array<{ id: number }>).map((e) => e.id),
    ]);
    expect(empresas.every((e) => e.empresa_id === empresaB)).toBe(true);
  });

  it("limite fora de 1 a 100 ou antesDe inválido respondem 400 corpo_invalido", async () => {
    for (const consulta of [{ limite: 0 }, { limite: 101 }, { antesDe: 0 }, { antesDe: "abc" }]) {
      const res = await admin().get("/api/auditoria").query(consulta);
      expect({ consulta, status: res.status, erro: res.body.erro }).toEqual({
        consulta,
        status: 400,
        erro: "corpo_invalido",
      });
    }
  });

  it("lista avisos e resolve; avisos de outra empresa respondem 404", async () => {
    const lead = await inserirLead(empresaA, "Com Aviso", "5581990000072");
    const [aviso] = await consultar(
      "insert into avisos (empresa_id, tipo, lead_id, solicitante_membro_id) values ($1, 'contato_repetido', $2, $3) returning id",
      [empresaA, lead, membroVendedorA],
    );

    const abertos = await admin().get("/api/avisos").query({ abertos: "true" });
    expect(abertos.status).toBe(200);
    expect(abertos.body).toContainEqual({
      id: aviso.id,
      tipo: "contato_repetido",
      leadId: lead,
      leadNome: "Com Aviso",
      solicitanteNome: "vendedora@exemplo.test",
      criadoEm: expect.any(String),
      resolvidoEm: null,
    });

    const resolvido = await admin().post(`/api/avisos/${aviso.id}/resolver`);
    expect(resolvido.status).toBe(200);
    expect(resolvido.body).toMatchObject({ id: aviso.id, resolvidoEm: expect.any(String) });

    const depois = await admin().get("/api/avisos").query({ abertos: "true" });
    expect((depois.body as Array<{ id: number }>).map((a) => a.id)).not.toContain(aviso.id);
    const todos = await admin().get("/api/avisos");
    expect((todos.body as Array<{ id: number }>).map((a) => a.id)).toContain(aviso.id);

    const alheio = await app.comoUsuario("admin_b").post(`/api/avisos/${aviso.id}/resolver`);
    expect(alheio.status).toBe(404);
    const invalido = await admin().post("/api/avisos/abc/resolver");
    expect(invalido.status).toBe(400);
  });
});

describe("empresa com assinatura vencida", () => {
  it("lê leads (200) mas não muda etapa (403 assinatura_vencida)", async () => {
    const id = await inserirLead(empresaVencida, "Lead Vencida", "5581990000081");
    const vencida = app.comoUsuario("admin_vencida");

    const leitura = await vencida.get("/api/leads");
    const resumo = await vencida.get("/api/leads/resumo");
    const etapa = await vencida.post(`/api/leads/${id}/etapa`).send({ etapa: "assinatura" });
    const cadastro = await vencida.post("/api/leads/cadastrar").send({ name: "Novo Lead", phone: "81 99000-0082" });

    expect(leitura.status).toBe(200);
    expect(resumo.status).toBe(200);
    expect(etapa.status).toBe(403);
    expect(etapa.body.erro).toBe("assinatura_vencida");
    expect(cadastro.status).toBe(403);
    expect(cadastro.body.erro).toBe("assinatura_vencida");
    const [lead] = await consultar("select etapa from leads where id = $1", [id]);
    expect(lead.etapa).toBe("novo_lead");
  });
});

describe("resposta do formulário público", () => {
  it("não leva campo interno do CRM", async () => {
    const res = await app.anonimo.post("/api/leads").send({
      name: "Visitante Teste",
      phone: "(81) 99000-0091",
      customerType: "CPF",
      state: "PE",
      city: "Recife",
      averageBill: 800,
      estimatedMonthlySavings: 160,
      estimatedAnnualSavings: 1920,
      consentAccepted: true,
      consentText: "Autorizo o contato comercial conforme a LGPD, de forma livre.",
    });

    expect(res.status).toBe(201);
    for (const interno of [
      "etapa",
      "origem",
      "origemDetalhe",
      "responsavelMembroId",
      "responsavelNome",
      "ultimaMovimentacaoEm",
      "diasParado",
      "motivoPerda",
      "observacaoPerda",
      "clienteId",
      "proximaAcao",
    ]) {
      expect(Object.keys(res.body)).not.toContain(interno);
    }
  });
});
