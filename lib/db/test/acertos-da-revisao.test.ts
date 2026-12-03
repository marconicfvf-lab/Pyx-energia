import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { aplicarMigracoes } from "../src/migrar";
import { criarBancoDeTeste, type BancoDeTeste } from "./banco";

type Contexto = { empresa?: number; membro?: number; perfil?: string };

const NEGADO = "42501";
const UNICO = "23505";

let b: BancoDeTeste;
let pyx: number;
let outra: number;
let sequencia = 0;
const membro: Record<string, number> = {};
let leadDaBia: number;
let tarefaDaBia: number;
let entidadePyx: number;

const telefone = () => `+5581${String(60_000_000 + ++sequencia).padStart(9, "0")}`;
const um = async <T = Record<string, unknown>>(texto: string, valores: unknown[] = []) =>
  (await b.sql.query(texto, valores)).rows[0] as T;

async function comoApp<T>(ctx: Contexto, fn: (c: pg.Client) => Promise<T>): Promise<T> {
  const c = b.sql;
  await c.query("begin");
  try {
    await c.query("set local role app_pyx");
    for (const [chave, valor] of [
      ["app.empresa_id", ctx.empresa],
      ["app.membro_id", ctx.membro],
      ["app.perfil", ctx.perfil],
    ] as const) {
      if (valor !== undefined) await c.query("select set_config($1, $2, true)", [chave, String(valor)]);
    }
    return await fn(c);
  } finally {
    await c.query("rollback");
  }
}

async function codigo(fn: () => Promise<unknown>): Promise<string | undefined> {
  try {
    await fn();
  } catch (erro) {
    return (erro as { code?: string }).code;
  }
  return undefined;
}

const bia = (): Contexto => ({ empresa: pyx, membro: membro.bia, perfil: "vendedor" });
const admin = (): Contexto => ({ empresa: pyx, membro: membro.ana, perfil: "administrador" });
const velho = "now() - interval '1 day'";

beforeAll(async () => {
  b = await criarBancoDeTeste();
  pyx = (await um<{ id: number }>("select id from empresas where slug = 'pyx'")).id;
  const plano = (await um<{ id: number }>("insert into planos (nome) values ('Básico') returning id")).id;
  outra = (
    await um<{ id: number }>(
      "insert into empresas (nome, slug, plano_id, marca, configuracoes) values ('Outra', 'outra', $1, '{}', '{}') returning id",
      [plano],
    )
  ).id;
  for (const [nome, perfil] of [["ana", "administrador"], ["bia", "vendedor"], ["caio", "administrador"]] as const) {
    const usuario = (
      await um<{ id: number }>("insert into usuarios (clerk_user_id, email, nome) values ($1, $2, $3) returning id", [
        `user_${nome}`,
        `${nome}@exemplo.test`,
        nome,
      ])
    ).id;
    membro[nome] = (
      await um<{ id: number }>("insert into membros (empresa_id, usuario_id, perfil) values ($1, $2, $3) returning id", [pyx, usuario, perfil])
    ).id;
  }
  leadDaBia = (
    await um<{ id: number }>(
      "insert into leads (empresa_id, name, phone, responsavel_membro_id) values ($1, 'Da Bia', $2, $3) returning id",
      [pyx, telefone(), membro.bia],
    )
  ).id;
  tarefaDaBia = (
    await um<{ id: number }>(
      "insert into follow_up_tasks (empresa_id, lead_id, title, due_at) values ($1, $2, 'Ligar', now()) returning id",
      [pyx, leadDaBia],
    )
  ).id;
  entidadePyx = (
    await um<{ id: number }>("select id from entidades_faturadoras where empresa_id = $1 and tipo = 'propria'", [pyx])
  ).id;
});

afterAll(async () => {
  await b?.destruir();
});

describe("campos do lead que o vendedor não grava direto", () => {
  it("ultima_movimentacao_em, origem e source em UPDATE do próprio vendedor: 42501", async () => {
    for (const set of ["ultima_movimentacao_em = now() - interval '2 days'", "origem = 'indicacao'", "source = 'outra-fonte'"]) {
      expect(await comoApp(bia(), (c) => codigo(() => c.query(`update leads set ${set} where id = $1`, [leadDaBia]))), set).toBe(NEGADO);
    }
  });

  it("nota e tarefa concluída no próprio lead continuam avançando a movimentação (profundidade 2)", async () => {
    await b.sql.query(`update leads set ultima_movimentacao_em = ${velho} where id = $1`, [leadDaBia]);
    const recente = "select ultima_movimentacao_em > now() - interval '1 hour' as r from leads where id = $1";
    const r = await comoApp(bia(), async (c) => {
      const antes = (await c.query(recente, [leadDaBia])).rows[0].r;
      await c.query("insert into activities (lead_id, type, content, autor_membro_id) values ($1, 'nota', 'x', $2)", [leadDaBia, membro.bia]);
      const depoisDaNota = (await c.query(recente, [leadDaBia])).rows[0].r;
      return [antes, depoisDaNota];
    });
    expect(r).toEqual([false, true]);
    const r2 = await comoApp(bia(), async (c) => {
      await c.query("update follow_up_tasks set completed = true where id = $1", [tarefaDaBia]);
      return (await c.query(recente, [leadDaBia])).rows[0].r;
    });
    expect(r2).toBe(true);
  });

  it("o dono sem contexto (código antigo) segue sem restrição", async () => {
    await b.sql.query("update leads set ultima_movimentacao_em = now() - interval '3 days', origem = 'manual', source = 'legado' where id = $1", [leadDaBia]);
    const l = await um<{ source: string; origem: string }>("select source, origem from leads where id = $1", [leadDaBia]);
    expect(l).toEqual({ source: "legado", origem: "manual" });
    await b.sql.query("insert into leads (empresa_id, name, phone, observacao_perda) values ($1, 'Legado', $2, 'texto')", [pyx, telefone()]);
  });
});

