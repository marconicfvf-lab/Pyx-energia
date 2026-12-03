import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { criarBancoDeTeste, type BancoDeTeste } from "./banco";

let b: BancoDeTeste;
let m: typeof import("../src/index");
let pyx: number;
let outra: number;
let usuarioPyx: number;
let membroPyx: number;
let sequencia = 0;

const telefone = () => `+5581${String(++sequencia).padStart(9, "0")}`;

async function um<T = Record<string, unknown>>(texto: string, valores: unknown[] = []): Promise<T> {
  return (await b.sql.query(texto, valores)).rows[0] as T;
}

async function criarMembro(empresa: number, nome: string) {
  const u = await um<{ id: number }>(
    "insert into usuarios (clerk_user_id, email, nome) values ($1, $2, $3) returning id",
    [`user_${nome}`, `${nome}@exemplo.test`, nome],
  );
  const mb = await um<{ id: number }>(
    "insert into membros (empresa_id, usuario_id, perfil) values ($1, $2, 'administrador') returning id",
    [empresa, u.id],
  );
  return { usuarioId: u.id, membroId: mb.id };
}

const ctx = () =>
  ({ empresaId: pyx, usuarioId: usuarioPyx, membroId: membroPyx, perfil: "administrador", somenteLeitura: false }) as const;

const acoesRegistradas = (acao: string) =>
  b.sql.query("select * from auditoria where acao = $1 order by id", [acao]).then((r) => r.rows);

beforeAll(async () => {
  b = await criarBancoDeTeste();
  process.env.DATABASE_URL = b.url;
  m = await import("../src/index");
  pyx = (await um<{ id: number }>("select id from empresas where slug = 'pyx'")).id;
  const plano = (await um<{ id: number }>(
    "insert into planos (nome, limite_usuarios) values ('Básico', 5) returning id",
  )).id;
  outra = (await um<{ id: number }>(
    `insert into empresas (nome, slug, plano_id, marca, configuracoes)
     values ('Outra', 'outra', $1, '{}', '{}') returning id`,
    [plano],
  )).id;
  ({ usuarioId: usuarioPyx, membroId: membroPyx } = await criarMembro(pyx, "pyx"));
});

afterAll(async () => {
  await m.encerrarConexoes();
  await b.destruir();
});

const COM_VALOR = [
  "id", "empresaId", "empresa_id", "usuarioId", "usuario_id", "membroId", "membro_id", "leadId", "lead_id",
  "perfil", "ativo", "situacao", "planoId", "plano_id", "assinaturaVenceEm", "assinatura_vence_em",
  "slug", "dominio", "marca", "configuracoes", "superAdmin", "super_admin", "stage", "etapa", "status",
  "botEnabled", "bot_enabled", "expiraEm", "expira_em", "aceitoEm", "aceito_em", "revogadoEm", "revogado_em",
  "limiteUsuarios", "limite_usuarios", "limiteClientes", "limite_clientes",
  "limiteMensagensMes", "limite_mensagens_mes",
  "margemPadrao", "margem_padrao", "pisoSpreadPadrao", "piso_spread_padrao", "margemMaxima", "margem_maxima", "pisoSpread", "piso_spread", "modalidade", "tipo", "tipoPessoa", "tipo_pessoa", "geradorId", "gerador_id", "distribuidoraId", "distribuidora_id", "entidadeFaturadoraId", "entidade_faturadora_id", "clienteId", "cliente_id", "uf", "capacidadeKwp", "capacidade_kwp", "geracaoPrevistaKwhMes", "geracao_prevista_kwh_mes", "energiaLivreKwhMes", "energia_livre_kwh_mes",
  "responsavelMembroId", "responsavel_membro_id", "motivoPerda", "motivo_perda", "origem",
];

const SEM_VALOR = [
  "name", "phone", "email", "cpfCnpj", "body", "company", "contactKey", "token", "notes",
  "business", "generatorName", "jobTitle", "fileName", "consentText", "valor",
];

