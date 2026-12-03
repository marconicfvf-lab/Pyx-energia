import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { geradoresTable } from "../src/schema";
import { criarBancoDeTeste, type BancoDeTeste } from "./banco";

type Contexto = { empresa?: number; membro?: number; perfil?: string };

const CHECK = "23514";
const UNICO = "23505";
const CHAVE_ESTRANGEIRA = "23503";
const ERRO_POLITICA = /row-level security/;

let b: BancoDeTeste;
let pyx: number;
let outra: number;
let adminPyx: number;
let vendedorPyx: number;
let distribuidora: number;
let entidadePyx: number;
let entidadeOutra: number;
let sequencia = 0;

// Documentos de teste: dígitos gerados, sem relação com pessoa real.
const cpf = () => String(10_000_000_000 + ++sequencia * 7);
const cnpj = () => String(10_000_000_000_000 + ++sequencia * 7);

async function um<T = Record<string, unknown>>(texto: string, valores: unknown[] = []): Promise<T> {
  return (await b.sql.query(texto, valores)).rows[0] as T;
}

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

const admin = (empresa = pyx) => ({ empresa, membro: adminPyx, perfil: "administrador" });
const vendedor = () => ({ empresa: pyx, membro: vendedorPyx, perfil: "vendedor" });

/** O código de erro do PostgreSQL da primeira consulta que falha. */
async function codigoDoErro(fn: () => Promise<unknown>): Promise<string | undefined> {
  try {
    await fn();
  } catch (e) {
    return (e as { code?: string }).code;
  }
  return undefined;
}

const novoGerador = (empresa: number, margem: number, piso: number, extras: Record<string, unknown> = {}) =>
  um<{ id: number }>(
    `insert into geradores (empresa_id, nome, margem_padrao, piso_spread_padrao, cnpj)
     values ($1, 'Gerador', $2, $3, $4) returning id`,
    [empresa, margem, piso, extras.cnpj ?? cnpj()],
  );

function insereUsina(c: pg.Client, gerador: number, extras: { margem?: number | null; piso?: number | null; livre?: number; prevista?: number; empresa?: number } = {}) {
  return c.query(
    `insert into usinas (empresa_id, gerador_id, nome, distribuidora_id, uf, capacidade_kwp,
       geracao_prevista_kwh_mes, energia_livre_kwh_mes, margem_maxima, piso_spread)
     values ($1, $2, 'Usina', $3, 'PE', 100, $4, $5, $6, $7) returning id`,
    [extras.empresa ?? pyx, gerador, distribuidora, extras.prevista ?? 1000, extras.livre ?? 500, extras.margem ?? null, extras.piso ?? null],
  );
}

const insereCliente = (c: pg.Client, empresa: number, entidade: number, extras: { cpfCnpj?: string; responsavel?: number | null; lead?: number | null } = {}) =>
  c.query(
    `insert into clientes (empresa_id, tipo_pessoa, nome, cpf_cnpj, entidade_faturadora_id, responsavel_membro_id, lead_id)
     values ($1, 'fisica', 'Cliente', $2, $3, $4, $5) returning id`,
    [empresa, extras.cpfCnpj ?? cpf(), entidade, extras.responsavel ?? null, extras.lead ?? null],
  );

const insereUnidade = (c: pg.Client, empresa: number, cliente: number, numero: string, dist = distribuidora) =>
  c.query(
    `insert into unidades_consumidoras (empresa_id, cliente_id, numero, distribuidora_id, uf, cidade)
     values ($1, $2, $3, $4, 'PE', 'Recife') returning id`,
    [empresa, cliente, numero, dist],
  );

