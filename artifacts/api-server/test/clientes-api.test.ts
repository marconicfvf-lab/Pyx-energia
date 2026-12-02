import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { criarEmpresa, iniciarApp, vincularUsuario, type AppDeTeste } from "./apoio";
import { gerarCnpj, gerarCpf } from "./documentos-de-teste";

type Linha = Record<string, any>;

let app: AppDeTeste;
let empresa: number;
let outraEmpresa: number;
let membroV1: number;
let membroV2: number;
let membroGerador: number;
let distribuidoraPe: number;
let distribuidoraSp: number;

const TEXTO_LIMITE = "O plano da empresa atingiu o limite de clientes";

async function consultar(sql: string, valores: unknown[] = []): Promise<Linha[]> {
  return (await app.banco.sql.query(sql, valores)).rows;
}

beforeAll(async () => {
  app = await iniciarApp({ variaveis: { EMPRESA_PADRAO_SLUG: "pyx" } });
  empresa = await criarEmpresa(app.banco, "clientes");
  outraEmpresa = await criarEmpresa(app.banco, "clientes-outra");
  await vincularUsuario(app.banco, "admin_cli", empresa, "administrador");
  ({ membroId: membroV1 } = await vincularUsuario(app.banco, "vendedor_cli_1", empresa, "vendedor"));
  ({ membroId: membroV2 } = await vincularUsuario(app.banco, "vendedor_cli_2", empresa, "vendedor"));
  ({ membroId: membroGerador } = await vincularUsuario(app.banco, "gerador_cli", empresa, "gerador"));
  await vincularUsuario(app.banco, "admin_outra_cli", outraEmpresa, "administrador");
  [{ id: distribuidoraPe }] = await consultar("select id from distribuidoras where nome = 'Neoenergia Pernambuco'");
  [{ id: distribuidoraSp }] = await consultar("select id from distribuidoras where nome = 'CPFL Paulista'");
});

afterAll(async () => {
  await app.encerrar();
});

const admin = () => app.comoUsuario("admin_cli");
const outraAdmin = () => app.comoUsuario("admin_outra_cli");
const vendedor1 = () => app.comoUsuario("vendedor_cli_1");
const vendedor2 = () => app.comoUsuario("vendedor_cli_2");

let contador = 0;
/** CPF válido e diferente a cada chamada, calculado pelo teste. */
function cpfNovo(): string {
  contador += 1;
  const base = String(100_000_000 + contador).split("").map(Number);
  return gerarCpf(base);
}
/** CNPJ válido e diferente a cada chamada, calculado pelo teste. */
function cnpjNovo(): string {
  contador += 1;
  const base = String(10_000_000 + contador).split("").map(Number);
  return gerarCnpj([...base, 0, 0, 0, 1]);
}
function telefoneNovo(): string {
  contador += 1;
  return `5581${String(900_000_000 + contador)}`;
}

/** Empresa própria do teste, com plano de limite de clientes e um administrador. */
async function empresaComLimite(slug: string, limiteClientes: number | null) {
  const id = await criarEmpresa(app.banco, slug);
  const [plano] = await consultar("insert into planos (nome, limite_clientes) values ($1, $2) returning id", [
    `Plano ${slug}`,
    limiteClientes,
  ]);
  await consultar("update empresas set plano_id = $1 where id = $2", [plano.id, id]);
  const clerk = `admin_${slug}`;
  await vincularUsuario(app.banco, clerk, id, "administrador");
  return { id, quem: () => app.comoUsuario(clerk) };
}

async function inserirLead(
  etapa: string,
  opcoes: { empresaId?: number; nome?: string; cpfCnpj?: string | null; responsavel?: number | null; consentimento?: boolean } = {},
): Promise<number> {
  const [linha] = await consultar(
    `insert into leads (empresa_id, name, phone, cpf_cnpj, etapa, origem, responsavel_membro_id, consent_at, consent_text)
     values ($1, $2, $3, $4, $5, 'site', $6, $7, $8) returning id`,
    [
      opcoes.empresaId ?? empresa,
      opcoes.nome ?? "Lead Exemplo",
      telefoneNovo(),
      opcoes.cpfCnpj === undefined ? null : opcoes.cpfCnpj,
      etapa,
      opcoes.responsavel ?? null,
      opcoes.consentimento ? new Date("2026-11-20T12:00:00Z") : null,
      opcoes.consentimento ? "Aceito ser contatado (texto de exemplo)" : null,
    ],
  );
  return linha.id as number;
}

async function criarCliente(sobrescrever: Record<string, unknown> = {}, quem = admin()): Promise<Linha> {
  const res = await quem.post("/api/clientes").send({ nome: "Cliente Exemplo", cpfCnpj: cpfNovo(), ...sobrescrever });
  expect({ status: res.status, corpo: res.body }).toMatchObject({ status: 201 });
  return res.body;
}

const novaUnidade = (sobrescrever: Record<string, unknown> = {}) => {
  contador += 1;
  return {
    numero: `UC${contador}`,
    distribuidoraId: distribuidoraPe,
    uf: "PE",
    cidade: "Recife",
    ...sobrescrever,
  };
};

async function criarUnidade(clienteId: number, sobrescrever: Record<string, unknown> = {}): Promise<Linha> {
  const res = await admin().post(`/api/clientes/${clienteId}/unidades`).send(novaUnidade(sobrescrever));
  expect({ status: res.status, corpo: res.body }).toMatchObject({ status: 201 });
  return res.body;
}

async function auditoriaDe(acao: string, entidadeId: number): Promise<Linha[]> {
  return consultar("select perfil, empresa_id, antes, depois from auditoria where acao = $1 and entidade_id = $2 order by id", [
    acao,
    String(entidadeId),
  ]);
}

const comMascara = (cpf: string) => `${cpf.slice(0, 3)}.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-${cpf.slice(9)}`;

