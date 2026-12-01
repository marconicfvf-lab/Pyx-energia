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

describe("diferença de auditoria (função pura)", () => {
  it("lista os campos pessoais exigidos", () => {
    expect([...m.CAMPOS_PESSOAIS].sort()).toEqual(
      [
        "name", "nome", "phone", "telefone", "email", "cpfCnpj", "cpf_cnpj",
        "city", "cidade", "endereco", "address", "notes", "content", "caption", "displayName",
      ].sort(),
    );
  });

  it("campo pessoal que mudou vira 'alterado' e o comum guarda o valor", () => {
    const r = m.diferencaParaAuditoria(
      { name: "Ana", phone: "+5581000000001", stage: "novo" },
      { name: "Ana Lima", phone: "+5581000000001", stage: "proposta" },
    );
    expect(r).toEqual({ antes: { name: "alterado", stage: "novo" }, depois: { name: "alterado", stage: "proposta" } });
  });

  it("campo igual dos dois lados é omitido, inclusive com igualdade profunda", () => {
    const r = m.diferencaParaAuditoria(
      { etiquetas: ["a", { x: 1 }], stage: "novo", valor: 10 },
      { etiquetas: ["a", { x: 1 }], stage: "novo", valor: 20 },
    );
    expect(r).toEqual({ antes: { valor: 10 }, depois: { valor: 20 } });
  });

  it("criação: campos comuns com valor e pessoais como 'informado'", () => {
    const r = m.diferencaParaAuditoria(null, { name: "Ana", email: "ana@exemplo.test", stage: "novo" });
    expect(r).toEqual({ antes: null, depois: { name: "informado", email: "informado", stage: "novo" } });
  });

  it("remoção: campos comuns com valor e pessoais como 'informado'", () => {
    const r = m.diferencaParaAuditoria({ cidade: "Recife", stage: "novo" }, undefined);
    expect(r).toEqual({ antes: { cidade: "informado", stage: "novo" }, depois: null });
  });

  it("campo pessoal que só existe de um lado é 'informado' naquele lado", () => {
    const r = m.diferencaParaAuditoria({ stage: "novo" }, { stage: "novo", notes: "algo" });
    expect(r).toEqual({ antes: {}, depois: { notes: "informado" } });
  });

  it("campo comum que só existe de um lado é gravado com valor", () => {
    const r = m.diferencaParaAuditoria({ stage: "novo" }, { stage: "novo", origem: "site" });
    expect(r).toEqual({ antes: {}, depois: { origem: "site" } });
  });

  it("sem diferença resulta em objetos vazios; sem lado resulta em null", () => {
    expect(m.diferencaParaAuditoria({ a: 1 }, { a: 1 })).toEqual({ antes: {}, depois: {} });
    expect(m.diferencaParaAuditoria(undefined, undefined)).toEqual({ antes: null, depois: null });
    expect(m.diferencaParaAuditoria(null, {})).toEqual({ antes: null, depois: {} });
  });

  it("não percorre objetos aninhados: guarda o objeto comum inteiro", () => {
    const r = m.diferencaParaAuditoria({ extra: { name: "Ana" } }, { extra: { name: "Bia" } });
    expect(r).toEqual({ antes: { extra: { name: "Ana" } }, depois: { extra: { name: "Bia" } } });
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