beforeAll(async () => {
  b = await criarBancoDeTeste();
  pyx = (await um<{ id: number }>("select id from empresas where slug = 'pyx'")).id;
  const plano = (await um<{ id: number }>("insert into planos (nome) values ('Básico') returning id")).id;
  outra = (await um<{ id: number }>(
    `insert into empresas (nome, slug, plano_id, marca, configuracoes)
     values ('Outra', 'outra', $1, '{}', '{}') returning id`,
    [plano],
  )).id;
  for (const nome of ["ana", "bia"]) {
    await b.sql.query("insert into usuarios (clerk_user_id, email, nome) values ($1, $2, $3)", [
      `user_${nome}`,
      `${nome}@exemplo.test`,
      nome,
    ]);
  }
  const usuarios = (await b.sql.query("select id, nome from usuarios order by id")).rows;
  adminPyx = (await um<{ id: number }>(
    "insert into membros (empresa_id, usuario_id, perfil) values ($1, $2, 'administrador') returning id",
    [pyx, usuarios.find((u) => u.nome === "ana").id],
  )).id;
  vendedorPyx = (await um<{ id: number }>(
    "insert into membros (empresa_id, usuario_id, perfil) values ($1, $2, 'vendedor') returning id",
    [pyx, usuarios.find((u) => u.nome === "bia").id],
  )).id;
  distribuidora = (await um<{ id: number }>("select id from distribuidoras where nome = 'Neoenergia Pernambuco'")).id;
  entidadePyx = (await um<{ id: number }>("select id from entidades_faturadoras where empresa_id = $1", [pyx])).id;
  entidadeOutra = (await um<{ id: number }>(
    "insert into entidades_faturadoras (empresa_id, nome, tipo) values ($1, 'Outra', 'propria') returning id",
    [outra],
  )).id;
});

afterAll(async () => {
  await b?.destruir();
});

describe("geradores: restrições", () => {
  it.each([
    ["margem acima de 100", 101, 3],
    ["piso negativo", 30, -1],
    ["piso acima da margem", 30, 31],
  ])("recusa %s", async (_, margem, piso) => {
    expect(await codigoDoErro(() => novoGerador(pyx, margem, piso))).toBe(CHECK);
  });

  it("aceita margem 30 e piso 3; mesmo CNPJ em duas empresas é aceito, na mesma não", async () => {
    const documento = cnpj();
    await novoGerador(pyx, 30, 3, { cnpj: documento });
    await novoGerador(outra, 30, 3, { cnpj: documento });
    expect(await codigoDoErro(() => novoGerador(pyx, 30, 3, { cnpj: documento }))).toBe(UNICO);
  });
});

describe("usinas: restrições", () => {
  it("energia livre acima da geração prevista é recusada", async () => {
    const g = await novoGerador(pyx, 30, 3);
    expect(await codigoDoErro(() => insereUsina(b.sql, g.id, { prevista: 1000, livre: 1001 }))).toBe(CHECK);
    expect(await codigoDoErro(() => insereUsina(b.sql, g.id, { prevista: 1000, livre: 1000 }))).toBeUndefined();
  });

  it("capacidade zero, margem acima de 100 e piso acima da margem própria são recusados", async () => {
    const g = await novoGerador(pyx, 30, 3);
    expect(
      await codigoDoErro(() =>
        b.sql.query(
          `insert into usinas (empresa_id, gerador_id, nome, distribuidora_id, uf, capacidade_kwp, geracao_prevista_kwh_mes, energia_livre_kwh_mes)
           values ($1, $2, 'U', $3, 'PE', 0, 10, 5)`,
          [pyx, g.id, distribuidora],
        ),
      ),
    ).toBe(CHECK);
    expect(await codigoDoErro(() => insereUsina(b.sql, g.id, { margem: 101 }))).toBe(CHECK);
    expect(await codigoDoErro(() => insereUsina(b.sql, g.id, { margem: 10, piso: 11 }))).toBe(CHECK);
  });

  it("usina que herda a margem do gerador 30/3: piso 31 é recusado, piso 5 é aceito", async () => {
    const g = await novoGerador(pyx, 30, 3);
    expect(await codigoDoErro(() => insereUsina(b.sql, g.id, { piso: 31 }))).toBe(CHECK);
    expect(await codigoDoErro(() => insereUsina(b.sql, g.id, { piso: 5 }))).toBeUndefined();
  });

  it("usina com margem própria menor que o piso padrão do gerador é recusada", async () => {
    const g = await novoGerador(pyx, 30, 3);
    expect(await codigoDoErro(() => insereUsina(b.sql, g.id, { margem: 2 }))).toBe(CHECK);
  });

  it("alterar a usina também confere a margem efetiva", async () => {
    const g = await novoGerador(pyx, 30, 3);
    const u = (await insereUsina(b.sql, g.id)).rows[0];
    expect(await codigoDoErro(() => b.sql.query("update usinas set piso_spread = 31 where id = $1", [u.id]))).toBe(CHECK);
    expect(await codigoDoErro(() => b.sql.query("update usinas set piso_spread = 6 where id = $1", [u.id]))).toBeUndefined();
  });
});