describe("criar cliente", () => {
  it("CPF válido: 201, tipoPessoa fisica, em_adesao, entidade propria; a auditoria não traz nome, documento nem e-mail", async () => {
    const cpf = cpfNovo();
    const res = await admin()
      .post("/api/clientes")
      .send({ nome: "Cliente Sigiloso", cpfCnpj: comMascara(cpf), email: "cliente@exemplo.test", telefone: "5581988880000" });

    expect(res.status).toBe(201);
    const [propria] = await consultar("select id from entidades_faturadoras where empresa_id = $1 and tipo = 'propria'", [empresa]);
    expect(res.body).toMatchObject({
      nome: "Cliente Sigiloso",
      cpfCnpj: cpf,
      tipoPessoa: "fisica",
      situacao: "em_adesao",
      email: "cliente@exemplo.test",
      telefone: "5581988880000",
      entidadeFaturadoraId: propria.id,
      responsavelMembroId: null,
      leadId: null,
    });
    const [registro, ...resto] = await auditoriaDe("cliente.criar", res.body.id);
    expect(resto).toHaveLength(0);
    expect(registro).toMatchObject({ perfil: "administrador", empresa_id: empresa, antes: null });
    expect(registro.depois).toMatchObject({ tipoPessoa: "fisica", situacao: "em_adesao", entidadeFaturadoraId: propria.id });
    const texto = JSON.stringify(registro);
    for (const proibido of ["Cliente Sigiloso", cpf, "cliente@exemplo.test", "5581988880000"]) expect(texto).not.toContain(proibido);
  });

  it("CNPJ válido: tipoPessoa juridica; a entidade propria só é criada uma vez", async () => {
    const cnpj = cnpjNovo();
    const res = await admin().post("/api/clientes").send({ nome: "Empresa Cliente Exemplo", cpfCnpj: cnpj });
    const outro = await criarCliente();

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ tipoPessoa: "juridica", cpfCnpj: cnpj });
    expect(outro.entidadeFaturadoraId).toBe(res.body.entidadeFaturadoraId);
    const entidades = await consultar("select id from entidades_faturadoras where empresa_id = $1 and tipo = 'propria'", [empresa]);
    expect(entidades).toHaveLength(1);
  });

  it("documento inválido: 400 documento_invalido; repetido (até com máscara): 409 documento_em_uso, sem criar nada", async () => {
    const cpf = cpfNovo();
    await criarCliente({ cpfCnpj: cpf });
    const [{ n: antes }] = await consultar("select count(*)::int as n from clientes where empresa_id = $1", [empresa]);

    const invalido = await admin().post("/api/clientes").send({ nome: "Cliente Exemplo", cpfCnpj: cpf.slice(0, 10) + String((Number(cpf[10]) + 1) % 10) });
    const curto = await admin().post("/api/clientes").send({ nome: "Cliente Exemplo", cpfCnpj: "123" });
    const repetido = await admin().post("/api/clientes").send({ nome: "Outro Nome", cpfCnpj: comMascara(cpf) });

    expect(invalido.status).toBe(400);
    expect(invalido.body.erro).toBe("documento_invalido");
    expect(curto.status).toBe(400);
    expect(curto.body.erro).toBe("documento_invalido");
    expect(repetido.status).toBe(409);
    expect(repetido.body.erro).toBe("documento_em_uso");
    const [{ n: depois }] = await consultar("select count(*)::int as n from clientes where empresa_id = $1", [empresa]);
    expect(depois).toBe(antes);
  });

  it("o mesmo documento em outra empresa é permitido", async () => {
    const cpf = cpfNovo();
    await criarCliente({ cpfCnpj: cpf });

    const res = await outraAdmin().post("/api/clientes").send({ nome: "Cliente Exemplo", cpfCnpj: cpf });

    expect(res.status).toBe(201);
  });

  it("corpo com chave desconhecida ou sem nome: 400 corpo_invalido", async () => {
    const extra = await admin().post("/api/clientes").send({ nome: "Cliente Exemplo", cpfCnpj: cpfNovo(), situacao: "ativo" });
    const semNome = await admin().post("/api/clientes").send({ cpfCnpj: cpfNovo() });

    expect(extra.status).toBe(400);
    expect(extra.body.erro).toBe("corpo_invalido");
    expect(semNome.status).toBe(400);
  });

  it("responsável precisa ser administrador ou vendedor ativo da empresa: senão 400 responsavel_invalido", async () => {
    const [{ id: membroInativo }] = await consultar(
      "insert into membros (empresa_id, usuario_id, perfil, ativo) select $1, id, 'vendedor', false from usuarios where clerk_user_id = 'admin_outra_cli' returning id",
      [empresa],
    );
    const [alheio] = await consultar("select id from membros where empresa_id = $1 limit 1", [outraEmpresa]);

    for (const responsavelMembroId of [membroGerador, membroInativo, alheio.id, 2_000_000_000]) {
      const res = await admin().post("/api/clientes").send({ nome: "Cliente Exemplo", cpfCnpj: cpfNovo(), responsavelMembroId });
      expect({ responsavelMembroId, status: res.status, erro: res.body.erro }).toEqual({
        responsavelMembroId,
        status: 400,
        erro: "responsavel_invalido",
      });
    }
    const ok = await admin().post("/api/clientes").send({ nome: "Cliente Exemplo", cpfCnpj: cpfNovo(), responsavelMembroId: membroV1 });
    expect(ok.status).toBe(201);
    expect(ok.body.responsavelMembroId).toBe(membroV1);
  });

  it("entidadeFaturadoraId: uma da empresa vale; a de outra empresa ou inexistente: 400 entidade_invalida", async () => {
    const propriaDaOutra = (await outraAdmin().get("/api/entidades-faturadoras")).body[0];
    const cooperativa = (await admin().post("/api/entidades-faturadoras").send({ nome: "Cooperativa Exemplo", tipo: "cooperativa" })).body;

    const doutra = await admin().post("/api/clientes").send({ nome: "Cliente Exemplo", cpfCnpj: cpfNovo(), entidadeFaturadoraId: propriaDaOutra.id });
    const inexistente = await admin().post("/api/clientes").send({ nome: "Cliente Exemplo", cpfCnpj: cpfNovo(), entidadeFaturadoraId: 2_000_000_000 });
    const valida = await admin().post("/api/clientes").send({ nome: "Cliente Exemplo", cpfCnpj: cpfNovo(), entidadeFaturadoraId: cooperativa.id });

    expect(doutra.status).toBe(400);
    expect(doutra.body.erro).toBe("entidade_invalida");
    expect(inexistente.status).toBe(400);
    expect(inexistente.body.erro).toBe("entidade_invalida");
    expect(valida.status).toBe(201);
    expect(valida.body.entidadeFaturadoraId).toBe(cooperativa.id);
  });
});

describe("alterar cliente", () => {
  it("PATCH muda só as chaves enviadas; nome e documento ficam fora da auditoria; situacao fica com valor", async () => {
    const cliente = await criarCliente({ nome: "Nome Antigo Sigiloso", email: "antigo@exemplo.test" });
    const novoCpf = cpfNovo();

    const res = await admin()
      .patch(`/api/clientes/${cliente.id}`)
      .send({ nome: "Nome Novo Sigiloso", cpfCnpj: novoCpf, email: null, situacao: "ativo" });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: cliente.id, nome: "Nome Novo Sigiloso", cpfCnpj: novoCpf, email: null, situacao: "ativo", tipoPessoa: "fisica" });
    const [registro] = await auditoriaDe("cliente.alterar", cliente.id);
    expect(registro.antes).toMatchObject({ situacao: "em_adesao", nome: "alterado" });
    expect(registro.depois).toMatchObject({ situacao: "ativo", nome: "alterado" });
    const texto = JSON.stringify(registro);
    for (const proibido of ["Nome Antigo Sigiloso", "Nome Novo Sigiloso", novoCpf, cliente.cpfCnpj, "antigo@exemplo.test"]) {
      expect(texto).not.toContain(proibido);
    }
  });

  it("trocar para um CNPJ muda o tipoPessoa; documento inválido 400; documento de outro cliente 409; responsável ruim 400; inexistente 404", async () => {
    const cliente = await criarCliente();
    const outro = await criarCliente();
    const cnpj = cnpjNovo();

    const juridica = await admin().patch(`/api/clientes/${cliente.id}`).send({ cpfCnpj: cnpj });
    const invalido = await admin().patch(`/api/clientes/${cliente.id}`).send({ cpfCnpj: "123" });
    const emUso = await admin().patch(`/api/clientes/${cliente.id}`).send({ cpfCnpj: outro.cpfCnpj });
    const responsavel = await admin().patch(`/api/clientes/${cliente.id}`).send({ responsavelMembroId: membroGerador });
    const entidade = await admin().patch(`/api/clientes/${cliente.id}`).send({ entidadeFaturadoraId: 2_000_000_000 });
    const inexistente = await admin().patch("/api/clientes/2000000000").send({ nome: "Qualquer Nome" });

    expect(juridica.status).toBe(200);
    expect(juridica.body).toMatchObject({ tipoPessoa: "juridica", cpfCnpj: cnpj });
    expect([invalido.status, invalido.body.erro]).toEqual([400, "documento_invalido"]);
    expect([emUso.status, emUso.body.erro]).toEqual([409, "documento_em_uso"]);
    expect([responsavel.status, responsavel.body.erro]).toEqual([400, "responsavel_invalido"]);
    expect([entidade.status, entidade.body.erro]).toEqual([400, "entidade_invalida"]);
    expect(inexistente.status).toBe(404);
  });

  it("corpo vazio ou com chave desconhecida: 400; o responsável pode ser trocado e limpo", async () => {
    const cliente = await criarCliente({ responsavelMembroId: membroV1 });

    const vazio = await admin().patch(`/api/clientes/${cliente.id}`).send({});
    const extra = await admin().patch(`/api/clientes/${cliente.id}`).send({ leadId: 1 });
    const trocado = await admin().patch(`/api/clientes/${cliente.id}`).send({ responsavelMembroId: membroV2 });
    const limpo = await admin().patch(`/api/clientes/${cliente.id}`).send({ responsavelMembroId: null });

    expect(vazio.status).toBe(400);
    expect(extra.status).toBe(400);
    expect(trocado.body.responsavelMembroId).toBe(membroV2);
    expect(limpo.body.responsavelMembroId).toBeNull();
  });
});

