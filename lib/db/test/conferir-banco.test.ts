import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { afterEach, describe, expect, it } from "vitest";
import {
  abrirSomenteLeitura,
  conferirBanco,
  formatarRelatorio,
  type OpcoesConferencia,
  type RelatorioConferencia,
} from "../src/conferir-banco";
import { criarBancoDeTeste, criarBancoVazio, urlDeAdministracao, type BancoDeTeste } from "./banco";
import { criarBancoAntigo, fotografiaDoBanco, PEDACOS_SENSIVEIS, VALORES_SENSIVEIS } from "./banco-antigo";

const PASTA_DO_PACOTE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const bancos: BancoDeTeste[] = [];
const papeis: string[] = [];

afterEach(async () => {
  await Promise.all(bancos.splice(0).map((b) => b.destruir()));
  const adm = new pg.Client({ connectionString: urlDeAdministracao().toString() });
  await adm.connect();
  try {
    for (const p of papeis.splice(0)) await adm.query(`drop role if exists ${p}`);
  } finally {
    await adm.end();
  }
});

async function antigo() {
  const b = await criarBancoAntigo();
  bancos.push(b);
  return b;
}

async function vazio() {
  const b = await criarBancoVazio();
  bancos.push(b);
  return b;
}

async function conferir(
  url: string,
  extra: Partial<OpcoesConferencia> = {},
): Promise<RelatorioConferencia> {
  const referencia = await vazio();
  return conferirBanco({ url, referenciaUrl: referencia.url, ...extra });
}

function falhas(r: RelatorioConferencia): string[] {
  return r.condicoes.filter((c) => !c.ok).map((c) => c.id);
}

function mensagemDe(r: RelatorioConferencia, id: string): string {
  return r.condicoes.find((c) => c.id === id)?.mensagem ?? "";
}

function semDadosSensiveis(texto: string) {
  for (const valor of [...VALORES_SENSIVEIS, ...PEDACOS_SENSIVEIS]) {
    expect(texto, `a saída contém "${valor}"`).not.toContain(valor);
  }
}

async function criarPapel(extra: string): Promise<string> {
  const nome = `pyx_teste_p_${randomBytes(4).toString("hex")}`;
  const adm = new pg.Client({ connectionString: urlDeAdministracao().toString() });
  await adm.connect();
  try {
    await adm.query(`create role ${nome} ${extra}`);
  } finally {
    await adm.end();
  }
  papeis.push(nome);
  return nome;
}

describe("conferirBanco: banco no formato de 0000_base", () => {
  it("passa, compara com a base e não cria nada no destino", async () => {
    const b = await antigo();
    const antes = await fotografiaDoBanco(b);
    const r = await conferir(b.url);
    expect(r.passou).toBe(true);
    expect(r.condicoes.map((c) => [c.id, c.ok])).toEqual([
      ["versao", true],
      ["dono", true],
      ["createrole", true],
      ["papeis", true],
      ["estrutura", true],
    ]);
    expect(r.diferencas).toEqual([]);
    expect(r.tagDeReferencia).toBe("0000_base");
    expect(await fotografiaDoBanco(b)).toEqual(antes);
  });

  it("resume tabelas e linhas, e as etapas e origens conhecidas, sem valores de linhas", async () => {
    const b = await antigo();
    const r = await conferir(b.url);
    expect(r.resumo.tabelas).toContainEqual({ nome: "leads", linhas: 3 });
    expect(r.resumo.tabelas).toContainEqual({ nome: "messages", linhas: 1 });
    expect(r.resumo.etapas).toEqual(
      expect.arrayContaining([
        { valor: "novo", leads: 1 },
        { valor: "proposta", leads: 1 },
        { valor: "ganho", leads: 1 },
      ]),
    );
    expect(r.resumo.origens.conhecidas).toEqual(
      expect.arrayContaining([
        { valor: "calculator", leads: 1 },
        { valor: "chat-site", leads: 1 },
      ]),
    );
    expect(r.resumo.origens.foraDaLista).toEqual({ valoresDistintos: 1, leads: 1 });
    expect(r.resumo.etapas.every((e) => e.valor !== null)).toBe(true);
    expect(JSON.stringify(r)).not.toContain("origem-secreta");
  });
});

