import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import {
  compararContagens,
  copiarBanco,
  formatarResultadoDaCopia,
  nomeDoEsquemaDaCopia,
} from "../src/copiar-banco";
import { criarBancoVazio, type BancoDeTeste } from "./banco";
import { criarBancoAntigo, fotografiaDoBanco, PEDACOS_SENSIVEIS, VALORES_SENSIVEIS } from "./banco-antigo";

const PASTA_DO_PACOTE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const bancos: BancoDeTeste[] = [];

afterEach(async () => {
  await Promise.all(bancos.splice(0).map((b) => b.destruir()));
});

const LEAD_DE_TESTE = "Lead de Teste Publicacao";

/** O banco antigo com o lead de teste que a prova de identidade do site exige. */
async function antigo() {
  const b = await criarBancoAntigo();
  bancos.push(b);
  await b.sql.query("insert into leads (name, phone) values ($1, '+5581900001111')", [LEAD_DE_TESTE]);
  return b;
}

async function referencia() {
  const b = await criarBancoVazio();
  bancos.push(b);
  return b;
}

type Fotografia = { contagens: unknown; catalogo: unknown; esquemas: { nspname: string }[] };

const DIA = () => new Date("2026-12-02T03:30:00Z");

function semDadosSensiveis(texto: string) {
  for (const valor of [...VALORES_SENSIVEIS, ...PEDACOS_SENSIVEIS]) {
    expect(texto, `a saída contém "${valor}"`).not.toContain(valor);
  }
}

async function tabelasDe(b: BancoDeTeste, esquema: string): Promise<Record<string, number>> {
  const nomes = (
    await b.sql.query("select tablename from pg_tables where schemaname = $1 order by 1", [esquema])
  ).rows.map((r) => r.tablename as string);
  const r: Record<string, number> = {};
  for (const n of nomes) r[n] = (await b.sql.query(`select count(*)::int n from ${esquema}."${n}"`)).rows[0].n;
  return r;
}

describe("nomeDoEsquemaDaCopia", () => {
  it("usa a data em UTC, não a do fuso local", () => {
    expect(nomeDoEsquemaDaCopia(new Date("2026-12-02T23:59:59Z"))).toBe("copia_20261202");
    expect(nomeDoEsquemaDaCopia(new Date("2026-01-05T00:00:00Z"))).toBe("copia_20260105");
    expect(nomeDoEsquemaDaCopia(new Date("2026-12-31T23:30:00-03:00"))).toBe("copia_20270101");
  });
});

describe("compararContagens", () => {
  it("devolve as tabelas cuja cópia tem outro número de linhas ou nem existe", () => {
    expect(compararContagens({ a: 3, b: 0, c: 5 }, { a: 3, b: 0, c: 4 })).toEqual(["c"]);
    expect(compararContagens({ a: 3, b: 1 }, { a: 3 })).toEqual(["b"]);
    expect(compararContagens({ a: 3 }, { a: 3 })).toEqual([]);
  });
});

describe("copiarBanco sem a prova do lead de teste", () => {
  it.each([[undefined], [""], ["   "]])("recusa com leadDeTeste=%j, sem criar nada nem tocar em public", async (nome) => {
    const b = await antigo();
    const antes = await fotografiaDoBanco(b);
    const r = await copiarBanco({
      url: b.url,
      referenciaUrl: (await referencia()).url,
      leadDeTeste: nome,
      agora: DIA,
    });
    expect(r.copiou).toBe(false);
    expect(r.motivoDaRecusa).toBe("sem-lead-de-teste");
    expect(r.esquema).toBeNull();
    expect(r.mensagem).toMatch(/--lead-de-teste/);
    expect(formatarResultadoDaCopia(r)).toMatch(/--lead-de-teste/);
    expect(await fotografiaDoBanco(b)).toEqual(antes);
    const copias = await b.sql.query("select nspname from pg_namespace where nspname like 'copia_%'");
    expect(copias.rows).toEqual([]);
  });
});