describe("converter lead em cliente", () => {
  it("lead em novo_lead: 409 conversao_indisponivel, sem criar cliente", async () => {
    const lead = await inserirLead("novo_lead", { cpfCnpj: cpfNovo() });

    const res = await admin().post(`/api/leads/${lead}/converter`).send({});

    expect(res.status).toBe(409);
    expect(res.body).toEqual({ erro: "conversao_indisponivel", error: "O lead só pode virar cliente a partir de Proposta enviada" });
    expect(await consultar("select id from clientes where lead_id = $1", [lead])).toHaveLength(0);
  });

  it("responsável do lead que foi desativado não vai para o cliente: a conversão passa e o cliente nasce sem responsável", async () => {
    const { membroId } = await vincularUsuario(app.banco, "vendedor_cli_saiu", empresa, "vendedor");
    const lead = await inserirLead("proposta_enviada", { cpfCnpj: cpfNovo(), responsavel: membroId });
    await consultar("update membros set ativo = false where id = $1", [membroId]);

    const res = await admin().post(`/api/leads/${lead}/converter`).send({});

    expect(res.status).toBe(201);
    expect(res.body.responsavelMembroId).toBeNull();
    const [{ responsavel_membro_id: gravado }] = await consultar("select responsavel_membro_id from clientes where id = $1", [res.body.id]);
    expect(gravado).toBeNull();
  });

  it("em proposta_enviada, com o CPF no lead: 201, cliente com nome, documento, telefone, responsável e consentimento do lead; o lead não muda de etapa", async () => {
    const cpf = cpfNovo();
    const lead = await inserirLead("proposta_enviada", { nome: "Lead Para Converter", cpfCnpj: comMascara(cpf), responsavel: membroV1, consentimento: true });
    const [{ phone, consent_at: consentAt }] = await consultar("select phone, consent_at from leads where id = $1", [lead]);

    const res = await admin().post(`/api/leads/${lead}/converter`).send({});

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      nome: "Lead Para Converter",
      cpfCnpj: cpf,
      tipoPessoa: "fisica",
      telefone: phone,
      responsavelMembroId: membroV1,
      leadId: lead,
      situacao: "em_adesao",
      consentimentoTexto: "Aceito ser contatado (texto de exemplo)",
    });
    expect(new Date(res.body.consentimentoEm).getTime()).toBe(new Date(consentAt).getTime());
    const [propria] = await consultar("select id from entidades_faturadoras where empresa_id = $1 and tipo = 'propria'", [empresa]);
    expect(res.body.entidadeFaturadoraId).toBe(propria.id);
    const [{ etapa }] = await consultar("select etapa from leads where id = $1", [lead]);
    expect(etapa).toBe("proposta_enviada");
    const [registro] = await auditoriaDe("cliente.criar", res.body.id);
    expect(registro.depois).toMatchObject({ leadId: lead });
    expect(JSON.stringify(registro)).not.toContain(cpf);
  });

  it("GET /leads/{id} passa a trazer clienteId; converter de novo: 409 lead_ja_convertido", async () => {
    const lead = await inserirLead("assinatura", { cpfCnpj: cpfNovo() });
    const antes = await admin().get(`/api/leads/${lead}`);
    const conversao = await admin().post(`/api/leads/${lead}/converter`).send({});
    const depois = await admin().get(`/api/leads/${lead}`);
    const de_novo = await admin().post(`/api/leads/${lead}/converter`).send({});

    expect(antes.body.clienteId).toBeNull();
    expect(conversao.status).toBe(201);
    expect(depois.body.clienteId).toBe(conversao.body.id);
    expect(de_novo.status).toBe(409);
    expect(de_novo.body.erro).toBe("lead_ja_convertido");
    expect(await consultar("select id from clientes where lead_id = $1", [lead])).toHaveLength(1);
  });

  it("o corpo pode trazer nome, documento, e-mail e entidade; sem documento no corpo nem no lead: 400 documento_invalido", async () => {
    const cnpj = cnpjNovo();
    const cooperativa = (await admin().post("/api/entidades-faturadoras").send({ nome: "Cooperativa Conversao", tipo: "cooperativa" })).body;
    const lead = await inserirLead("proposta_enviada", { nome: "Nome Do Lead", cpfCnpj: null });
    const semDocumento = await admin().post(`/api/leads/${lead}/converter`).send({});
    const documentoRuim = await admin().post(`/api/leads/${lead}/converter`).send({ cpfCnpj: "123" });
    const entidadeRuim = await admin().post(`/api/leads/${lead}/converter`).send({ cpfCnpj: cnpj, entidadeFaturadoraId: 2_000_000_000 });

    const res = await admin()
      .post(`/api/leads/${lead}/converter`)
      .send({ nome: "Nome Do Contrato", cpfCnpj: cnpj, email: "contrato@exemplo.test", entidadeFaturadoraId: cooperativa.id });

    expect([semDocumento.status, semDocumento.body.erro]).toEqual([400, "documento_invalido"]);
    expect([documentoRuim.status, documentoRuim.body.erro]).toEqual([400, "documento_invalido"]);
    expect([entidadeRuim.status, entidadeRuim.body.erro]).toEqual([400, "entidade_invalida"]);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      nome: "Nome Do Contrato",
      cpfCnpj: cnpj,
      tipoPessoa: "juridica",
      email: "contrato@exemplo.test",
      entidadeFaturadoraId: cooperativa.id,
      leadId: lead,
    });
  });

  it("documento já usado por outro cliente: 409 documento_em_uso; lead inexistente ou de outra empresa: 404; corpo com chave estranha: 400", async () => {
    const existente = await criarCliente();
    const lead = await inserirLead("proposta_enviada", { cpfCnpj: existente.cpfCnpj });
    const deOutraEmpresa = await inserirLead("proposta_enviada", { empresaId: outraEmpresa, cpfCnpj: cpfNovo() });

    const emUso = await admin().post(`/api/leads/${lead}/converter`).send({});
    const inexistente = await admin().post("/api/leads/2000000000/converter").send({});
    const alheio = await admin().post(`/api/leads/${deOutraEmpresa}/converter`).send({});
    const estranho = await admin().post(`/api/leads/${lead}/converter`).send({ telefone: "5581999990000" });

    expect([emUso.status, emUso.body.erro]).toEqual([409, "documento_em_uso"]);
    expect(inexistente.status).toBe(404);
    expect(alheio.status).toBe(404);
    expect(estranho.status).toBe(400);
    expect(await consultar("select id from clientes where lead_id = $1", [lead])).toHaveLength(0);
  });

  it("depois da conversão, mover o lead para cliente_ativo: 200 e o cliente fica ativo", async () => {
    const lead = await inserirLead("assinatura", { cpfCnpj: cpfNovo() });
    const conversao = await admin().post(`/api/leads/${lead}/converter`).send({});

    const etapa = await admin().post(`/api/leads/${lead}/etapa`).send({ etapa: "cliente_ativo" });
    const cliente = await admin().get(`/api/clientes/${conversao.body.id}`);

    expect(etapa.status).toBe(200);
    expect(etapa.body.etapa).toBe("cliente_ativo");
    expect(cliente.body.situacao).toBe("ativo");
  });

  it("mover o lead entre etapas abertas depois da conversão não mexe na situação do cliente", async () => {
    const lead = await inserirLead("assinatura", { cpfCnpj: cpfNovo() });
    const conversao = await admin().post(`/api/leads/${lead}/converter`).send({});

    await admin().post(`/api/leads/${lead}/etapa`).send({ etapa: "proposta_enviada" });
    const cliente = await admin().get(`/api/clientes/${conversao.body.id}`);

    expect(cliente.body.situacao).toBe("em_adesao");
  });
});