describe("geradores: alteração confere as usinas", () => {
  it("gerador 30/3 com usina de piso 20: margem 15 é recusada, 25 é aceita", async () => {
    const g = await novoGerador(pyx, 30, 3);
    await insereUsina(b.sql, g.id, { piso: 20 });
    expect(await codigoDoErro(() => b.sql.query("update geradores set margem_padrao = 15 where id = $1", [g.id]))).toBe(CHECK);
    expect(await codigoDoErro(() => b.sql.query("update geradores set margem_padrao = 25 where id = $1", [g.id]))).toBeUndefined();
  });

  it("gerador 30/3 com usina de margem máxima 10: piso padrão 12 é recusado", async () => {
    const g = await novoGerador(pyx, 30, 3);
    await insereUsina(b.sql, g.id, { margem: 10 });
    expect(await codigoDoErro(() => b.sql.query("update geradores set piso_spread_padrao = 12 where id = $1", [g.id]))).toBe(CHECK);
    expect(await codigoDoErro(() => b.sql.query("update geradores set piso_spread_padrao = 8 where id = $1", [g.id]))).toBeUndefined();
  });

  it("o gatilho funciona também com o administrador sob segurança por linha", async () => {
    const g = await novoGerador(pyx, 30, 3);
    const codigo = await comoApp(admin(), async (c) => {
      await insereUsina(c, g.id, { piso: 20 });
      await c.query("savepoint s");
      const erro = await codigoDoErro(() => c.query("update geradores set margem_padrao = 15 where id = $1", [g.id]));
      await c.query("rollback to savepoint s");
      const aceito = await c.query("update geradores set margem_padrao = 25 where id = $1", [g.id]);
      return [erro, aceito.rowCount];
    });
    expect(codigo).toEqual([CHECK, 1]);
  });
});