describe("diferença de auditoria (função pura)", () => {
  it("só os campos da lista permitida guardam valor", () => {
    expect([...m.CAMPOS_COM_VALOR].sort()).toEqual([...COM_VALOR].sort());
    expect((m as Record<string, unknown>).CAMPOS_PESSOAIS).toBeUndefined();
  });

  it.each(COM_VALOR)("campo permitido '%s' guarda o valor quando muda", (chave) => {
    expect(m.diferencaParaAuditoria({ [chave]: "a" }, { [chave]: "b" })).toEqual({
      antes: { [chave]: "a" },
      depois: { [chave]: "b" },
    });
    expect(m.diferencaParaAuditoria(null, { [chave]: "b" })).toEqual({ antes: null, depois: { [chave]: "b" } });
    expect(m.diferencaParaAuditoria({ [chave]: "a" }, null)).toEqual({ antes: { [chave]: "a" }, depois: null });
  });

  it.each(SEM_VALOR)("campo '%s' nunca tem o valor gravado", (chave) => {
    const segredo = "valor-sigiloso-123";
    const outro = "outro-sigiloso-456";
    expect(m.diferencaParaAuditoria({ [chave]: segredo }, { [chave]: outro })).toEqual({
      antes: { [chave]: "alterado" },
      depois: { [chave]: "alterado" },
    });
    expect(m.diferencaParaAuditoria(null, { [chave]: segredo })).toEqual({
      antes: null,
      depois: { [chave]: "informado" },
    });
    expect(m.diferencaParaAuditoria({ [chave]: segredo }, null)).toEqual({
      antes: { [chave]: "informado" },
      depois: null,
    });
    expect(m.diferencaParaAuditoria({ [chave]: segredo }, { [chave]: segredo })).toEqual({ antes: {}, depois: {} });
    const texto = JSON.stringify([
      m.diferencaParaAuditoria({ [chave]: segredo }, { [chave]: outro }),
      m.diferencaParaAuditoria(null, { [chave]: segredo }),
    ]);
    expect(texto).not.toContain(segredo);
    expect(texto).not.toContain(outro);
  });

  it("objeto aninhado sob chave não listada vira marcador, sem valores", () => {
    const antes = { contatos: [{ name: "Ana", phone: "+5581000000001" }] };
    const depois = { contatos: [{ name: "Bia", phone: "+5581000000002" }] };
    const r = m.diferencaParaAuditoria(antes, depois);
    expect(r).toEqual({ antes: { contatos: "alterado" }, depois: { contatos: "alterado" } });
    expect(JSON.stringify(m.diferencaParaAuditoria(null, depois))).not.toContain("Bia");
  });

  it("Date, array e undefined sob chave não listada viram marcador", () => {
    expect(m.diferencaParaAuditoria({ quando: new Date(1) }, { quando: new Date(2) })).toEqual({
      antes: { quando: "alterado" },
      depois: { quando: "alterado" },
    });
    expect(m.diferencaParaAuditoria({ quando: new Date(1) }, { quando: new Date(1) })).toEqual({ antes: {}, depois: {} });
    expect(m.diferencaParaAuditoria({ lista: [1, 2] }, { lista: [1, 3] })).toEqual({
      antes: { lista: "alterado" },
      depois: { lista: "alterado" },
    });
    expect(m.diferencaParaAuditoria({ lista: [1, 2] }, { lista: [1, 2] })).toEqual({ antes: {}, depois: {} });
    expect(m.diferencaParaAuditoria({ x: "a" }, { x: undefined })).toEqual({
      antes: { x: "alterado" },
      depois: { x: "alterado" },
    });
    expect(m.diferencaParaAuditoria(null, { x: undefined })).toEqual({ antes: null, depois: { x: "informado" } });
  });

  it("campo permitido com objeto ou data guarda o valor inteiro", () => {
    const r = m.diferencaParaAuditoria({ marca: { cor: "azul" } }, { marca: { cor: "verde" } });
    expect(r).toEqual({ antes: { marca: { cor: "azul" } }, depois: { marca: { cor: "verde" } } });
    const d1 = new Date(1);
    const d2 = new Date(2);
    expect(m.diferencaParaAuditoria({ expiraEm: d1 }, { expiraEm: d2 })).toEqual({
      antes: { expiraEm: d1 },
      depois: { expiraEm: d2 },
    });
  });

  it("campo igual dos dois lados é omitido, inclusive com igualdade profunda", () => {
    const r = m.diferencaParaAuditoria(
      { marca: { c: ["a", { x: 1 }] }, stage: "novo", valor: 10 },
      { marca: { c: ["a", { x: 1 }] }, stage: "novo", valor: 20 },
    );
    expect(r).toEqual({ antes: { valor: "alterado" }, depois: { valor: "alterado" } });
  });

  it("criação e remoção misturam valores permitidos e marcadores", () => {
    expect(m.diferencaParaAuditoria(null, { name: "Ana", email: "ana@exemplo.test", stage: "novo" })).toEqual({
      antes: null,
      depois: { name: "informado", email: "informado", stage: "novo" },
    });
    expect(m.diferencaParaAuditoria({ cidade: "Recife", stage: "novo" }, undefined)).toEqual({
      antes: { cidade: "informado", stage: "novo" },
      depois: null,
    });
  });

  it("campo que só existe de um lado é 'informado' ou valor, conforme a lista", () => {
    expect(m.diferencaParaAuditoria({ stage: "novo" }, { stage: "novo", notes: "algo", status: "ok" })).toEqual({
      antes: {},
      depois: { notes: "informado", status: "ok" },
    });
  });

  it("cadastros: a margem padrão guarda o valor e o CPF/CNPJ e o nome ficam como 'alterado'", () => {
    expect(m.diferencaParaAuditoria({ margemPadrao: 30 }, { margemPadrao: 25 })).toEqual({
      antes: { margemPadrao: 30 },
      depois: { margemPadrao: 25 },
    });
    expect(
      m.diferencaParaAuditoria({ cpfCnpj: "00000000001", nome: "Ana" }, { cpfCnpj: "00000000002", nome: "Bia" }),
    ).toEqual({
      antes: { cpfCnpj: "alterado", nome: "alterado" },
      depois: { cpfCnpj: "alterado", nome: "alterado" },
    });
  });

  it("exemplo do brief", () => {
    const r = m.diferencaParaAuditoria(
      { name: "Ana", phone: "+5581000000001", stage: "novo" },
      { name: "Ana Lima", phone: "+5581000000001", stage: "proposta" },
    );
    expect(r).toEqual({ antes: { name: "alterado", stage: "novo" }, depois: { name: "alterado", stage: "proposta" } });
  });

  it("sem diferença resulta em objetos vazios; sem lado resulta em null", () => {
    expect(m.diferencaParaAuditoria({ a: 1 }, { a: 1 })).toEqual({ antes: {}, depois: {} });
    expect(m.diferencaParaAuditoria(undefined, undefined)).toEqual({ antes: null, depois: null });
    expect(m.diferencaParaAuditoria(null, {})).toEqual({ antes: null, depois: {} });
  });

  it("chave '__proto__' vira propriedade própria", () => {
    const antes = JSON.parse('{"__proto__": {"x": 1}}');
    const depois = JSON.parse('{"__proto__": {"x": 2}}');
    const r = m.diferencaParaAuditoria(antes, depois);
    expect(Object.keys(r.antes!)).toEqual(["__proto__"]);
    expect(Object.getOwnPropertyDescriptor(r.antes, "__proto__")?.value).toBe("alterado");
    expect(Object.getPrototypeOf(r.antes)).toBe(Object.prototype);
    expect(Object.getOwnPropertyDescriptor(r.depois, "__proto__")?.value).toBe("alterado");
  });

  it("não altera os objetos recebidos", () => {
    const antes = { name: "Ana", stage: "novo" };
    const depois = { name: "Bia", stage: "novo" };
    m.diferencaParaAuditoria(antes, depois);
    expect(antes).toEqual({ name: "Ana", stage: "novo" });
    expect(depois).toEqual({ name: "Bia", stage: "novo" });
  });
});