describe("excluir cliente", () => {
  it("com o lead em cliente_ativo: 204, o lead volta para assinatura (com atividade) e a auditoria cliente.excluir não traz nome nem documento", async () => {
    const cpf = cpfNovo();
    const lead = await inserirLead("assinatura", { nome: "Lead Do Cliente Excluido", cpfCnpj: cpf });
    const conversao = await admin().post(`/api/leads/${lead}/converter`).send({});
    await admin().post(`/api/leads/${lead}/etapa`).send({ etapa: "cliente_ativo" });
    const unidade = await criarUnidade(conversao.body.id);

    const res = await admin().delete(`/api/clientes/${conversao.body.id}`);

    expect(res.status).toBe(204);
    const [{ etapa }] = await consultar("select etapa from leads where id = $1", [lead]);
    expect(etapa).toBe("assinatura");
    expect(await consultar("select id from clientes where id = $1", [conversao.body.id])).toHaveLength(0);
    expect(await consultar("select id from unidades_consumidoras where id = $1", [unidade.id])).toHaveLength(0);
    const atividades = await consultar("select content from activities where lead_id = $1 and type = 'mudanca_etapa' order by id", [lead]);
    expect(atividades.map((a) => a.content)).toContain("Etapa alterada de Cliente ativo para Assinatura.");
    const [registro, ...resto] = await auditoriaDe("cliente.excluir", conversao.body.id);
    expect(resto).toHaveLength(0);
    expect(registro).toMatchObject({ perfil: "administrador", empresa_id: empresa, depois: null });
    expect(JSON.stringify(registro)).not.toContain(cpf);
    expect(JSON.stringify(registro)).not.toContain("Lead Do Cliente Excluido");
    expect(JSON.stringify(registro)).not.toContain("Cliente Exemplo");
    const [etapaAudit] = await auditoriaDe("lead.etapa", lead);
    expect(etapaAudit).toBeTruthy();
  });

  it("com o lead em outra etapa, a etapa não muda; cliente sem lead também se exclui; inexistente: 404", async () => {
    const lead = await inserirLead("proposta_enviada", { cpfCnpj: cpfNovo() });
    const conversao = await admin().post(`/api/leads/${lead}/converter`).send({});
    const avulso = await criarCliente();

    const res = await admin().delete(`/api/clientes/${conversao.body.id}`);
    const resAvulso = await admin().delete(`/api/clientes/${avulso.id}`);
    const inexistente = await admin().delete("/api/clientes/2000000000");

    expect(res.status).toBe(204);
    expect(resAvulso.status).toBe(204);
    expect(inexistente.status).toBe(404);
    const [{ etapa }] = await consultar("select etapa from leads where id = $1", [lead]);
    expect(etapa).toBe("proposta_enviada");
    expect(await auditoriaDe("lead.etapa", lead)).toHaveLength(0);
  });

  it("excluir o lead de um cliente: o cliente continua, com leadId null", async () => {
    const lead = await inserirLead("assinatura", { cpfCnpj: cpfNovo() });
    const conversao = await admin().post(`/api/leads/${lead}/converter`).send({});

    const exclusao = await admin().delete(`/api/leads/${lead}`);
    const cliente = await admin().get(`/api/clientes/${conversao.body.id}`);

    expect(exclusao.status).toBe(204);
    expect(cliente.status).toBe(200);
    expect(cliente.body.leadId).toBeNull();
  });
});

