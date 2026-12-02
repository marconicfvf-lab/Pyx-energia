import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { conectar, criarBancoDeTeste, urlDeAdministracao } from "@workspace/db/teste";
import {
  LIMITES_DO_USUARIO_DA_API,
  NOME_PADRAO_DO_USUARIO_DA_API,
  sqlDoUsuarioDaApi,
} from "@workspace/db/usuario-da-api";
import {
  clerkFalso,
  criarUsuarioDaApi,
  iniciarBanco,
  vincularUsuario,
  type BancoDeTeste,
  type UsuarioDaApiDeTeste,
} from "./apoio";

type Linha = Record<string, any>;

const CONSENTIMENTO =
  "Autorizo a PYX Energia a tratar meus dados para contato comercial e simulação de economia, conforme a LGPD.";

const corpoDeLead = {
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
};

const conectarComo = conectar;

describe("sqlDoUsuarioDaApi: nomes e senhas", () => {
  let banco: BancoDeTeste;
  const criados: string[] = [];

  beforeAll(async () => {
    banco = await criarBancoDeTeste();
  });

  afterAll(async () => {
    await banco.destruir();
    const adm = await conectar(urlDeAdministracao().toString());
    try {
      for (const nome of criados) await adm.query(`drop role if exists ${identificador(nome)}`);
    } finally {
      await adm.end();
    }
  });

  const identificador = (nome: string) => `"${nome.replace(/"/g, '""')}"`;

  it("cria o papel com nome e senha que têm aspas, barras e cifrão, e a senha autentica", async () => {
    const casos = [
      { nome: `pyx_api_q1_${Date.now()}"x`, senha: `s'enha"com\\barra$$e'';--` },
      { nome: `Pyx Api q2 ${Date.now()}'y\\z`, senha: "\\'\\\\E'x'" },
      { nome: `pyx_api_q3_${Date.now()}`, senha: "ação ✓ 日本" },
    ];
    for (const { nome, senha } of casos) {
      criados.push(nome);
      const dono = await conectar(banco.url);
      try {
        await dono.query(sqlDoUsuarioDaApi(nome, senha));
      } finally {
        await dono.end();
      }
      const url = new URL(banco.url);
      url.username = nome;
      url.password = senha;
      const c = await conectarComo(url.toString());
      try {
        const { rows } = await c.query("select current_user as u");
        expect(rows[0].u).toBe(nome);
      } finally {
        await c.end();
      }
    }
  });

  it("recusa nome ou senha inválidos sem repetir a senha na mensagem", () => {
    const senha = "uma-senha-que-nao-pode-vazar";
    for (const [nome, s] of [
      ["", senha],
      ["  ", senha],
      ["a\0b", senha],
      ["x".repeat(64), senha],
      ["pyx_api", ""],
      ["pyx_api", "a\0b"],
    ] as const) {
      let mensagem = "";
      try {
        sqlDoUsuarioDaApi(nome, s);
      } catch (erro) {
        mensagem = erro instanceof Error ? erro.message : String(erro);
      }
      expect({ nome, mensagem }).toEqual({ nome, mensagem: expect.stringMatching(/\S/) });
      expect(mensagem).not.toContain(senha);
    }
  });

  it("não escreve a senha em nenhum lugar além da cláusula de criação", () => {
    const texto = sqlDoUsuarioDaApi("pyx_api", "SENHA-UNICA-123");
    expect(texto.match(/SENHA-UNICA-123/g)).toHaveLength(1);
    expect(texto).not.toMatch(/^\\/m);
  });

  it("a linha de comando lê a senha só do ambiente e escreve o mesmo SQL", () => {
    const pacote = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../lib/db");
    const rodar = (env: Record<string, string>, ...args: string[]) =>
      spawnSync(path.join(pacote, "node_modules/.bin/tsx"), ["./scripts/usuario-da-api.ts", ...args], {
        cwd: pacote,
        env: { ...process.env, PYX_API_SENHA: "", ...env },
        encoding: "utf8",
      });

    const com = rodar({ PYX_API_SENHA: "SENHA-DO-TESTE-CLI" }, "pyx_api_cli");
    expect(com.status).toBe(0);
    expect(com.stdout).toBe(sqlDoUsuarioDaApi("pyx_api_cli", "SENHA-DO-TESTE-CLI"));
    expect(rodar({ PYX_API_SENHA: "SENHA-DO-TESTE-CLI" }).stdout).toContain('create role "pyx_api" ');

    const sem = rodar({});
    expect(sem.status).not.toBe(0);
    expect(sem.stdout).toBe("");
    expect(sem.stderr).toMatch(/PYX_API_SENHA/);
  });

  it("os valores padrão são os documentados", () => {
    expect(NOME_PADRAO_DO_USUARIO_DA_API).toBe("pyx_api");
    expect(LIMITES_DO_USUARIO_DA_API).toEqual({
      statement_timeout: "30s",
      lock_timeout: "5s",
      idle_in_transaction_session_timeout: "30s",
    });
  });
});