describe("conferirBanco: cada condição falhando sozinha", () => {
  it("versão do PostgreSQL abaixo do mínimo", async () => {
    const b = await antigo();
    const r = await conferir(b.url, { versaoMinima: 990000 });
    expect(falhas(r)).toEqual(["versao"]);
    expect(r.passou).toBe(false);
    expect(mensagemDe(r, "versao")).toMatch(/PostgreSQL/);
    expect(mensagemDe(r, "versao")).toMatch(/99/);
  });

  it("o usuário da conexão não é dono de leads", async () => {
    const b = await antigo();
    const r = await conferir(b.urlSuperusuario);
    expect(falhas(r)).toEqual(["dono"]);
    expect(mensagemDe(r, "dono")).toMatch(/leads/);
    expect(mensagemDe(r, "dono")).toMatch(/dono/i);
  });

  it("a tabela leads não existe", async () => {
    const b = await antigo();
    await b.sql.query("drop table leads cascade");
    const r = await conferir(b.url);
    expect(falhas(r)).toContain("dono");
    expect(mensagemDe(r, "dono")).toMatch(/leads não existe/);
  });

  it("o usuário é dono de leads mas não tem CREATEROLE", async () => {
    const b = await antigo();
    const papel = await criarPapel("login nocreaterole nosuperuser");
    for (const t of (await b.sql.query("select tablename from pg_tables where schemaname = 'public'")).rows) {
      await b.sql.query(`alter table public."${t.tablename}" owner to ${papel}`);
    }
    const url = new URL(b.url);
    url.username = papel;
    const r = await conferir(url.toString());
    expect(falhas(r)).toEqual(["createrole"]);
    expect(mensagemDe(r, "createrole")).toMatch(/CREATEROLE/);
  });

  it("um papel de acesso já existe com privilégio de login", async () => {
    const b = await antigo();
    const papel = await criarPapel("login");
    const r = await conferir(b.url, { papeisDeAcesso: [papel] });
    expect(falhas(r)).toEqual(["papeis"]);
    expect(mensagemDe(r, "papeis")).toContain(papel);
    expect(mensagemDe(r, "papeis")).toMatch(/login/i);
  });

  it("um papel de acesso já existe como membro de outro papel", async () => {
    const b = await antigo();
    const outro = await criarPapel("nologin");
    const papel = await criarPapel("nologin");
    const adm = new pg.Client({ connectionString: urlDeAdministracao().toString() });
    await adm.connect();
    try {
      await adm.query(`grant ${outro} to ${papel}`);
    } finally {
      await adm.end();
    }
    const r = await conferir(b.url, { papeisDeAcesso: [papel] });
    expect(falhas(r)).toEqual(["papeis"]);
    expect(mensagemDe(r, "papeis")).toMatch(/membro/i);
  });

  it("papéis existentes sem privilégio nenhum não são problema", async () => {
    const b = await antigo();
    const papel = await criarPapel("nologin");
    const r = await conferir(b.url, { papeisDeAcesso: [papel] });
    expect(falhas(r)).toEqual([]);
  });

  it("o lead de teste pedido não existe", async () => {
    const b = await antigo();
    const r = await conferir(b.url, { leadDeTeste: "Lead de Teste Publicacao" });
    expect(falhas(r)).toEqual(["lead-de-teste"]);
    expect(mensagemDe(r, "lead-de-teste")).toMatch(/não encontrado/i);
  });

  it("o lead de teste existe, criado agora: passa", async () => {
    const b = await antigo();
    await b.sql.query("insert into leads (name, phone) values ('Lead de Teste Publicacao', '+5581900001111')");
    const r = await conferir(b.url, { leadDeTeste: "Lead de Teste Publicacao" });
    expect(r.passou).toBe(true);
    expect(r.condicoes.map((c) => c.id)).toContain("lead-de-teste");
    expect(mensagemDe(r, "lead-de-teste")).toMatch(/encontrado/i);
  });

  it("o lead de teste existe mas foi criado há mais de 24 horas", async () => {
    const b = await antigo();
    await b.sql.query(
      "insert into leads (name, phone, created_at) values ('Lead de Teste Publicacao', '+5581900001111', now() - interval '25 hours')",
    );
    const r = await conferir(b.url, { leadDeTeste: "Lead de Teste Publicacao" });
    expect(falhas(r)).toEqual(["lead-de-teste"]);
  });

  it("sem --lead-de-teste a condição não aparece", async () => {
    const b = await antigo();
    const r = await conferir(b.url);
    expect(r.condicoes.map((c) => c.id)).not.toContain("lead-de-teste");
  });

  it("as condições que falham são todas relatadas numa execução só", async () => {
    const b = await antigo();
    await b.sql.query("alter table leads add column coluna_a_mais text");
    const r = await conferir(b.urlSuperusuario, { versaoMinima: 990000, leadDeTeste: "Nao Existe" });
    expect(falhas(r).sort()).toEqual(["dono", "estrutura", "lead-de-teste", "versao"]);
  });
});