describe("limite de clientes do plano", () => {
  it("limite 2: o terceiro é 409 limite_de_clientes; inativar um e criar outro: 201; reativar o inativo com o limite cheio: 409", async () => {
    const { quem } = await empresaComLimite("limite-dois", 2);
    const novo = (extra: Record<string, unknown> = {}) => quem().post("/api/clientes").send({ nome: "Cliente Exemplo", cpfCnpj: cpfNovo(), ...extra });
    const a = await novo();
    const b = await novo();
    expect([a.status, b.status]).toEqual([201, 201]);

    const terceiro = await novo();
    expect(terceiro.status).toBe(409);
    expect(terceiro.body).toEqual({ erro: "limite_de_clientes", error: TEXTO_LIMITE });

    const inativar = await quem().patch(`/api/clientes/${a.body.id}`).send({ situacao: "inativo" });
    expect(inativar.status).toBe(200);
    const c = await novo();
    expect(c.status).toBe(201);

    const reativar = await quem().patch(`/api/clientes/${a.body.id}`).send({ situacao: "ativo" });
    expect(reativar.status).toBe(409);
    expect(reativar.body.erro).toBe("limite_de_clientes");
    const [{ situacao }] = await consultar("select situacao from clientes where id = $1", [a.body.id]);
    expect(situacao).toBe("inativo");

    // Mudar entre duas situações que contam não é reativar: passa mesmo com o limite cheio.
    const adesaoParaAtivo = await quem().patch(`/api/clientes/${b.body.id}`).send({ situacao: "ativo" });
    expect(adesaoParaAtivo.status).toBe(200);
    // Alterar um inativo sem reativá-lo também passa.
    const renomear = await quem().patch(`/api/clientes/${a.body.id}`).send({ nome: "Outro Nome" });
    expect(renomear.status).toBe(200);
  });

  it("o limite vale para a conversão de lead; sem limite (null) não há teto", async () => {
    const { id, quem } = await empresaComLimite("limite-um", 1);
    await quem().post("/api/clientes").send({ nome: "Cliente Exemplo", cpfCnpj: cpfNovo() });
    const lead = await inserirLead("proposta_enviada", { empresaId: id, cpfCnpj: cpfNovo() });

    const conversao = await quem().post(`/api/leads/${lead}/converter`).send({});

    expect(conversao.status).toBe(409);
    expect(conversao.body.erro).toBe("limite_de_clientes");
    expect(await consultar("select id from clientes where lead_id = $1", [lead])).toHaveLength(0);

    const livre = await empresaComLimite("sem-limite", null);
    for (let i = 0; i < 3; i += 1) {
      const res = await livre.quem().post("/api/clientes").send({ nome: "Cliente Exemplo", cpfCnpj: cpfNovo() });
      expect(res.status).toBe(201);
    }
  });

  it("Review Focus 5: com 1 cliente e limite 2, duas criações simultâneas dão exatamente um 201 e um 409; total 2", async () => {
    const { id, quem } = await empresaComLimite("limite-corrida", 2);
    await quem().post("/api/clientes").send({ nome: "Cliente Exemplo", cpfCnpj: cpfNovo() });

    const respostas = await Promise.all([
      quem().post("/api/clientes").send({ nome: "Corrida Um", cpfCnpj: cpfNovo() }),
      quem().post("/api/clientes").send({ nome: "Corrida Dois", cpfCnpj: cpfNovo() }),
    ]);

    expect(respostas.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(respostas.find((r) => r.status === 409)!.body.erro).toBe("limite_de_clientes");
    const [{ n }] = await consultar("select count(*)::int as n from clientes where empresa_id = $1", [id]);
    expect(n).toBe(2);
  });

  it("uma rajada de criações simultâneas também respeita o limite: com 1 cliente e limite 2, só uma passa", async () => {
    const { id, quem } = await empresaComLimite("limite-rajada", 2);
    await quem().post("/api/clientes").send({ nome: "Cliente Exemplo", cpfCnpj: cpfNovo() });

    const respostas = await Promise.all(
      Array.from({ length: 8 }, (_, i) => quem().post("/api/clientes").send({ nome: `Rajada ${i}`, cpfCnpj: cpfNovo() })),
    );

    expect(respostas.filter((r) => r.status === 201)).toHaveLength(1);
    expect(respostas.filter((r) => r.status === 409)).toHaveLength(7);
    const [{ n }] = await consultar("select count(*)::int as n from clientes where empresa_id = $1", [id]);
    expect(n).toBe(2);
  });

  it("o funil respeita o limite: o lead inativo voltando a cliente_ativo com o plano cheio é 409 e não grava nada; liberando, passa", async () => {
    const { id, quem } = await empresaComLimite("limite-funil", 1);
    const lead = await inserirLead("assinatura", { empresaId: id, cpfCnpj: cpfNovo() });
    const a = (await quem().post(`/api/leads/${lead}/converter`).send({})).body;
    // em_adesao -> ativo não aumenta a contagem: passa mesmo com o plano cheio.
    const ativar = await quem().post(`/api/leads/${lead}/etapa`).send({ etapa: "cliente_ativo" });
    const perder = await quem().post(`/api/leads/${lead}/etapa`).send({ etapa: "perdido", motivoPerda: "Outro" });
    expect([ativar.status, perder.status]).toEqual([200, 200]);
    const situacaoDeA = async () => (await consultar("select situacao from clientes where id = $1", [a.id]))[0]!.situacao;
    expect(await situacaoDeA()).toBe("inativo");
    const b = (await quem().post("/api/clientes").send({ nome: "Cliente B", cpfCnpj: cpfNovo() })).body;
    expect(b.situacao).toBe("em_adesao");

    const registros = async () => ({
      atividades: (await consultar("select count(*)::int as n from activities where lead_id = $1", [lead]))[0]!.n,
      auditorias: (await consultar("select count(*)::int as n from auditoria where entidade = 'lead' and entidade_id = $1", [String(lead)]))[0]!.n,
    });
    const antes = await registros();
    const recusado = await quem().post(`/api/leads/${lead}/etapa`).send({ etapa: "cliente_ativo" });
    const recusadoLegado = await quem().patch(`/api/leads/${lead}`).send({ stage: "ganho" });

    for (const res of [recusado, recusadoLegado]) {
      expect(res.status).toBe(409);
      expect(res.body).toEqual({ erro: "limite_de_clientes", error: TEXTO_LIMITE });
    }
    expect((await consultar("select etapa from leads where id = $1", [lead]))[0]!.etapa).toBe("perdido");
    expect(await situacaoDeA()).toBe("inativo");
    expect(await registros()).toEqual(antes);

    const inativarB = await quem().patch(`/api/clientes/${b.id}`).send({ situacao: "inativo" });
    expect(inativarB.status).toBe(200);
    const liberado = await quem().post(`/api/leads/${lead}/etapa`).send({ etapa: "cliente_ativo" });
    expect(liberado.status).toBe(200);
    expect(await situacaoDeA()).toBe("ativo");
  });

  it("sair de cliente_ativo não reativa na contagem um cliente que o administrador inativou: o limite não é contornado", async () => {
    const { id, quem } = await empresaComLimite("limite-saida-funil", 1);
    const leadA = await inserirLead("assinatura", { empresaId: id, cpfCnpj: cpfNovo() });
    const a = (await quem().post(`/api/leads/${leadA}/converter`).send({})).body;
    const ativar = await quem().post(`/api/leads/${leadA}/etapa`).send({ etapa: "cliente_ativo" });
    expect(ativar.status).toBe(200);
    const inativarA = await quem().patch(`/api/clientes/${a.id}`).send({ situacao: "inativo" });
    expect(inativarA.status).toBe(200);
    const b = await quem().post("/api/clientes").send({ nome: "Cliente B", cpfCnpj: cpfNovo() });
    expect(b.status).toBe(201);

    const sair = await quem().post(`/api/leads/${leadA}/etapa`).send({ etapa: "assinatura" });

    expect(sair.status).toBe(200);
    expect((await consultar("select situacao from clientes where id = $1", [a.id]))[0]!.situacao).toBe("inativo");
    const [{ n }] = await consultar("select count(*)::int as n from clientes where empresa_id = $1 and situacao <> 'inativo'", [id]);
    expect(n).toBe(1);
  });

  it("rajada de conversões simultâneas de leads diferentes: com o plano uma abaixo do limite, só uma passa", async () => {
    const { id, quem } = await empresaComLimite("limite-rajada-conversao", 2);
    await quem().post("/api/clientes").send({ nome: "Cliente Exemplo", cpfCnpj: cpfNovo() });
    const leads = await Promise.all(Array.from({ length: 6 }, () => inserirLead("proposta_enviada", { empresaId: id, cpfCnpj: cpfNovo() })));

    const respostas = await Promise.all(leads.map((lead) => quem().post(`/api/leads/${lead}/converter`).send({})));

    expect(respostas.filter((r) => r.status === 201)).toHaveLength(1);
    const recusadas = respostas.filter((r) => r.status === 409);
    expect(recusadas).toHaveLength(5);
    expect(recusadas.every((r) => r.body.erro === "limite_de_clientes")).toBe(true);
    const [{ n }] = await consultar("select count(*)::int as n from clientes where empresa_id = $1", [id]);
    expect(n).toBe(2);
  });

  it("rajada de reativações simultâneas: com o plano uma abaixo do limite e vários inativos, só um volta", async () => {
    const { id, quem } = await empresaComLimite("limite-rajada-reativar", 2);
    await quem().post("/api/clientes").send({ nome: "Cliente Exemplo", cpfCnpj: cpfNovo() });
    const [propria] = await consultar("select id from entidades_faturadoras where empresa_id = $1 and tipo = 'propria'", [id]);
    const inativos: number[] = [];
    for (let i = 0; i < 6; i += 1) {
      const [{ id: clienteId }] = await consultar(
        `insert into clientes (empresa_id, tipo_pessoa, nome, cpf_cnpj, entidade_faturadora_id, situacao)
         values ($1, 'fisica', $2, $3, $4, 'inativo') returning id`,
        [id, `Inativo ${i}`, cpfNovo(), propria.id],
      );
      inativos.push(clienteId);
    }

    const respostas = await Promise.all(inativos.map((clienteId) => quem().patch(`/api/clientes/${clienteId}`).send({ situacao: "ativo" })));

    expect(respostas.filter((r) => r.status === 200)).toHaveLength(1);
    const recusadas = respostas.filter((r) => r.status === 409);
    expect(recusadas).toHaveLength(5);
    expect(recusadas.every((r) => r.body.erro === "limite_de_clientes")).toBe(true);
    const [{ n }] = await consultar("select count(*)::int as n from clientes where empresa_id = $1 and situacao <> 'inativo'", [id]);
    expect(n).toBe(2);
  });

  it("rajada de leads simultâneos voltando a cliente_ativo: com o plano uma abaixo do limite, só um passa", async () => {
    const { id, quem } = await empresaComLimite("limite-rajada-funil", 2);
    await quem().post("/api/clientes").send({ nome: "Cliente Exemplo", cpfCnpj: cpfNovo() });
    const [propria] = await consultar("select id from entidades_faturadoras where empresa_id = $1 and tipo = 'propria'", [id]);
    const leads: number[] = [];
    for (let i = 0; i < 6; i += 1) {
      const lead = await inserirLead("perdido", { empresaId: id });
      await consultar(
        `insert into clientes (empresa_id, tipo_pessoa, nome, cpf_cnpj, entidade_faturadora_id, lead_id, situacao)
         values ($1, 'fisica', $2, $3, $4, $5, 'inativo')`,
        [id, `Inativo ${i}`, cpfNovo(), propria.id, lead],
      );
      leads.push(lead);
    }

    const respostas = await Promise.all(leads.map((lead) => quem().post(`/api/leads/${lead}/etapa`).send({ etapa: "cliente_ativo" })));

    expect(respostas.filter((r) => r.status === 200)).toHaveLength(1);
    const recusadas = respostas.filter((r) => r.status === 409);
    expect(recusadas).toHaveLength(5);
    expect(recusadas.every((r) => r.body.erro === "limite_de_clientes")).toBe(true);
    const [{ n }] = await consultar("select count(*)::int as n from clientes where empresa_id = $1 and situacao <> 'inativo'", [id]);
    expect(n).toBe(2);
  });
});

describe("unidades consumidoras", () => {
  it("criar: 201 com os campos; titularDocumento fica só com dígitos; auditoria unidade.criar sem número, endereço nem titular", async () => {
    const cliente = await criarCliente();
    const cpfTitular = cpfNovo();

    const res = await admin()
      .post(`/api/clientes/${cliente.id}/unidades`)
      .send({
        numero: "0012345678",
        distribuidoraId: distribuidoraPe,
        uf: "PE",
        cidade: "Recife",
        endereco: "Rua Exemplo, 100",
        classe: "comercial",
        subgrupo: "B3",
        titularNome: "Titular Sigiloso",
        titularDocumento: comMascara(cpfTitular),
      });

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      clienteId: cliente.id,
      numero: "0012345678",
      distribuidoraId: distribuidoraPe,
      uf: "PE",
      cidade: "Recife",
      endereco: "Rua Exemplo, 100",
      classe: "comercial",
      subgrupo: "B3",
      titularNome: "Titular Sigiloso",
      titularDocumento: cpfTitular,
      situacao: "ativo",
    });
    const [registro, ...resto] = await auditoriaDe("unidade.criar", res.body.id);
    expect(resto).toHaveLength(0);
    expect(registro).toMatchObject({ perfil: "administrador", empresa_id: empresa, antes: null });
    expect(registro.depois).toMatchObject({ clienteId: cliente.id, distribuidoraId: distribuidoraPe, uf: "PE" });
    const texto = JSON.stringify(registro);
    for (const proibido of ["0012345678", "Rua Exemplo", "Recife", "Titular Sigiloso", cpfTitular]) expect(texto).not.toContain(proibido);
  });

  it("mesmo número na mesma distribuidora: 409 unidade_em_uso (até em outro cliente); em outra distribuidora vale", async () => {
    const cliente = await criarCliente();
    const outro = await criarCliente();
    const unidade = await criarUnidade(cliente.id, { numero: "REPETIDA-1" });

    const repetida = await admin().post(`/api/clientes/${cliente.id}/unidades`).send(novaUnidade({ numero: "REPETIDA-1" }));
    const noutroCliente = await admin().post(`/api/clientes/${outro.id}/unidades`).send(novaUnidade({ numero: "REPETIDA-1" }));
    const outraDistribuidora = await admin()
      .post(`/api/clientes/${cliente.id}/unidades`)
      .send(novaUnidade({ numero: "REPETIDA-1", distribuidoraId: distribuidoraSp, uf: "SP", cidade: "Campinas" }));

    expect(repetida.status).toBe(409);
    expect(repetida.body.erro).toBe("unidade_em_uso");
    expect(noutroCliente.status).toBe(409);
    expect(noutroCliente.body.erro).toBe("unidade_em_uso");
    expect(outraDistribuidora.status).toBe(201);
    expect(unidade.numero).toBe("REPETIDA-1");
  });

  it("titularDocumento inválido: 400 documento_invalido; distribuidora inexistente: 400; cliente inexistente ou de outra empresa: 404", async () => {
    const cliente = await criarCliente();
    const [{ n: antes }] = await consultar("select count(*)::int as n from unidades_consumidoras where cliente_id = $1", [cliente.id]);

    const invalido = await admin().post(`/api/clientes/${cliente.id}/unidades`).send(novaUnidade({ titularDocumento: "123" }));
    const semDistribuidora = await admin().post(`/api/clientes/${cliente.id}/unidades`).send(novaUnidade({ distribuidoraId: 2_000_000_000 }));
    const inexistente = await admin().post("/api/clientes/2000000000/unidades").send(novaUnidade());
    const deOutraEmpresa = await outraAdmin().post(`/api/clientes/${cliente.id}/unidades`).send(novaUnidade());

    expect([invalido.status, invalido.body.erro]).toEqual([400, "documento_invalido"]);
    expect(semDistribuidora.status).toBe(400);
    expect(inexistente.status).toBe(404);
    expect(deOutraEmpresa.status).toBe(404);
    const [{ n: depois }] = await consultar("select count(*)::int as n from unidades_consumidoras where cliente_id = $1", [cliente.id]);
    expect(depois).toBe(antes);
  });

  it("PATCH muda só as chaves enviadas, com auditoria sem dados pessoais; número repetido: 409; inexistente: 404; documento inválido: 400", async () => {
    const cliente = await criarCliente();
    const unidade = await criarUnidade(cliente.id, { numero: "ALTERAR-1", cidade: "Recife", titularNome: "Titular Antigo" });
    const outra = await criarUnidade(cliente.id, { numero: "ALTERAR-2" });

    const res = await admin().patch(`/api/unidades/${unidade.id}`).send({ cidade: "Olinda", titularNome: null, situacao: "inativo" });
    const repetida = await admin().patch(`/api/unidades/${unidade.id}`).send({ numero: outra.numero });
    const inexistente = await admin().patch("/api/unidades/2000000000").send({ cidade: "Olinda" });
    const invalido = await admin().patch(`/api/unidades/${unidade.id}`).send({ titularDocumento: "123" });
    const vazio = await admin().patch(`/api/unidades/${unidade.id}`).send({});

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: unidade.id, numero: "ALTERAR-1", cidade: "Olinda", titularNome: null, situacao: "inativo" });
    const [registro] = await auditoriaDe("unidade.alterar", unidade.id);
    expect(registro.antes).toMatchObject({ situacao: "ativo", cidade: "alterado" });
    expect(registro.depois).toMatchObject({ situacao: "inativo", cidade: "alterado" });
    const texto = JSON.stringify(registro);
    for (const proibido of ["Recife", "Olinda", "Titular Antigo", "ALTERAR-1"]) expect(texto).not.toContain(proibido);
    expect([repetida.status, repetida.body.erro]).toEqual([409, "unidade_em_uso"]);
    expect(inexistente.status).toBe(404);
    expect([invalido.status, invalido.body.erro]).toEqual([400, "documento_invalido"]);
    expect(vazio.status).toBe(400);
  });

  it("DELETE: 204 com auditoria só do id; inexistente: 404; excluir o cliente apaga as unidades", async () => {
    const cliente = await criarCliente();
    const unidade = await criarUnidade(cliente.id);
    const restante = await criarUnidade(cliente.id);

    const res = await admin().delete(`/api/unidades/${unidade.id}`);
    const inexistente = await admin().delete(`/api/unidades/${unidade.id}`);

    expect(res.status).toBe(204);
    expect(inexistente.status).toBe(404);
    const [registro] = await auditoriaDe("unidade.excluir", unidade.id);
    expect(registro).toMatchObject({ perfil: "administrador", empresa_id: empresa, depois: null });
    expect(JSON.stringify(registro)).not.toContain(unidade.numero);
    const detalhe = await admin().get(`/api/clientes/${cliente.id}`);
    expect(detalhe.body.unidades.map((u: Linha) => u.id)).toEqual([restante.id]);

    await admin().delete(`/api/clientes/${cliente.id}`);
    expect(await consultar("select id from unidades_consumidoras where cliente_id = $1", [cliente.id])).toHaveLength(0);
  });
});