describe("a API conectada como o papel criado pelo script (não é dono das tabelas)", () => {
  let banco: BancoDeTeste;
  let papel: UsuarioDaApiDeTeste;
  let admin: ReturnType<typeof request.agent>;
  let anonimo: ReturnType<typeof request.agent>;
  let superAgente: ReturnType<typeof request.agent>;
  let encerrarConexoes: () => Promise<void>;
  let esquemaAplicado: () => Promise<boolean>;

  async function consultar(sql: string, valores: unknown[] = []): Promise<Linha[]> {
    return (await banco.sql.query(sql, valores)).rows;
  }

  beforeAll(async () => {
    banco = await iniciarBanco({
      EMPRESA_PADRAO_SLUG: "pyx",
      SUPER_ADMIN_EMAILS: "superteste@exemplo.test",
    });
    const [{ id: empresaId }] = await consultar("select id from empresas where slug = 'pyx'");
    await vincularUsuario(banco, "admin_pyx", empresaId, "administrador");
    papel = await criarUsuarioDaApi(banco);
    // A API passa a ser outro papel: nada do que vem abaixo roda como dono das tabelas.
    process.env.DATABASE_URL = papel.url;

    const bd = await import("@workspace/db");
    encerrarConexoes = bd.encerrarConexoes;
    esquemaAplicado = bd.esquemaAplicado;
    const { criarApp } = await import("../src/app");
    const clerk = clerkFalso();
    const como = (id: string | null) => request.agent(criarApp({ autenticar: () => id, clerk }));
    admin = como("admin_pyx");
    anonimo = como(null);
    superAgente = como("superteste");
  });

  afterAll(async () => {
    await encerrarConexoes?.();
    await banco?.destruir();
    await papel?.remover();
  });

  it("a conexão da API não é a do dono das tabelas", async () => {
    const [{ dono }] = await consultar(
      "select pg_get_userbyid(relowner) as dono from pg_class where oid = 'public.leads'::regclass",
    );
    expect(dono).not.toBe(papel.nome);
    const c = await conectarComo(papel.url);
    try {
      const { rows } = await c.query("select current_user as u");
      expect(rows[0].u).toBe(papel.nome);
    } finally {
      await c.end();
    }
  });

  it("a conferência de esquema passa: migração registrada e os dois papéis assumíveis", async () => {
    expect(await esquemaAplicado()).toBe(true);
  });

  it("GET /api/eu", async () => {
    const res = await admin.get("/api/eu");
    expect(res.status).toBe(200);
    expect(res.body.empresaAtiva).toMatchObject({ slug: "pyx", perfil: "administrador" });
    expect(res.body.usuario.email).toBe("adminpyx@exemplo.test");
  });

  it("porta de usuário: leitura e gravação", async () => {
    const gravou = await admin
      .post("/api/leads/cadastrar")
      .send({ name: "Cadastro Manual", phone: "(81) 99000-0041", origem: "site" });
    expect(gravou.status).toBe(201);
    const leu = await admin.get("/api/leads");
    expect(leu.status).toBe(200);
    expect((leu.body as Linha[]).map((l) => l.name)).toContain("Cadastro Manual");
  });

  it("porta de sistema: o formulário público grava o lead da empresa padrão", async () => {
    const res = await anonimo.post("/api/leads").send(corpoDeLead);
    expect(res.status).toBe(201);
    const linhas = await consultar("select empresa_id from leads where id = $1", [res.body.id]);
    const [{ id }] = await consultar("select id from empresas where slug = 'pyx'");
    expect(linhas[0].empresa_id).toBe(id);
  });

  it("porta de plataforma: leitura e gravação", async () => {
    const lista = await superAgente.get("/api/plataforma/planos");
    expect(lista.status).toBe(200);
    const criado = await superAgente
      .post("/api/plataforma/planos")
      .send({ nome: "Plano da homologação", limiteUsuarios: 3, limiteClientes: null });
    expect(criado.status).toBe(201);
  });

  it("manifesto público", async () => {
    const res = await anonimo.get("/api/manifesto").query({ empresa: "pyx" });
    expect(res.status).toBe(200);
    expect(res.body.name).toBe("PYX Energia");
  });

  it("o papel não lê nem grava tabela nenhuma sem assumir um dos dois papéis, só lê migracoes_aplicadas", async () => {
    const tabelas = (
      await consultar("select tablename from pg_tables where schemaname = 'public' order by 1")
    ).map((t) => t.tablename as string);
    expect(tabelas).toContain("leads");
    const c = await conectarComo(papel.url);
    const codigo = async (sql: string): Promise<string> => {
      try {
        await c.query(sql);
        return "permitido";
      } catch (erro) {
        return (erro as { code?: string }).code ?? "outro";
      }
    };
    try {
      for (const tabela of tabelas) {
        const t = `public."${tabela}"`;
        if (tabela === "migracoes_aplicadas") {
          expect(await codigo(`select count(*) from ${t}`)).toBe("permitido");
          for (const escrita of [
            `insert into ${t} (tag) values ('x')`,
            `update ${t} set tag = tag`,
            `delete from ${t}`,
          ]) {
            expect({ escrita, codigo: await codigo(escrita) }).toEqual({ escrita, codigo: "42501" });
          }
          continue;
        }
        for (const comando of [
          `select * from ${t} limit 1`,
          `insert into ${t} default values`,
          `update ${t} set id = id`,
          `delete from ${t}`,
        ]) {
          expect({ comando, codigo: await codigo(comando) }).toEqual({ comando, codigo: "42501" });
        }
      }
      expect(await codigo("create table public.criada_pelo_papel (id int)")).toBe("42501");
    } finally {
      await c.end();
    }
  });

  it("o papel só assume app_pyx e plataforma_pyx, sem herdar nada deles", async () => {
    const [papelNoBanco] = await consultar(
      `select rolcanlogin, rolsuper, rolcreatedb, rolcreaterole, rolinherit, rolreplication,
              rolbypassrls, rolconfig
         from pg_roles where rolname = $1`,
      [papel.nome],
    );
    expect(papelNoBanco).toMatchObject({
      rolcanlogin: true,
      rolsuper: false,
      rolcreatedb: false,
      rolcreaterole: false,
      rolinherit: false,
      rolreplication: false,
      rolbypassrls: false,
    });
    const membros = await consultar(
      `select r.rolname, m.set_option, m.inherit_option
         from pg_auth_members m join pg_roles r on r.oid = m.roleid
         join pg_roles u on u.oid = m.member
        where u.rolname = $1 order by 1`,
      [papel.nome],
    );
    expect(membros).toEqual([
      { rolname: "app_pyx", set_option: true, inherit_option: false },
      { rolname: "plataforma_pyx", set_option: true, inherit_option: false },
    ]);
    const c = await conectarComo(papel.url);
    try {
      await c.query("begin");
      await c.query("set local role app_pyx");
      await c.query("rollback");
      await c.query("begin");
      await expect(c.query("set local role pyx_dono_teste")).rejects.toThrow();
      await c.query("rollback");
      await c.query("begin");
      await expect(c.query("set local role postgres")).rejects.toThrow();
      await c.query("rollback");
    } finally {
      await c.end();
    }
  });

  it("os três limites de tempo valem na conexão do papel", async () => {
    const c = await conectarComo(papel.url);
    try {
      for (const [nome, valor] of Object.entries(LIMITES_DO_USUARIO_DA_API)) {
        const { rows } = await c.query(`show ${nome}`);
        expect({ nome, valor: rows[0][nome] }).toEqual({ nome, valor });
      }
    } finally {
      await c.end();
    }
  });
});