describe("copiarBanco", () => {
  it("cria copia_AAAAMMDD com uma tabela por tabela de public, contagens iguais, sem alterar public", async () => {
    const b = await antigo();
    const ref = await referencia();
    const antes = await fotografiaDoBanco(b);
    const r = await copiarBanco({ url: b.url, referenciaUrl: ref.url, leadDeTeste: LEAD_DE_TESTE, agora: DIA });

    expect(r.copiou).toBe(true);
    expect(r.esquema).toBe("copia_20261202");
    expect(r.tabelas).toContainEqual({ nome: "leads", linhas: 4 });

    const original = await tabelasDe(b, "public");
    const copia = await tabelasDe(b, "copia_20261202");
    expect(Object.keys(original).length).toBeGreaterThanOrEqual(9);
    expect(copia).toEqual(original);
    expect(r.tabelas.map((t) => [t.nome, t.linhas])).toEqual(Object.entries(original));

    // public ficou como estava (tabelas, colunas e linhas); só o esquema novo apareceu.
    const depois = (await fotografiaDoBanco(b)) as Fotografia;
    const antiga = antes as Fotografia;
    expect(depois.contagens).toEqual(antiga.contagens);
    expect(depois.catalogo).toEqual(antiga.catalogo);
    expect(depois.esquemas.map((e) => e.nspname).sort()).toEqual(
      [...antiga.esquemas.map((e) => e.nspname), "copia_20261202"].sort(),
    );
  });

  it("tabelas de outro sistema (prefixo radar_) ficam fora da cópia, e o resultado diz quais", async () => {
    const b = await antigo();
    await b.sql.query("create table radar_leads (id serial primary key, nome text)");
    await b.sql.query("insert into radar_leads (nome) values ('a'), ('b')");
    const r = await copiarBanco({ url: b.url, referenciaUrl: (await referencia()).url, leadDeTeste: LEAD_DE_TESTE, agora: DIA });

    expect(r.copiou, r.mensagem).toBe(true);
    expect(r.tabelas.map((t) => t.nome)).not.toContain("radar_leads");
    expect(r.foraDaCopia).toEqual(["radar_leads"]);
    const copia = await tabelasDe(b, "copia_20261202");
    expect(Object.keys(copia)).not.toContain("radar_leads");
    expect(copia.leads).toBe(4);
    // A tabela do outro sistema ficou como estava.
    expect((await tabelasDe(b, "public")).radar_leads).toBe(2);

    const texto = formatarResultadoDaCopia(r);
    expect(texto).toMatch(/de outro sistema.*fora da cópia/i);
    expect(texto).toContain("radar_leads");
    semDadosSensiveis(texto);
  });

  it("a cópia tem os mesmos dados das linhas, coluna a coluna", async () => {
    const b = await antigo();
    const ref = await referencia();
    await copiarBanco({ url: b.url, referenciaUrl: ref.url, leadDeTeste: LEAD_DE_TESTE, agora: DIA });
    const igual = await b.sql.query(
      `select count(*)::int n from (select * from public.leads except select * from copia_20261202.leads) x`,
    );
    expect(igual.rows[0].n).toBe(0);
    const doc = await b.sql.query("select content from copia_20261202.lead_documents");
    expect(Buffer.from(doc.rows[0].content).toString("hex")).toBe("ffd8");
  });

  it("a segunda execução no mesmo dia é recusada, sem criar nem mudar nada", async () => {
    const b = await antigo();
    await copiarBanco({ url: b.url, referenciaUrl: (await referencia()).url, leadDeTeste: LEAD_DE_TESTE, agora: DIA });
    const antes = await fotografiaDoBanco(b);
    const copiaAntes = await tabelasDe(b, "copia_20261202");
    await b.sql.query("insert into leads (name, phone) values ('Depois da copia', '+5581900002222')");

    const r = await copiarBanco({ url: b.url, referenciaUrl: (await referencia()).url, leadDeTeste: LEAD_DE_TESTE, agora: DIA });
    expect(r.copiou).toBe(false);
    expect(r.motivoDaRecusa).toBe("esquema-existente");
    expect(r.mensagem).toMatch(/copia_20261202/);
    expect(r.mensagem).toMatch(/já existe/);
    expect(await tabelasDe(b, "copia_20261202")).toEqual(copiaAntes);
    expect(((await fotografiaDoBanco(b)) as { esquemas: unknown[] }).esquemas).toEqual(
      (antes as { esquemas: unknown[] }).esquemas,
    );
  });

  it("em outro dia faz uma cópia nova, e a de antes continua", async () => {
    const b = await antigo();
    await copiarBanco({ url: b.url, referenciaUrl: (await referencia()).url, leadDeTeste: LEAD_DE_TESTE, agora: DIA });
    const r = await copiarBanco({
      url: b.url,
      referenciaUrl: (await referencia()).url,
      leadDeTeste: LEAD_DE_TESTE,
      agora: () => new Date("2026-12-03T10:00:00Z"),
    });
    expect(r.copiou).toBe(true);
    expect(Object.keys(await tabelasDe(b, "copia_20261202")).length).toBeGreaterThan(0);
    expect(Object.keys(await tabelasDe(b, "copia_20261203")).length).toBeGreaterThan(0);
  });

  it("recusa, sem criar nada, quando a conferência não passa", async () => {
    const b = await antigo();
    await b.sql.query("alter table leads add column coluna_a_mais text");
    const antes = await fotografiaDoBanco(b);
    const r = await copiarBanco({ url: b.url, referenciaUrl: (await referencia()).url, leadDeTeste: LEAD_DE_TESTE, agora: DIA });
    expect(r.copiou).toBe(false);
    expect(r.motivoDaRecusa).toBe("conferencia");
    expect(r.relatorio?.passou).toBe(false);
    expect(r.esquema).toBeNull();
    expect(await fotografiaDoBanco(b)).toEqual(antes);
    expect(formatarResultadoDaCopia(r)).toContain("leads.coluna_a_mais");
  });

  it("passa os mesmos argumentos à conferência (lead de teste ausente barra a cópia)", async () => {
    const b = await antigo();
    const r = await copiarBanco({
      url: b.url,
      referenciaUrl: (await referencia()).url,
      leadDeTeste: "Nao Existe",
      agora: DIA,
    });
    expect(r.copiou).toBe(false);
    expect(r.motivoDaRecusa).toBe("conferencia");
    expect(r.relatorio?.condicoes.find((c) => c.id === "lead-de-teste")?.ok).toBe(false);
  });

  it("a saída inteira traz só nomes de tabelas e contagens", async () => {
    const b = await antigo();
    const r = await copiarBanco({ url: b.url, referenciaUrl: (await referencia()).url, leadDeTeste: LEAD_DE_TESTE, agora: DIA });
    const texto = formatarResultadoDaCopia(r) + JSON.stringify(r);
    semDadosSensiveis(texto);
    expect(texto).toContain("copia_20261202");
    expect(texto).toContain("leads");
  });
});