describe("leitura: administrador", () => {
  it("GET /clientes lista os da empresa (nunca os de outra), filtra por situacao e busca por nome ou documento", async () => {
    const { quem } = await empresaComLimite("leitura-admin", null);
    const cpf = cpfNovo();
    const a = (await quem().post("/api/clientes").send({ nome: "Maria Busca Exemplo", cpfCnpj: cpf })).body;
    const b = (await quem().post("/api/clientes").send({ nome: "Joao Outro Exemplo", cpfCnpj: cnpjNovo() })).body;
    await quem().patch(`/api/clientes/${b.id}`).send({ situacao: "inativo" });
    await criarCliente({ nome: "Cliente De Outra Empresa" });

    const todos = await quem().get("/api/clientes");
    const inativos = await quem().get("/api/clientes").query({ situacao: "inativo" });
    const porNome = await quem().get("/api/clientes").query({ search: "maria" });
    const porDocumento = await quem().get("/api/clientes").query({ search: comMascara(cpf) });
    const invalido = await quem().get("/api/clientes").query({ situacao: "qualquer" });

    expect(todos.status).toBe(200);
    expect((todos.body as Linha[]).map((c) => c.id).sort()).toEqual([a.id, b.id].sort());
    expect((inativos.body as Linha[]).map((c) => c.id)).toEqual([b.id]);
    expect((porNome.body as Linha[]).map((c) => c.id)).toEqual([a.id]);
    expect((porDocumento.body as Linha[]).map((c) => c.id)).toEqual([a.id]);
    expect(invalido.status).toBe(400);
  });

  it("GET /clientes/{id} traz as unidades; de outra empresa: 404", async () => {
    const cliente = await criarCliente();
    const unidade = await criarUnidade(cliente.id);

    const res = await admin().get(`/api/clientes/${cliente.id}`);
    const deOutra = await outraAdmin().get(`/api/clientes/${cliente.id}`);
    const inexistente = await admin().get("/api/clientes/2000000000");

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: cliente.id, cpfCnpj: cliente.cpfCnpj });
    expect(res.body.unidades).toHaveLength(1);
    expect(res.body.unidades[0]).toMatchObject({ id: unidade.id, clienteId: cliente.id });
    expect(deOutra.status).toBe(404);
    expect(deOutra.body).toEqual({ erro: "nao_encontrado", error: "Não encontrado" });
    expect(inexistente.status).toBe(404);
  });
});

