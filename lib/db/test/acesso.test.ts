import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { criarBancoDeTeste, type BancoDeTeste } from "./banco";

let b: BancoDeTeste;
let acesso: typeof import("../src/index");
let pyx: number;
let outra: number;
let usuarioPyx: number;
let membroPyx: number;
let usuarioOutra: number;
let membroOutra: number;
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
  const m = await um<{ id: number }>(
    "insert into membros (empresa_id, usuario_id, perfil) values ($1, $2, 'administrador') returning id",
    [empresa, u.id],
  );
  return { usuarioId: u.id, membroId: m.id };
}

const ctx = (empresaId: number, usuarioId: number, membroId: number, somenteLeitura = false) =>
  ({ empresaId, usuarioId, membroId, perfil: "administrador", somenteLeitura }) as const;

beforeAll(async () => {
  b = await criarBancoDeTeste();
  process.env.DATABASE_URL = b.url;
  acesso = await import("../src/index");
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
  ({ usuarioId: usuarioOutra, membroId: membroOutra } = await criarMembro(outra, "outra"));
  for (const e of [pyx, outra]) {
    await b.sql.query("insert into leads (empresa_id, name, phone) values ($1, 'Semente', $2)", [e, telefone()]);
  }
});

afterAll(async () => {
  await acesso.encerrarConexoes();
  await b.destruir();
});

describe("portas de acesso", () => {
  it("acessoUsuario enxerga só a própria empresa", async () => {
    const { acessoUsuario, leadsTable } = acesso;
    const a = acessoUsuario(ctx(pyx, usuarioPyx, membroPyx));
    const linhas = await a.run((tx) => tx.select().from(leadsTable));
    expect(linhas.length).toBeGreaterThan(0);
    expect(new Set(linhas.map((l) => l.empresaId))).toEqual(new Set([pyx]));

    const o = acessoUsuario(ctx(outra, usuarioOutra, membroOutra));
    const deOutra = await o.run((tx) => tx.select().from(leadsTable));
    expect(new Set(deOutra.map((l) => l.empresaId))).toEqual(new Set([outra]));
  });

  it("acessoSistema grava e lê na empresa informada", async () => {
    const { acessoSistema, leadsTable } = acesso;
    const s = acessoSistema(outra);
    expect(s.perfil).toBe("sistema");
    expect(s.membroId).toBeNull();
    expect(s.usuarioId).toBeNull();
    const telefoneNovo = telefone();
    const [criado] = await s.run((tx) =>
      tx.insert(leadsTable).values({ name: "Do robô", phone: telefoneNovo }).returning(),
    );
    expect(criado?.empresaId).toBe(outra);
    const lidos = await s.run((tx) => tx.select().from(leadsTable));
    expect(lidos.some((l) => l.id === criado?.id)).toBe(true);
    const daPyx = await acessoSistema(pyx).run((tx) => tx.select().from(leadsTable));
    expect(daPyx.some((l) => l.id === criado?.id)).toBe(false);
  });

  it("plataforma lê empresas e usuários e não lê leads", async () => {
    const { plataforma, empresasTable, usuariosTable, leadsTable } = acesso;
    const empresas = await plataforma((tx) => tx.select().from(empresasTable));
    expect(empresas.map((e) => e.id).sort()).toEqual([pyx, outra].sort());
    const usuarios = await plataforma((tx) => tx.select().from(usuariosTable));
    expect(usuarios.length).toBeGreaterThanOrEqual(2);
    const erro = await plataforma((tx) => tx.select().from(leadsTable)).catch((e: unknown) => e);
    expect((erro as Error).cause).toMatchObject({ message: expect.stringMatching(/permission denied/) });
  });

  it("somenteLeitura lê e não grava", async () => {
    const { acessoUsuario, leadsTable } = acesso;
    const a = acessoUsuario(ctx(pyx, usuarioPyx, membroPyx, true));
    const linhas = await a.run((tx) => tx.select().from(leadsTable));
    expect(linhas.length).toBeGreaterThan(0);
    await expect(
      a.run((tx) => tx.insert(leadsTable).values({ name: "Barrado", phone: telefone() })),
    ).rejects.toThrow();
    const gravado = await um("select 1 from leads where name = 'Barrado'");
    expect(gravado).toBeUndefined();
  });

  it("erro dentro de run desfaz tudo o que run gravou", async () => {
    const { acessoUsuario, leadsTable } = acesso;
    const a = acessoUsuario(ctx(pyx, usuarioPyx, membroPyx));
    await expect(
      a.run(async (tx) => {
        await tx.insert(leadsTable).values({ name: "Desfeito", phone: telefone() });
        throw new Error("falha proposital");
      }),
    ).rejects.toThrow("falha proposital");
    expect(await um("select 1 from leads where name = 'Desfeito'")).toBeUndefined();
  });

  it("depois de um run com erro, a conexão volta ao pool sem papel nem empresa", async () => {
    await acesso.encerrarConexoes();
    process.env.PGPOOL_MAX = "1";
    try {
      const { acessoUsuario, obterPoolParaTeste } = await carregarComPoolUnico();
      await expect(
        acessoUsuario(ctx(pyx, usuarioPyx, membroPyx)).run(async () => {
          throw new Error("falha proposital");
        }),
      ).rejects.toThrow("falha proposital");
      const r = await obterPoolParaTeste().query(
        "select current_user as usuario, current_setting('app.empresa_id', true) as empresa",
      );
      const conexao = new URL(b.url).username;
      expect(r.rows[0].usuario).toBe(conexao);
      expect(r.rows[0].empresa ?? "").toBe("");
    } finally {
      delete process.env.PGPOOL_MAX;
      await acesso.encerrarConexoes();
    }
  });

  it("dois run simultâneos de empresas diferentes não se misturam", async () => {
    const { acessoUsuario, leadsTable } = acesso;
    const pares = Array.from({ length: 50 }, () => [
      acessoUsuario(ctx(pyx, usuarioPyx, membroPyx)).run((tx) => tx.select().from(leadsTable)),
      acessoUsuario(ctx(outra, usuarioOutra, membroOutra)).run((tx) => tx.select().from(leadsTable)),
    ]);
    const resultados = await Promise.all(pares.flat());
    resultados.forEach((linhas, i) => {
      const esperado = i % 2 === 0 ? pyx : outra;
      expect(linhas.length).toBeGreaterThan(0);
      expect(new Set(linhas.map((l) => l.empresaId))).toEqual(new Set([esperado]));
    });
  });

  it("valores de contexto não são interpolados em SQL", async () => {
    const { acessoUsuario, acessoSistema } = acesso;
    const invalidos = [Number.NaN, 0, -1, 1.5, Number.POSITIVE_INFINITY, "1; drop table leads" as unknown as number];
    for (const valor of invalidos) {
      expect(() => acessoUsuario({ ...ctx(pyx, usuarioPyx, membroPyx), empresaId: valor })).toThrow();
      expect(() => acessoUsuario({ ...ctx(pyx, usuarioPyx, membroPyx), usuarioId: valor })).toThrow();
      expect(() => acessoUsuario({ ...ctx(pyx, usuarioPyx, membroPyx), membroId: valor })).toThrow();
      expect(() => acessoSistema(valor)).toThrow();
    }
    expect(await um("select 1 from leads limit 1")).toBeDefined();
  });
});

async function carregarComPoolUnico() {
  const { acessoUsuario } = await import("../src/index");
  const { obterPool } = await import("../src/conexao");
  return { acessoUsuario, obterPoolParaTeste: () => obterPool() as pg.Pool };
}