describe("teto da margem da usina (0008, decisão do dono)", () => {
  it("usina com margem igual à do gerador é aceita; menor também; sem margem própria (herda) também", async () => {
    const g = await novoGerador(pyx, 40, 3);
    expect(await codigoDoErro(() => insereUsina(b.sql, g.id, { margem: 40 }))).toBeUndefined();
    expect(await codigoDoErro(() => insereUsina(b.sql, g.id, { margem: 35 }))).toBeUndefined();
    expect(await codigoDoErro(() => insereUsina(b.sql, g.id))).toBeUndefined();
  });

  it("usina com margem acima da do gerador é recusada na inclusão e na alteração, com a regra na mensagem", async () => {
    const g = await novoGerador(pyx, 40, 3);
    let mensagem = "";
    expect(
      await codigoDoErro(async () => {
        try {
          await insereUsina(b.sql, g.id, { margem: 40.01 });
        } catch (e) {
          mensagem = (e as Error).message;
          throw e;
        }
      }),
    ).toBe(CHECK);
    expect(mensagem).toMatch(/margem própria da usina não pode passar da margem do gerador/);
    const u = (await insereUsina(b.sql, g.id, { margem: 30 })).rows[0];
    expect(await codigoDoErro(() => b.sql.query("update usinas set margem_maxima = 45 where id = $1", [u.id]))).toBe(CHECK);
    expect(await codigoDoErro(() => b.sql.query("update usinas set margem_maxima = 40 where id = $1", [u.id]))).toBeUndefined();
  });

  it("trocar a usina de gerador para um de margem menor que a dela é recusado", async () => {
    const alto = await novoGerador(pyx, 40, 3);
    const baixo = await novoGerador(pyx, 30, 3);
    const u = (await insereUsina(b.sql, alto.id, { margem: 40 })).rows[0];
    expect(await codigoDoErro(() => b.sql.query("update usinas set gerador_id = $2 where id = $1", [u.id, baixo.id]))).toBe(CHECK);
  });

  it("baixar a margem do gerador abaixo da margem própria de uma usina dele é recusado, com a regra na mensagem", async () => {
    const g = await novoGerador(pyx, 40, 3);
    await insereUsina(b.sql, g.id, { margem: 40 });
    await insereUsina(b.sql, g.id);
    let mensagem = "";
    expect(
      await codigoDoErro(async () => {
        try {
          await b.sql.query("update geradores set margem_padrao = 35 where id = $1", [g.id]);
        } catch (e) {
          mensagem = (e as Error).message;
          throw e;
        }
      }),
    ).toBe(CHECK);
    expect(mensagem).toMatch(/margem do gerador não pode ficar abaixo da margem própria de uma usina/);
  });

  it("baixar a margem do gerador para um valor ainda igual ou acima de todas as usinas dele é aceito", async () => {
    const g = await novoGerador(pyx, 40, 3);
    await insereUsina(b.sql, g.id, { margem: 30 });
    await insereUsina(b.sql, g.id, { margem: 25 });
    await insereUsina(b.sql, g.id);
    expect(await codigoDoErro(() => b.sql.query("update geradores set margem_padrao = 30 where id = $1", [g.id]))).toBeUndefined();
    expect(await codigoDoErro(() => b.sql.query("update geradores set margem_padrao = 29.99 where id = $1", [g.id]))).toBe(CHECK);
  });

  it("usina de outro gerador, com margem maior, não interfere", async () => {
    const baixo = await novoGerador(pyx, 30, 3);
    const alto = await novoGerador(pyx, 40, 3);
    await insereUsina(b.sql, alto.id, { margem: 40 });
    expect(await codigoDoErro(() => b.sql.query("update geradores set margem_padrao = 20 where id = $1", [baixo.id]))).toBeUndefined();
    expect(await codigoDoErro(() => insereUsina(b.sql, baixo.id, { margem: 20 }))).toBeUndefined();
  });

  it("as regras de piso continuam valendo junto com o teto", async () => {
    const g = await novoGerador(pyx, 40, 3);
    expect(await codigoDoErro(() => insereUsina(b.sql, g.id, { margem: 20, piso: 21 }))).toBe(CHECK);
    expect(await codigoDoErro(() => insereUsina(b.sql, g.id, { margem: 20, piso: 20 }))).toBeUndefined();
    expect(await codigoDoErro(() => insereUsina(b.sql, g.id, { piso: 41 }))).toBe(CHECK);
  });

  it("o gatilho vale também para o administrador sob segurança por linha", async () => {
    const g = await novoGerador(pyx, 40, 3);
    const resultado = await comoApp(admin(), async (c) => {
      await c.query("savepoint s");
      const acima = await codigoDoErro(() => insereUsina(c, g.id, { margem: 45 }));
      await c.query("rollback to savepoint s");
      const igual = await insereUsina(c, g.id, { margem: 40 });
      await c.query("savepoint t");
      const baixar = await codigoDoErro(() => c.query("update geradores set margem_padrao = 35 where id = $1", [g.id]));
      await c.query("rollback to savepoint t");
      return [acima, igual.rowCount, baixar];
    });
    expect(resultado).toEqual([CHECK, 1, CHECK]);
  });
});