describe("outra empresa não altera nada", () => {
  it("administrador de outra empresa: PATCH, DELETE de cliente e POST, PATCH, DELETE de unidade respondem 404 e nada muda", async () => {
    const cliente = await criarCliente({ nome: "Cliente Protegido" });
    const unidade = await criarUnidade(cliente.id, { cidade: "Recife" });

    const respostas = await Promise.all([
      outraAdmin().patch(`/api/clientes/${cliente.id}`).send({ nome: "Invadido" }),
      outraAdmin().delete(`/api/clientes/${cliente.id}`),
      outraAdmin().post(`/api/clientes/${cliente.id}/unidades`).send(novaUnidade()),
      outraAdmin().patch(`/api/unidades/${unidade.id}`).send({ cidade: "Invadida" }),
      outraAdmin().delete(`/api/unidades/${unidade.id}`),
    ]);

    for (const res of respostas) {
      expect(res.status).toBe(404);
      expect(res.body).toEqual({ erro: "nao_encontrado", error: "Não encontrado" });
    }
    const [linha] = await consultar("select nome, situacao from clientes where id = $1", [cliente.id]);
    expect(linha).toEqual({ nome: "Cliente Protegido", situacao: "em_adesao" });
    const unidades = await consultar("select id, cidade from unidades_consumidoras where cliente_id = $1", [cliente.id]);
    expect(unidades).toEqual([{ id: unidade.id, cidade: "Recife" }]);
    expect(await auditoriaDe("cliente.excluir", cliente.id)).toHaveLength(0);
    expect(await auditoriaDe("unidade.excluir", unidade.id)).toHaveLength(0);
  });
});

describe("lista: quantidadeDeUnidades", () => {
  it("0 para cliente sem unidades, 2 para cliente com duas; a ordem (mais novo primeiro) e os filtros continuam", async () => {
    const { quem } = await empresaComLimite("lista-unidades", null);
    const sem = (await quem().post("/api/clientes").send({ nome: "Sem Unidades Exemplo", cpfCnpj: cpfNovo() })).body;
    const com = (await quem().post("/api/clientes").send({ nome: "Com Duas Exemplo", cpfCnpj: cpfNovo() })).body;
    for (const numero of ["LU1", "LU2"]) {
      const r = await quem().post(`/api/clientes/${com.id}/unidades`).send(novaUnidade({ numero: `${numero}-${com.id}` }));
      expect(r.status).toBe(201);
    }
    // cliente de outra empresa com unidade: não entra na contagem de ninguém daqui
    const alheio = await criarCliente({ nome: "Alheio Com Unidade" });
    await criarUnidade(alheio.id);

    const lista = await quem().get("/api/clientes");
    expect(lista.status).toBe(200);
    expect((lista.body as Linha[]).map((c) => [c.id, c.quantidadeDeUnidades])).toEqual([
      [com.id, 2],
      [sem.id, 0],
    ]);
    const filtrada = await quem().get("/api/clientes").query({ search: "duas" });
    expect((filtrada.body as Linha[]).map((c) => [c.id, c.quantidadeDeUnidades])).toEqual([[com.id, 2]]);
    // detalhe e criação continuam sem o campo da lista
    expect((await quem().get(`/api/clientes/${com.id}`)).body.quantidadeDeUnidades).toBeUndefined();
  });

  it("vendedor: só os clientes dele, cada um com a sua contagem; excluir uma unidade baixa a contagem", async () => {
    const a = await criarCliente({ nome: "Contagem V1 A", responsavelMembroId: membroV1 });
    const b = await criarCliente({ nome: "Contagem V1 B", responsavelMembroId: membroV1 });
    const doOutro = await criarCliente({ nome: "Contagem V2", responsavelMembroId: membroV2 });
    const u1 = await criarUnidade(a.id);
    await criarUnidade(a.id);
    await criarUnidade(a.id);
    await criarUnidade(doOutro.id);

    const lista = (await vendedor1().get("/api/clientes")).body as Linha[];
    const contagens = Object.fromEntries(lista.map((c) => [c.id, c.quantidadeDeUnidades]));
    expect(contagens[a.id]).toBe(3);
    expect(contagens[b.id]).toBe(0);
    expect(contagens[doOutro.id]).toBeUndefined();

    expect((await admin().delete(`/api/unidades/${u1.id}`)).status).toBe(204);
    const depois = (await vendedor1().get("/api/clientes")).body as Linha[];
    expect(depois.find((c) => c.id === a.id)?.quantidadeDeUnidades).toBe(2);
  });
});