describe("trilha de auditoria", () => {
  it("grava quem, o quê e quando na mesma transação", async () => {
    const a = m.acessoUsuario(ctx());
    const antes = new Date();
    await a.run(async (tx) => {
      const [lead] = await tx.insert(m.leadsTable).values({ name: "Ana", phone: telefone() }).returning();
      await m.auditar(a, tx, {
        acao: "lead.criado",
        entidade: "leads",
        entidadeId: lead!.id,
        depois: { name: lead!.name, stage: "novo" },
      });
    });
    const [linha] = await acoesRegistradas("lead.criado");
    expect(linha).toMatchObject({
      empresa_id: pyx,
      usuario_id: usuarioPyx,
      membro_id: membroPyx,
      perfil: "administrador",
      acao: "lead.criado",
      entidade: "leads",
      antes: null,
      depois: { name: "informado", stage: "novo" },
    });
    expect(typeof linha.entidade_id).toBe("string");
    expect(linha.entidade_id).toMatch(/^\d+$/);
    expect(new Date(linha.criado_em).getTime()).toBeGreaterThanOrEqual(antes.getTime() - 1000);
  });

  it("não grava valores de dados pessoais", async () => {
    const a = m.acessoUsuario(ctx());
    const numero = telefone();
    await a.run((tx) =>
      m.auditar(a, tx, {
        acao: "lead.atualizado",
        entidade: "leads",
        entidadeId: 7,
        antes: { name: "Ana", phone: numero, stage: "novo" },
        depois: { name: "Ana Lima", phone: numero, stage: "proposta" },
      }),
    );
    const [linha] = await acoesRegistradas("lead.atualizado");
    expect(linha.antes).toEqual({ name: "alterado", stage: "novo" });
    expect(linha.depois).toEqual({ name: "alterado", stage: "proposta" });
    expect(linha.entidade_id).toBe("7");
    const bruto = await um<{ texto: string }>("select (antes::text || depois::text) as texto from auditoria where acao = 'lead.atualizado'");
    expect(bruto.texto).not.toContain("Ana");
    expect(bruto.texto).not.toContain(numero);
  });

  it("entidadeId ausente fica nulo", async () => {
    const a = m.acessoUsuario(ctx());
    await a.run((tx) => m.auditar(a, tx, { acao: "teste.semid", entidade: "leads" }));
    const [linha] = await acoesRegistradas("teste.semid");
    expect(linha.entidade_id).toBeNull();
    expect(linha.antes).toBeNull();
    expect(linha.depois).toBeNull();
  });

  it("acessoSistema grava sem usuário nem membro, com perfil sistema", async () => {
    const s = m.acessoSistema(pyx);
    await s.run((tx) => m.auditar(s, tx, { acao: "teste.sistema", entidade: "leads" }));
    const [linha] = await acoesRegistradas("teste.sistema");
    expect(linha).toMatchObject({ empresa_id: pyx, usuario_id: null, membro_id: null, perfil: "sistema" });
  });

  it("plataforma grava com empresa nula e perfil super_admin, sem poder ler", async () => {
    await m.plataforma(async (tx) => {
      await m.registrarAuditoria(
        tx,
        { empresaId: null, usuarioId: null, membroId: null, perfil: "super_admin" },
        { acao: "empresa.suspensa", entidade: "empresas", entidadeId: pyx, antes: { status: "ativa" }, depois: { status: "suspensa" } },
      );
    });
    const [linha] = await acoesRegistradas("empresa.suspensa");
    expect(linha).toMatchObject({
      empresa_id: null,
      perfil: "super_admin",
      entidade_id: String(pyx),
      antes: { status: "ativa" },
      depois: { status: "suspensa" },
    });
  });

  it("contexto sem permissão de leitura da auditoria consegue gravar", async () => {
    const vendedor = await um<{ id: number }>(
      "insert into usuarios (clerk_user_id, email, nome) values ('user_vend', 'vend@exemplo.test', 'vend') returning id",
    );
    const mv = await um<{ id: number }>(
      "insert into membros (empresa_id, usuario_id, perfil) values ($1, $2, 'vendedor') returning id",
      [pyx, vendedor.id],
    );
    const a = m.acessoUsuario({
      empresaId: pyx, usuarioId: vendedor.id, membroId: mv.id, perfil: "vendedor", somenteLeitura: false,
    });
    await a.run((tx) => m.auditar(a, tx, { acao: "teste.vendedor", entidade: "leads" }));
    const [linha] = await acoesRegistradas("teste.vendedor");
    expect(linha).toMatchObject({ perfil: "vendedor", membro_id: mv.id });
  });

  it("vendedor não forja perfil nem autor da auditoria", async () => {
    const vendedor = await um<{ id: number }>(
      "insert into usuarios (clerk_user_id, email, nome) values ('user_forja', 'forja@exemplo.test', 'forja') returning id",
    );
    const mv = await um<{ id: number }>(
      "insert into membros (empresa_id, usuario_id, perfil) values ($1, $2, 'vendedor') returning id",
      [pyx, vendedor.id],
    );
    const a = m.acessoUsuario({
      empresaId: pyx, usuarioId: vendedor.id, membroId: mv.id, perfil: "vendedor", somenteLeitura: false,
    });
    const verdadeiro = { empresaId: pyx, usuarioId: vendedor.id, membroId: mv.id, perfil: "vendedor" } as const;
    const forjados = [
      { ...verdadeiro, perfil: "administrador" },
      { ...verdadeiro, perfil: "sistema" },
      { ...verdadeiro, usuarioId: usuarioPyx },
      { ...verdadeiro, usuarioId: null },
      { ...verdadeiro, membroId: membroPyx },
      { ...verdadeiro, membroId: null },
    ] as const;
    for (const quem of forjados) {
      const erro = await a
        .run((tx) => m.registrarAuditoria(tx, quem, { acao: "teste.forjado", entidade: "leads" }))
        .catch((e: unknown) => e);
      expect((erro as Error).cause, JSON.stringify(quem)).toMatchObject({
        message: expect.stringMatching(/row-level security/),
      });
    }
    expect(await acoesRegistradas("teste.forjado")).toHaveLength(0);

    const s = m.acessoSistema(pyx);
    const erroSistema = await s
      .run((tx) =>
        m.registrarAuditoria(
          tx,
          { empresaId: pyx, usuarioId: usuarioPyx, membroId: membroPyx, perfil: "administrador" },
          { acao: "teste.forjado", entidade: "leads" },
        ),
      )
      .catch((e: unknown) => e);
    expect((erroSistema as Error).cause).toMatchObject({ message: expect.stringMatching(/row-level security/) });

    await a.run((tx) => m.registrarAuditoria(tx, verdadeiro, { acao: "teste.verdadeiro", entidade: "leads" }));
    expect(await acoesRegistradas("teste.verdadeiro")).toHaveLength(1);
  });

  it("contexto somente leitura continua gravando auditoria", async () => {
    const a = m.acessoUsuario({ ...ctx(), somenteLeitura: true });
    await a.run((tx) => m.auditar(a, tx, { acao: "teste.somente_leitura", entidade: "leads" }));
    const [linha] = await acoesRegistradas("teste.somente_leitura");
    expect(linha).toMatchObject({ usuario_id: usuarioPyx, membro_id: membroPyx, perfil: "administrador" });
  });

  it("se a transação é desfeita, o registro não existe", async () => {
    const a = m.acessoUsuario(ctx());
    await expect(
      a.run(async (tx) => {
        await m.auditar(a, tx, { acao: "teste.desfeito", entidade: "leads" });
        throw new Error("falha proposital");
      }),
    ).rejects.toThrow("falha proposital");
    expect(await acoesRegistradas("teste.desfeito")).toHaveLength(0);
  });

  it("se a auditoria falha, a alteração não acontece", async () => {
    const a = m.acessoUsuario(ctx());
    const erro = await a
      .run(async (tx) => {
        await tx.insert(m.leadsTable).values({ name: "Sem trilha", phone: telefone() });
        await m.registrarAuditoria(
          tx,
          { empresaId: outra, usuarioId: null, membroId: null, perfil: "sistema" },
          { acao: "teste.outra_empresa", entidade: "leads" },
        );
      })
      .catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(Error);
    expect((erro as Error).cause).toMatchObject({ message: expect.stringMatching(/row-level security/) });
    expect(await um("select 1 from leads where name = 'Sem trilha'")).toBeUndefined();
    expect(await acoesRegistradas("teste.outra_empresa")).toHaveLength(0);
  });

  it("o registro não pode ser alterado nem apagado pela aplicação", async () => {
    const a = m.acessoUsuario(ctx());
    await a.run((tx) => m.auditar(a, tx, { acao: "teste.imutavel", entidade: "leads" }));
    for (const comando of [
      (tx: Parameters<Parameters<typeof a.run>[0]>[0]) =>
        tx.update(m.auditoriaTable).set({ acao: "adulterado" }),
      (tx: Parameters<Parameters<typeof a.run>[0]>[0]) => tx.delete(m.auditoriaTable),
    ]) {
      const erro = await a.run((tx) => comando(tx)).catch((e: unknown) => e);
      expect((erro as Error).cause).toMatchObject({ message: expect.stringMatching(/permission denied/) });
    }
    const erroPlataforma = await m
      .plataforma((tx) => tx.delete(m.auditoriaTable))
      .catch((e: unknown) => e);
    expect((erroPlataforma as Error).cause).toMatchObject({ message: expect.stringMatching(/permission denied/) });
    const [linha] = await acoesRegistradas("teste.imutavel");
    expect(linha.acao).toBe("teste.imutavel");
  });
});