describe("chaves compostas e unicidade", () => {
  it("usina com gerador de outra empresa viola a chave estrangeira", async () => {
    const gOutra = await novoGerador(outra, 30, 3);
    expect(await codigoDoErro(() => insereUsina(b.sql, gOutra.id, { empresa: pyx }))).toBe(CHAVE_ESTRANGEIRA);
  });

  it("unidade com cliente de outra empresa viola a chave estrangeira", async () => {
    const cliente = (await insereCliente(b.sql, outra, entidadeOutra)).rows[0];
    expect(await codigoDoErro(() => insereUnidade(b.sql, pyx, cliente.id, "u-cruzada"))).toBe(CHAVE_ESTRANGEIRA);
  });

  it("cliente com entidade faturadora de outra empresa viola a chave estrangeira", async () => {
    expect(await codigoDoErro(() => insereCliente(b.sql, pyx, entidadeOutra))).toBe(CHAVE_ESTRANGEIRA);
  });

  it("mesmo CPF em duas empresas é aceito; na mesma empresa, 23505", async () => {
    const documento = cpf();
    await insereCliente(b.sql, pyx, entidadePyx, { cpfCnpj: documento });
    await insereCliente(b.sql, outra, entidadeOutra, { cpfCnpj: documento });
    expect(await codigoDoErro(() => insereCliente(b.sql, pyx, entidadePyx, { cpfCnpj: documento }))).toBe(UNICO);
  });

  it("cpf_cnpj só aceita 11 ou 14 dígitos", async () => {
    for (const ruim of ["123", "123.456.789-01", "1234567890a", "123456789012"]) {
      expect(await codigoDoErro(() => insereCliente(b.sql, pyx, entidadePyx, { cpfCnpj: ruim })), ruim).toBe(CHECK);
    }
    expect(await codigoDoErro(() => insereCliente(b.sql, pyx, entidadePyx, { cpfCnpj: cnpj() }))).toBeUndefined();
  });

  it("um lead vira no máximo um cliente por empresa", async () => {
    const lead = (await um<{ id: number }>("insert into leads (empresa_id, name, phone) values ($1, 'Lead', $2) returning id", [pyx, `+5581${String(++sequencia).padStart(9, "0")}`])).id;
    await insereCliente(b.sql, pyx, entidadePyx, { lead });
    expect(await codigoDoErro(() => insereCliente(b.sql, pyx, entidadePyx, { lead }))).toBe(UNICO);
  });

  it("mesmo número de unidade na mesma distribuidora e empresa, 23505; em outra distribuidora, aceito", async () => {
    const cliente = (await insereCliente(b.sql, pyx, entidadePyx)).rows[0];
    await insereUnidade(b.sql, pyx, cliente.id, "u-repetida");
    expect(await codigoDoErro(() => insereUnidade(b.sql, pyx, cliente.id, "u-repetida"))).toBe(UNICO);
    const outraDist = (await um<{ id: number }>("select id from distribuidoras where nome = 'Cemig'")).id;
    expect(await codigoDoErro(() => insereUnidade(b.sql, pyx, cliente.id, "u-repetida", outraDist))).toBeUndefined();
  });

  it("apagar o lead ou o membro limpa só a referência; apagar o cliente leva as unidades", async () => {
    const lead = (await um<{ id: number }>("insert into leads (empresa_id, name, phone) values ($1, 'Lead', $2) returning id", [pyx, `+5581${String(++sequencia).padStart(9, "0")}`])).id;
    const u = (await um<{ id: number }>("insert into usuarios (clerk_user_id, email) values ('user_temp', 'temp@exemplo.test') returning id")).id;
    const mb = (await um<{ id: number }>("insert into membros (empresa_id, usuario_id, perfil) values ($1, $2, 'vendedor') returning id", [pyx, u])).id;
    const cliente = (await insereCliente(b.sql, pyx, entidadePyx, { lead, responsavel: mb })).rows[0];
    await insereUnidade(b.sql, pyx, cliente.id, "u-cascata");
    await b.sql.query("delete from leads where id = $1", [lead]);
    await b.sql.query("delete from membros where id = $1", [mb]);
    expect(await um("select empresa_id, lead_id, responsavel_membro_id from clientes where id = $1", [cliente.id])).toEqual({
      empresa_id: pyx,
      lead_id: null,
      responsavel_membro_id: null,
    });
    await b.sql.query("delete from clientes where id = $1", [cliente.id]);
    expect((await um<{ n: number }>("select count(*)::int n from unidades_consumidoras where cliente_id = $1", [cliente.id])).n).toBe(0);
  });

  it("não apaga gerador com usina nem entidade com cliente (RESTRICT)", async () => {
    const g = await novoGerador(pyx, 30, 3);
    await insereUsina(b.sql, g.id);
    expect(await codigoDoErro(() => b.sql.query("delete from geradores where id = $1", [g.id]))).toBe(CHAVE_ESTRANGEIRA);
    await insereCliente(b.sql, pyx, entidadePyx);
    expect(await codigoDoErro(() => b.sql.query("delete from entidades_faturadoras where id = $1", [entidadePyx]))).toBe(CHAVE_ESTRANGEIRA);
  });

  it("numeric volta como número no Drizzle", async () => {
    const g = await novoGerador(pyx, 30.5, 3.25);
    const [linha] = await drizzle(b.sql).select().from(geradoresTable).where(eq(geradoresTable.id, g.id));
    expect(linha.margemPadrao).toBe(30.5);
    expect(linha.pisoSpreadPadrao).toBe(3.25);
  });
});