describe("copiar-banco (linha de comando)", () => {
  const tsx = path.join(PASTA_DO_PACOTE, "node_modules/.bin/tsx");

  function rodarCli(env: Record<string, string>, args: string[] = ["--lead-de-teste", LEAD_DE_TESTE]) {
    return new Promise<{ codigo: number | null; tudo: string }>((resolve, reject) => {
      const filho = spawn(tsx, ["./scripts/copiar-banco.ts", ...args], {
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

  it("copia (0), recusa a segunda no mesmo dia (1) e não imprime dados nem a conexão", async () => {
    const b = await antigo();
    const primeira = await rodarCli({ DATABASE_URL: b.url, REFERENCIA_URL: (await referencia()).url });
    expect(primeira.codigo, primeira.tudo).toBe(0);
    semDadosSensiveis(primeira.tudo);
    expect(primeira.tudo).toMatch(/copia_\d{8}/);
    expect(primeira.tudo).not.toContain("127.0.0.1");

    const segunda = await rodarCli({ DATABASE_URL: b.url, REFERENCIA_URL: (await referencia()).url });
    expect(segunda.codigo).toBe(1);
    expect(segunda.tudo).toMatch(/já existe/);
    semDadosSensiveis(segunda.tudo);
  });

  it("sem --lead-de-teste sai com 1, diz que a opção é obrigatória e não cria nada", async () => {
    const b = await antigo();
    const r = await rodarCli({ DATABASE_URL: b.url, REFERENCIA_URL: (await referencia()).url }, []);
    expect(r.codigo).toBe(1);
    expect(r.tudo).toMatch(/--lead-de-teste/);
    const copias = await b.sql.query("select nspname from pg_namespace where nspname like 'copia_%'");
    expect(copias.rows).toEqual([]);
  });

  it("uma conexão que falha sai com 1 sem usuário, senha nem endereço", async () => {
    const ref = await referencia();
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