describe("vendedor responsável", () => {
  it("GET /clientes traz só os dele; GET /clientes/{id} traz as unidades; cliente de outro vendedor ou sem responsável: 404", async () => {
    const dele = await criarCliente({ nome: "Cliente Do Vendedor Um", responsavelMembroId: membroV1 });
    const doOutro = await criarCliente({ nome: "Cliente Do Vendedor Dois", responsavelMembroId: membroV2 });
    const semDono = await criarCliente({ nome: "Cliente Sem Dono" });
    const unidadeDele = await criarUnidade(dele.id);
    const unidadeDoOutro = await criarUnidade(doOutro.id);

    const lista = await vendedor1().get("/api/clientes");
    const proprio = await vendedor1().get(`/api/clientes/${dele.id}`);
    const alheio = await vendedor1().get(`/api/clientes/${doOutro.id}`);
    const sem = await vendedor1().get(`/api/clientes/${semDono.id}`);

    expect(lista.status).toBe(200);
    const ids = (lista.body as Linha[]).map((c) => c.id);
    expect(ids).toContain(dele.id);
    expect(ids).not.toContain(doOutro.id);
    expect(ids).not.toContain(semDono.id);
    expect((lista.body as Linha[]).every((c) => c.responsavelMembroId === membroV1)).toBe(true);
    const texto = JSON.stringify(lista.body);
    for (const proibido of ["Cliente Do Vendedor Dois", "Cliente Sem Dono"]) expect(texto).not.toContain(proibido);
    expect(proprio.status).toBe(200);
    expect(proprio.body.unidades.map((u: Linha) => u.id)).toEqual([unidadeDele.id]);
    expect(alheio.status).toBe(404);
    expect(sem.status).toBe(404);
    expect(JSON.stringify(alheio.body)).not.toContain(String(unidadeDoOutro.id));
    const doOutroVendedor = await vendedor2().get(`/api/clientes/${doOutro.id}`);
    expect(doOutroVendedor.status).toBe(200);
  });

  it("o documento do cliente e o do titular da unidade chegam mascarados ao vendedor, inteiros ao administrador", async () => {
    const cpf = cpfNovo();
    const cnpj = cnpjNovo();
    const cliente = await criarCliente({ nome: "Cliente Mascarado", cpfCnpj: cpf, responsavelMembroId: membroV1 });
    await criarUnidade(cliente.id, { titularNome: "Titular Mascarado", titularDocumento: cnpj });
    await criarUnidade(cliente.id);

    const lista = await vendedor1().get("/api/clientes");
    const detalhe = await vendedor1().get(`/api/clientes/${cliente.id}`);
    const naLista = (lista.body as Linha[]).find((c) => c.id === cliente.id)!;
    expect(naLista.cpfCnpj).toBe(`***.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-**`);
    expect(detalhe.body.cpfCnpj).toBe(`***.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-**`);
    expect(detalhe.body.unidades.map((u: Linha) => u.titularDocumento)).toEqual([
      `**.${cnpj.slice(2, 5)}.${cnpj.slice(5, 8)}/${cnpj.slice(8, 12)}-**`,
      null,
    ]);
    // Os dígitos escondidos (início e verificadores) não aparecem em campo nenhum.
    for (const corpo of [JSON.stringify(naLista), JSON.stringify(detalhe.body)]) {
      expect(corpo).not.toContain(cpf);
      expect(corpo).not.toContain(cnpj);
      expect(corpo).not.toContain(`${cpf.slice(0, 3)}.`);
      expect(corpo).not.toContain(`-${cpf.slice(9)}`);
      expect(corpo).not.toContain(`-${cnpj.slice(12)}`);
    }

    const doAdmin = await admin().get(`/api/clientes/${cliente.id}`);
    expect(doAdmin.body.cpfCnpj).toBe(cpf);
    expect(doAdmin.body.unidades[0].titularDocumento).toBe(cnpj);
    const listaDoAdmin = (await admin().get("/api/clientes")).body as Linha[];
    expect(listaDoAdmin.find((c) => c.id === cliente.id)!.cpfCnpj).toBe(cpf);
  });

  it("a busca do vendedor pelo documento inteiro continua achando o cliente, e devolve mascarado", async () => {
    const cpf = cpfNovo();
    const cliente = await criarCliente({ nome: "Cliente Achado Pelo Documento", cpfCnpj: cpf, responsavelMembroId: membroV1 });

    const busca = await vendedor1().get("/api/clientes").query({ search: comMascara(cpf) });

    expect((busca.body as Linha[]).map((c) => c.id)).toEqual([cliente.id]);
    expect(busca.body[0].cpfCnpj).toBe(`***.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-**`);
  });

  it("os filtros do vendedor não alcançam além da carteira dele", async () => {
    await criarCliente({ nome: "Zelia Alheia Exemplo", responsavelMembroId: membroV2 });

    const busca = await vendedor1().get("/api/clientes").query({ search: "Zelia" });
    const porSituacao = await vendedor1().get("/api/clientes").query({ situacao: "em_adesao" });

    expect(busca.status).toBe(200);
    expect(busca.body).toEqual([]);
    expect((porSituacao.body as Linha[]).every((c) => c.responsavelMembroId === membroV1)).toBe(true);
  });

  it("POST, PATCH e DELETE de clientes e unidades, converter e criar unidade: 403 perfil_sem_permissao", async () => {
    const dele = await criarCliente({ responsavelMembroId: membroV1 });
    const unidade = await criarUnidade(dele.id);
    const lead = await inserirLead("proposta_enviada", { cpfCnpj: cpfNovo(), responsavel: membroV1 });

    const respostas = await Promise.all([
      vendedor1().post("/api/clientes").send({ nome: "Cliente Exemplo", cpfCnpj: cpfNovo() }),
      vendedor1().patch(`/api/clientes/${dele.id}`).send({ nome: "Nome Novo" }),
      vendedor1().delete(`/api/clientes/${dele.id}`),
      vendedor1().post(`/api/leads/${lead}/converter`).send({}),
      vendedor1().post(`/api/clientes/${dele.id}/unidades`).send(novaUnidade()),
      vendedor1().patch(`/api/unidades/${unidade.id}`).send({ cidade: "Olinda" }),
      vendedor1().delete(`/api/unidades/${unidade.id}`),
    ]);

    for (const res of respostas) {
      expect(res.status).toBe(403);
      expect(res.body.erro).toBe("perfil_sem_permissao");
    }
    expect(await consultar("select id from clientes where id = $1", [dele.id])).toHaveLength(1);
    expect(await consultar("select id from unidades_consumidoras where id = $1", [unidade.id])).toHaveLength(1);
    expect(await consultar("select id from clientes where lead_id = $1", [lead])).toHaveLength(0);
  });

  it("perfis fora da carteira (gerador, cliente) não leem clientes: 403", async () => {
    const gerador = await app.comoUsuario("gerador_cli").get("/api/clientes");
    const cliente = await app.comoUsuario("cliente_inexistente").get("/api/clientes");

    expect(gerador.status).toBe(403);
    expect(cliente.status).toBe(403);
  });
});

describe("assinatura vencida", () => {
  it("GET /clientes: 200; POST /clientes: 403 assinatura_vencida", async () => {
    const vencida = await criarEmpresa(app.banco, "clientes-vencida", { assinaturaVenceEm: new Date("2020-01-01T00:00:00Z") });
    await vincularUsuario(app.banco, "admin_vencida_cli", vencida, "administrador");
    const quem = app.comoUsuario("admin_vencida_cli");

    const leitura = await quem.get("/api/clientes");
    const escrita = await quem.post("/api/clientes").send({ nome: "Cliente Exemplo", cpfCnpj: cpfNovo() });

    expect(leitura.status).toBe(200);
    expect(escrita.status).toBe(403);
    expect(escrita.body.erro).toBe("assinatura_vencida");
    expect(await consultar("select id from clientes where empresa_id = $1", [vencida])).toHaveLength(0);
  });
});