describe("políticas por perfil", () => {
  let doVendedor: number;
  let deOutro: number;
  let unidadeDoVendedor: number;
  let unidadeDeOutro: number;

  beforeAll(async () => {
    doVendedor = (await insereCliente(b.sql, pyx, entidadePyx, { responsavel: vendedorPyx })).rows[0].id;
    deOutro = (await insereCliente(b.sql, pyx, entidadePyx, { responsavel: adminPyx })).rows[0].id;
    unidadeDoVendedor = (await insereUnidade(b.sql, pyx, doVendedor, "pol-vendedor")).rows[0].id;
    unidadeDeOutro = (await insereUnidade(b.sql, pyx, deOutro, "pol-outro")).rows[0].id;
    const g = await novoGerador(pyx, 30, 3);
    await insereUsina(b.sql, g.id);
  });

  const ids = async (c: pg.Client, tabela: string) =>
    (await c.query(`select id from ${tabela} order by id`)).rows.map((r) => r.id as number);

  it("vendedor lê só os clientes em que é responsável e as unidades deles", async () => {
    const r = await comoApp(vendedor(), async (c) => ({
      clientes: await ids(c, "clientes"),
      unidades: await ids(c, "unidades_consumidoras"),
    }));
    expect(r.clientes).toEqual([doVendedor]);
    expect(r.unidades).toEqual([unidadeDoVendedor]);
    expect(r.unidades).not.toContain(unidadeDeOutro);
  });

  it("vendedor não lê geradores, usinas nem entidades faturadoras, mas lê as distribuidoras", async () => {
    const r = await comoApp(vendedor(), async (c) => ({
      geradores: (await ids(c, "geradores")).length,
      usinas: (await ids(c, "usinas")).length,
      entidades: (await ids(c, "entidades_faturadoras")).length,
      distribuidoras: (await ids(c, "distribuidoras")).length,
    }));
    expect(r).toEqual({ geradores: 0, usinas: 0, entidades: 0, distribuidoras: 57 });
  });

  it("vendedor não grava em clientes, nem inclui, nem altera, nem apaga", async () => {
    await expect(comoApp(vendedor(), (c) => insereCliente(c, pyx, entidadePyx, { responsavel: vendedorPyx }))).rejects.toThrow(ERRO_POLITICA);
    const r = await comoApp(vendedor(), async (c) => [
      (await c.query("update clientes set nome = 'x' where id = $1", [doVendedor])).rowCount,
      (await c.query("delete from clientes where id = $1", [doVendedor])).rowCount,
    ]);
    expect(r).toEqual([0, 0]);
    await expect(comoApp(vendedor(), (c) => insereUnidade(c, pyx, doVendedor, "pol-nova"))).rejects.toThrow(ERRO_POLITICA);
  });

  it("administrador lê todos os clientes da empresa; sistema não lê clientes, geradores nem usinas", async () => {
    const adm = await comoApp(admin(), (c) => ids(c, "clientes"));
    expect(adm).toEqual(expect.arrayContaining([doVendedor, deOutro]));
    const sis = await comoApp({ empresa: pyx, perfil: "sistema" }, async (c) => ({
      clientes: await ids(c, "clientes"),
      unidades: await ids(c, "unidades_consumidoras"),
      geradores: (await ids(c, "geradores")).length,
      usinas: (await ids(c, "usinas")).length,
      entidades: (await ids(c, "entidades_faturadoras")).length,
      distribuidoras: (await ids(c, "distribuidoras")).length,
    }));
    expect(sis.clientes).toEqual([]);
    // A leitura de unidades depende de enxergar o cliente: sem clientes, sem unidades.
    expect(sis.unidades).toEqual([]);
    expect([sis.geradores, sis.usinas, sis.entidades]).toEqual([0, 0, 0]);
    expect(sis.distribuidoras).toBe(57);
    await expect(comoApp({ empresa: pyx, perfil: "sistema" }, (c) => insereCliente(c, pyx, entidadePyx))).rejects.toThrow(ERRO_POLITICA);
  });

  it("perfis gerador e cliente não leem nenhuma tabela nova, nem distribuidoras", async () => {
    for (const perfil of ["gerador", "cliente"]) {
      const r = await comoApp({ empresa: pyx, membro: vendedorPyx, perfil }, async (c) => {
        const contagens: Record<string, number> = {};
        for (const t of ["distribuidoras", "entidades_faturadoras", "geradores", "usinas", "clientes", "unidades_consumidoras"]) {
          contagens[t] = (await ids(c, t)).length;
        }
        return contagens;
      });
      expect(Object.values(r), perfil).toEqual([0, 0, 0, 0, 0, 0]);
    }
  });

  it("sem contexto a distribuidora não aparece e o app não grava no catálogo", async () => {
    expect((await comoApp({}, (c) => ids(c, "distribuidoras"))).length).toBe(0);
    await expect(
      comoApp(admin(), (c) => c.query("insert into distribuidoras (nome, uf) values ('Nova', 'PE')")),
    ).rejects.toThrow(/permission denied/);
    await expect(comoApp(admin(), (c) => c.query("update distribuidoras set nome = 'x'"))).rejects.toThrow(/permission denied/);
    await expect(comoApp(admin(), (c) => c.query("delete from distribuidoras"))).rejects.toThrow(/permission denied/);
  });

  it("a plataforma administra o catálogo de distribuidoras (com a sequência)", async () => {
    await b.sql.query("begin");
    try {
      await b.sql.query("set local role plataforma_pyx");
      const r = await b.sql.query("insert into distribuidoras (nome, uf) values ('Teste Plataforma', 'PE') returning id");
      await b.sql.query("update distribuidoras set nome = 'Teste Plataforma 2' where id = $1", [r.rows[0].id]);
      await b.sql.query("delete from distribuidoras where id = $1", [r.rows[0].id]);
      await expect(b.sql.query("select count(*) from clientes")).rejects.toThrow(/permission denied/);
    } finally {
      await b.sql.query("rollback");
    }
  });
});