describe("conferirBanco: estrutura", () => {
  it("lista as diferenças por tabela e coluna, com o que falta, o que sobra e o que mudou", async () => {
    const b = await antigo();
    await b.sql.query("alter table leads add column coluna_a_mais text");
    await b.sql.query("alter table leads drop column notes");
    await b.sql.query("alter table leads alter column company type varchar(40)");
    await b.sql.query("create table tabela_a_mais (id int)");
    await b.sql.query("drop table opt_outs");
    await b.sql.query("create index leads_extra_idx on leads (city)");

    const r = await conferir(b.url);
    expect(falhas(r)).toEqual(["estrutura"]);
    expect(r.diferencas).toEqual(
      expect.arrayContaining([
        { tipo: "coluna", objeto: "leads.coluna_a_mais", situacao: "a mais no destino" },
        { tipo: "coluna", objeto: "leads.notes", situacao: "faltando no destino" },
        { tipo: "coluna", objeto: "leads.company", situacao: "definição diferente" },
        { tipo: "tabela", objeto: "tabela_a_mais", situacao: "a mais no destino" },
        { tipo: "tabela", objeto: "opt_outs", situacao: "faltando no destino" },
        { tipo: "índice", objeto: "leads.leads_extra_idx", situacao: "a mais no destino" },
      ]),
    );
    // As colunas e restrições de uma tabela que falta ou sobra não repetem a tabela.
    expect(r.diferencas.filter((d) => d.objeto.startsWith("opt_outs."))).toEqual([]);
    expect(r.diferencas.filter((d) => d.objeto.startsWith("tabela_a_mais."))).toEqual([]);

    const texto = formatarRelatorio(r);
    expect(texto).toContain("leads.coluna_a_mais");
    expect(texto).toContain("leads.notes");
    expect(texto).toContain("opt_outs");
    semDadosSensiveis(texto);
  });

  it("segurança por linha já ligada (não forçada) no destino é aceita: a migração liga de qualquer forma", async () => {
    const b = await antigo();
    for (const t of ["leads", "conversations", "messages"]) {
      await b.sql.query(`alter table ${t} enable row level security`);
    }

    const r = await conferir(b.url);
    expect(falhas(r)).toEqual([]);
    expect(r.passou).toBe(true);
    expect(r.diferencas).toEqual([]);
    expect(r.diferencasAceitas).toEqual([
      { tipo: "segurança por linha", objeto: "conversations", situacao: "ligada no destino, não forçada" },
      { tipo: "segurança por linha", objeto: "leads", situacao: "ligada no destino, não forçada" },
      { tipo: "segurança por linha", objeto: "messages", situacao: "ligada no destino, não forçada" },
    ]);
    expect(mensagemDe(r, "estrutura")).toMatch(/3 diferença\(s\) aceita\(s\)/);

    const texto = formatarRelatorio(r);
    expect(texto).toMatch(/Diferenças aceitas/);
    expect(texto).toContain("segurança por linha leads: ligada no destino, não forçada");
    expect(texto).toMatch(/APROVADO/);
    semDadosSensiveis(texto);
  });

  it("segurança por linha FORÇADA no destino não é aceita", async () => {
    const b = await antigo();
    await b.sql.query("alter table leads enable row level security");
    await b.sql.query("alter table leads force row level security");

    const r = await conferir(b.url);
    expect(falhas(r)).toEqual(["estrutura"]);
    expect(r.diferencas).toEqual([
      { tipo: "segurança por linha", objeto: "leads", situacao: "definição diferente" },
    ]);
    expect(r.diferencasAceitas).toEqual([]);
  });

  it("uma diferença aceita não esconde as outras", async () => {
    const b = await antigo();
    await b.sql.query("alter table leads enable row level security");
    await b.sql.query("alter table leads add column coluna_a_mais text");

    const r = await conferir(b.url);
    expect(falhas(r)).toEqual(["estrutura"]);
    expect(r.diferencas).toEqual([{ tipo: "coluna", objeto: "leads.coluna_a_mais", situacao: "a mais no destino" }]);
    expect(r.diferencasAceitas).toHaveLength(1);
  });

  it("tabelas e sequências de outro sistema (prefixo radar_) são aceitas: a migração não toca nelas", async () => {
    const b = await antigo();
    await b.sql.query("create table radar_leads (id serial primary key, nome text)");
    await b.sql.query("create index radar_leads_nome_idx on radar_leads (nome)");
    await b.sql.query("create table radar_users (id uuid primary key)");
    await b.sql.query("alter table radar_users enable row level security");

    const r = await conferir(b.url);
    expect(falhas(r)).toEqual([]);
    expect(r.passou).toBe(true);
    expect(r.diferencas).toEqual([]);
    expect(r.diferencasAceitas).toEqual([
      { tipo: "tabela", objeto: "radar_leads", situacao: "a mais no destino, de outro sistema" },
      { tipo: "tabela", objeto: "radar_users", situacao: "a mais no destino, de outro sistema" },
      { tipo: "sequência", objeto: "radar_leads_id_seq", situacao: "a mais no destino, de outro sistema" },
    ]);
    expect(r.outrosSistemas).toEqual([
      { tabela: "radar_leads", segurancaPorLinha: false },
      { tabela: "radar_users", segurancaPorLinha: true },
    ]);

    const texto = formatarRelatorio(r);
    expect(texto).toContain("tabela radar_leads: a mais no destino, de outro sistema");
    expect(texto).toMatch(/radar_leads: segurança por linha desligada/);
    expect(texto).toMatch(/radar_users: segurança por linha ligada/);
    expect(texto).toMatch(/APROVADO/);
    semDadosSensiveis(texto);
  });

  it("uma tabela a mais que só parece de outro sistema continua reprovando", async () => {
    const b = await antigo();
    await b.sql.query("create table radarleads (id integer)");
    await b.sql.query("create table leads_radar_ (id integer)");

    const r = await conferir(b.url);
    expect(falhas(r)).toEqual(["estrutura"]);
    expect(r.diferencas).toEqual([
      { tipo: "tabela", objeto: "leads_radar_", situacao: "a mais no destino" },
      { tipo: "tabela", objeto: "radarleads", situacao: "a mais no destino" },
    ]);
    expect(r.outrosSistemas).toEqual([]);
  });

  it("enum com rótulo a mais, restrição e valor padrão diferentes", async () => {
    const b = await antigo();
    await b.sql.query("alter type lead_stage add value 'rotulo_novo'");
    await b.sql.query("alter table leads add constraint leads_extra_ck check (length(name) > 1)");
    await b.sql.query("alter table leads alter column source set default 'outro'");
    const r = await conferir(b.url);
    expect(r.diferencas).toEqual(
      expect.arrayContaining([
        { tipo: "enum", objeto: "lead_stage", situacao: "definição diferente" },
        { tipo: "restrição", objeto: "leads.leads_extra_ck", situacao: "a mais no destino" },
        { tipo: "coluna", objeto: "leads.source", situacao: "definição diferente" },
      ]),
    );
  });

  it("ignora a tabela migracoes_aplicadas e esquemas copia_*", async () => {
    const b = await antigo();
    await b.sql.query("create schema copia_20260101");
    await b.sql.query("create table copia_20260101.leads as table public.leads");
    await b.sql.query("create table public.migracoes_aplicadas (tag text primary key, aplicada_em timestamptz not null default now())");
    await b.sql.query("insert into public.migracoes_aplicadas (tag) values ('0000_base')");
    await b.sql.query("alter table public.migracoes_aplicadas owner to pyx_dono_teste");
    const r = await conferir(b.url);
    expect(r.passou).toBe(true);
    expect(r.diferencas).toEqual([]);
  });

  it("banco migrado até a 0003 passa, comparado com a referência até a mesma tag", async () => {
    const b = await criarBancoDeTeste({ ate: "0003_empresa_nas_tabelas_de_negocio" });
    bancos.push(b);
    const r = await conferir(b.url);
    expect(r.passou).toBe(true);
    expect(r.tagDeReferencia).toBe("0003_empresa_nas_tabelas_de_negocio");
    expect(r.diferencas).toEqual([]);
  });

  it("banco além da base não tem a condição dos papéis verificada (eles existem de propósito)", async () => {
    const b = await criarBancoDeTeste({ ate: "0003_empresa_nas_tabelas_de_negocio" });
    bancos.push(b);
    const papel = await criarPapel("login");
    const r = await conferir(b.url, { papeisDeAcesso: [papel] });
    expect(r.passou).toBe(true);
    expect(r.condicoes.map((c) => c.id)).not.toContain("papeis");
  });

  it("banco além da base com uma diferença: lista a diferença", async () => {
    const b = await criarBancoDeTeste({ ate: "0003_empresa_nas_tabelas_de_negocio" });
    bancos.push(b);
    await b.sql.query("alter table leads drop column notes");
    const r = await conferir(b.url);
    expect(falhas(r)).toEqual(["estrutura"]);
    expect(r.diferencas).toContainEqual({ tipo: "coluna", objeto: "leads.notes", situacao: "faltando no destino" });
  });

  it("banco com tag que a pasta de migrações não conhece: falha dizendo quantas, sem imprimi-las", async () => {
    const b = await criarBancoDeTeste({ ate: "0000_base" });
    bancos.push(b);
    await b.sql.query("insert into migracoes_aplicadas (tag) values ('9999_tag_secreta_do_futuro')");
    const r = await conferir(b.url);
    expect(falhas(r)).toEqual(["estrutura"]);
    expect(mensagemDe(r, "estrutura")).toMatch(/1 /);
    expect(formatarRelatorio(r)).not.toContain("9999_tag_secreta_do_futuro");
  });
});