describe("lead novo do vendedor", () => {
  it("com observacao_perda é recusado; sem ela é aceito", async () => {
    const inserir = (c: pg.Client, obs: string | null) =>
      c.query("insert into leads (name, phone, responsavel_membro_id, observacao_perda) values ('Novo', $1, $2, $3)", [telefone(), membro.bia, obs]);
    expect(await comoApp(bia(), (c) => codigo(() => inserir(c, "perdi")))).toBe(NEGADO);
    expect(await comoApp(bia(), (c) => codigo(() => inserir(c, null)))).toBeUndefined();
  });
});

describe("entidade faturadora própria", () => {
  it("só uma por empresa; cooperativas à vontade; outra empresa tem a sua", async () => {
    const inserir = (empresa: number, tipo: string) =>
      b.sql.query("insert into entidades_faturadoras (empresa_id, nome, tipo) values ($1, 'E', $2)", [empresa, tipo]);
    expect(await codigo(() => inserir(pyx, "propria"))).toBe(UNICO);
    expect(await codigo(() => inserir(pyx, "cooperativa"))).toBeUndefined();
    expect(await codigo(() => inserir(pyx, "cooperativa"))).toBeUndefined();
    expect(await codigo(() => inserir(outra, "propria"))).toBeUndefined();
    expect(await codigo(() => inserir(outra, "propria"))).toBe(UNICO);
  });

  it("a migração para, listando as empresas, quando já há duas próprias", async () => {
    const velha = await criarBancoDeTeste({ ate: "0006_funil_e_carteira" });
    try {
      const empresa = (await velha.sql.query("select id from empresas where slug = 'pyx'")).rows[0].id;
      // A empresa PYX já nasce com uma própria; a segunda cria a duplicidade.
      await velha.sql.query("insert into entidades_faturadoras (empresa_id, nome, tipo) values ($1, 'Duplicada', 'propria')", [empresa]);
      await expect(aplicarMigracoes(velha.url)).rejects.toThrow(
        new RegExp(`Empresas com mais de uma entidade faturadora própria: ${empresa} \\(2`),
      );
      const feitas = await velha.sql.query("select 1 from migracoes_aplicadas where tag = '0007_acertos_da_revisao'");
      expect(feitas.rows).toEqual([]);
    } finally {
      await velha.destruir();
    }
  });
});

describe("clientes e o robô", () => {
  it("o perfil sistema não lê nenhum cliente; o administrador lê", async () => {
    await b.sql.query(
      `insert into clientes (empresa_id, tipo_pessoa, nome, cpf_cnpj, entidade_faturadora_id)
       values ($1, 'fisica', 'Cliente', $3, $2)`,
      [pyx, entidadePyx, String(10_000_000_000 + ++sequencia * 7)],
    );
    const sistema = await comoApp({ empresa: pyx, perfil: "sistema" }, (c) => c.query("select id from clientes"));
    expect(sistema.rowCount).toBe(0);
    const adm = await comoApp(admin(), (c) => c.query("select id from clientes"));
    expect(adm.rowCount).toBe(1);
  });
});

describe("avisos", () => {
  it("o administrador só resolve em seu próprio nome", async () => {
    const aviso = (
      await um<{ id: number }>("insert into avisos (empresa_id, tipo, lead_id) values ($1, 'contato_repetido', $2) returning id", [pyx, leadDaBia])
    ).id;
    const resolver = (c: pg.Client, por: number | null) =>
      c.query("update avisos set resolvido_em = now(), resolvido_por_membro_id = $2 where id = $1", [aviso, por]);
    expect(await comoApp(admin(), (c) => codigo(() => resolver(c, membro.caio)))).toBe(NEGADO);
    const proprio = await comoApp(admin(), (c) => resolver(c, membro.ana));
    expect(proprio.rowCount).toBe(1);
    const semAutor = await comoApp(admin(), (c) => resolver(c, null));
    expect(semAutor.rowCount).toBe(1);
  });
});