describe("dados iniciais", () => {
  it("57 distribuidoras, em todas as 27 UFs", async () => {
    const total = await um<{ n: number; ufs: number }>("select count(*)::int n, count(distinct uf)::int ufs from distribuidoras");
    expect(total).toEqual({ n: 57, ufs: 27 });
  });

  it.each([
    ["AL", "Equatorial Alagoas"],
    ["BA", "Neoenergia Coelba"],
    ["CE", "Enel Ceará"],
    ["GO", "Equatorial Goiás"],
    ["PA", "Equatorial Pará"],
    ["PE", "Neoenergia Pernambuco"],
    ["PI", "Equatorial Piauí"],
    ["RN", "Neoenergia Cosern"],
  ])("existe %s %s", async (uf, nome) => {
    expect((await um<{ n: number }>("select count(*)::int n from distribuidoras where uf = $1 and nome = $2", [uf, nome])).n).toBe(1);
  });

  it("CPFL Santa Cruz aparece em SP, MG e PR", async () => {
    const r = await b.sql.query("select uf from distribuidoras where nome = 'CPFL Santa Cruz' order by uf");
    expect(r.rows.map((l) => l.uf)).toEqual(["MG", "PR", "SP"]);
  });

  it("a empresa PYX tem uma entidade própria com o nome dela", async () => {
    const r = await b.sql.query(
      `select e.nome, f.tipo from entidades_faturadoras f join empresas e on e.id = f.empresa_id
        where f.empresa_id = $1`,
      [pyx],
    );
    expect(r.rows).toEqual([{ nome: (await um<{ nome: string }>("select nome from empresas where id = $1", [pyx])).nome, tipo: "propria" }]);
  });
});

describe("concessões", () => {
  it("nada nas tabelas novas é concedido a PUBLIC e a plataforma só tem distribuidoras", async () => {
    const r = await b.sql.query(`
      select table_name, grantee from information_schema.role_table_grants
       where table_schema = 'public'
         and table_name in ('distribuidoras','entidades_faturadoras','geradores','usinas','clientes','unidades_consumidoras')
         and (grantee = 'PUBLIC' or (grantee = 'plataforma_pyx' and table_name <> 'distribuidoras'))`);
    expect(r.rows).toEqual([]);
    const f = await b.sql.query(
      `select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
        where p.proname = 'confere_margem_efetiva' and a.grantee = 0`,
    );
    expect(f.rows).toEqual([]);
  });
});