describe("conferirBanco: o destino nunca é escrito", () => {
  it("uma gravação pela conexão aberta pela ferramenta é impossível", async () => {
    const b = await antigo();
    const c = await abrirSomenteLeitura(b.url);
    try {
      await expect(c.query("insert into public.leads (name, phone) values ('x', '+5581900009999')")).rejects.toMatchObject({
        code: "25006",
      });
      await c.query("rollback");
      await c.query("begin transaction read only");
      await expect(c.query("create table public.nao_deve_existir (id int)")).rejects.toMatchObject({ code: "25006" });
    } finally {
      await c.end();
    }
    const r = await b.sql.query("select count(*)::int n from leads");
    expect(r.rows[0].n).toBe(3);
  });

  it("depois de uma conferência completa, catálogo e contagens do destino são os mesmos", async () => {
    const b = await antigo();
    const antes = await fotografiaDoBanco(b);
    await conferir(b.url, { leadDeTeste: "Nao Existe" });
    await conferir(b.url);
    expect(await fotografiaDoBanco(b)).toEqual(antes);
    const tabela = await b.sql.query("select to_regclass('public.migracoes_aplicadas') t");
    expect(tabela.rows[0].t).toBeNull();
  });

  it("recusa a referência igual ao destino, sem tocar nele", async () => {
    const b = await antigo();
    const antes = await fotografiaDoBanco(b);
    await expect(conferirBanco({ url: b.url, referenciaUrl: b.url })).rejects.toThrow(/mesmo banco/i);
    expect(await fotografiaDoBanco(b)).toEqual(antes);
  });

  it("recusa uma referência que não está vazia", async () => {
    const b = await antigo();
    const ref = await criarBancoDeTeste({ ate: "0000_base" });
    bancos.push(ref);
    await expect(conferirBanco({ url: b.url, referenciaUrl: ref.url })).rejects.toThrow(/vazi/i);
  });
});

describe("conferirBanco: a saída não tem dados de linhas", () => {
  it("o relatório inteiro, passando ou falhando, não traz telefone, nome, e-mail nem documento", async () => {
    const b = await antigo();
    await b.sql.query("alter table leads add column coluna_a_mais text");
    const r = await conferir(b.url, { leadDeTeste: "Lead de Teste Publicacao" });
    const texto = formatarRelatorio(r) + JSON.stringify(r);
    semDadosSensiveis(texto);
    expect(texto).toContain("leads");
    expect(texto).toContain("proposta");
    expect(texto).toMatch(/fora da lista: 1 valores distintos, 1 linhas/);
  });
});

describe("conferir-banco (linha de comando)", () => {
  const tsx = path.join(PASTA_DO_PACOTE, "node_modules/.bin/tsx");

  function rodarCli(env: Record<string, string>, args: string[] = []) {
    return new Promise<{ codigo: number | null; tudo: string }>((resolve, reject) => {
      const filho = spawn(tsx, ["./scripts/conferir-banco.ts", ...args], {
        cwd: PASTA_DO_PACOTE,
        env: { ...process.env, ...env },
        stdio: ["ignore", "pipe", "pipe"],
      });
      let tudo = "";
      filho.stdout.on("data", (d) => (tudo += d));
      filho.stderr.on("data", (d) => (tudo += d));
      filho.on("error", reject);
      filho.on("close", (codigo) => resolve({ codigo, tudo }));
    });
  }

  it("sai com 0 quando tudo passa e não imprime dados nem a conexão", async () => {
    const b = await antigo();
    const ref = await vazio();
    const r = await rodarCli({ DATABASE_URL: b.url, REFERENCIA_URL: ref.url });
    expect(r.codigo, r.tudo).toBe(0);
    semDadosSensiveis(r.tudo);
    expect(r.tudo).not.toContain("127.0.0.1");
    expect(r.tudo).not.toContain("pyx_dono_teste");
    expect(r.tudo).toContain("leads");
  });

  it("sai com 1 e diz o que falhou, ecoando só o nome que recebeu na linha de comando", async () => {
    const b = await antigo();
    const ref = await vazio();
    const r = await rodarCli({ DATABASE_URL: b.url, REFERENCIA_URL: ref.url }, ["--lead-de-teste", "Lead de Teste Publicacao"]);
    expect(r.codigo).toBe(1);
    expect(r.tudo).toMatch(/lead de teste/i);
    semDadosSensiveis(r.tudo);
  });

  it("um argumento posicional parecido com a cadeia de conexão não aparece na saída", async () => {
    const b = await antigo();
    const ref = await vazio();
    const r = await rodarCli({ DATABASE_URL: b.url, REFERENCIA_URL: ref.url }, [
      "postgresql://usuario_secreto:senha_secreta@db.exemplo.test:5432/producao",
    ]);
    expect(r.codigo).toBe(1);
    for (const pedaco of ["usuario_secreto", "senha_secreta", "db.exemplo.test", "producao"]) {
      expect(r.tudo).not.toContain(pedaco);
    }
  });

  it("sai com 1 sem DATABASE_URL ou sem REFERENCIA_URL", async () => {
    const b = await antigo();
    const semBanco = await rodarCli({ DATABASE_URL: "", REFERENCIA_URL: b.url });
    expect(semBanco.codigo).toBe(1);
    expect(semBanco.tudo).toMatch(/DATABASE_URL/);
    const semRef = await rodarCli({ DATABASE_URL: b.url, REFERENCIA_URL: "" });
    expect(semRef.codigo).toBe(1);
    expect(semRef.tudo).toMatch(/REFERENCIA_URL/);
  });

  it("uma conexão que falha não imprime usuário, senha nem endereço", async () => {
    const ref = await vazio();
    const r = await rodarCli({
      DATABASE_URL: "postgres://usuario_secreto:senha_secreta@127.0.0.1:1/banco_secreto",
      REFERENCIA_URL: ref.url,
    });
    expect(r.codigo).toBe(1);
    for (const segredo of ["usuario_secreto", "senha_secreta", "banco_secreto", "127.0.0.1"]) {
      expect(r.tudo).not.toContain(segredo);
    }
  });
});
