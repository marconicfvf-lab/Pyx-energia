import { spawn } from "node:child_process";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import {
  ensaiarBanco,
  formatarRelatorioDoEnsaio,
  type RelatorioDoEnsaio,
} from "../src/ensaiar-banco";
import { ErroDaFerramenta, lerArgumentosDeEnsaio } from "../src/ferramentas-do-banco";
import { type BancoDeTeste } from "./banco";
import { criarBancoAntigo, fotografiaDoBanco, PEDACOS_SENSIVEIS, VALORES_SENSIVEIS } from "./banco-antigo";

const PASTA_DO_PACOTE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PASTA_DE_MIGRACOES = path.join(PASTA_DO_PACOTE, "migrations");
const bancos: BancoDeTeste[] = [];
const pastas: string[] = [];

afterEach(async () => {
  await Promise.all(bancos.splice(0).map((b) => b.destruir()));
  await Promise.all(pastas.splice(0).map((p) => rm(p, { recursive: true, force: true })));
});

async function antigo() {
  const b = await criarBancoAntigo();
  bancos.push(b);
  return b;
}

/** Uma cópia das migrações reais, com arquivos trocados ou acrescentados (para simular defeitos). */
async function pastaDeMigracoes(
  ajustes: { trocar?: Record<string, (sql: string) => string>; acrescentar?: Record<string, string> } = {},
) {
  const pasta = await mkdtemp(path.join(tmpdir(), "pyx-ensaio-"));
  pastas.push(pasta);
  await cp(PASTA_DE_MIGRACOES, pasta, { recursive: true });
  for (const [nome, trocar] of Object.entries(ajustes.trocar ?? {})) {
    const arquivo = path.join(pasta, `${nome}.sql`);
    const antes = await readFile(arquivo, "utf8");
    const depois = trocar(antes);
    expect(depois, `a troca em ${nome} não mudou nada`).not.toBe(antes);
    await writeFile(arquivo, depois);
  }
  for (const [nome, sql] of Object.entries(ajustes.acrescentar ?? {})) {
    await writeFile(path.join(pasta, `${nome}.sql`), sql);
  }
  return pasta;
}

function semDadosSensiveis(texto: string) {
  for (const valor of [...VALORES_SENSIVEIS, ...PEDACOS_SENSIVEIS]) {
    expect(texto, `a saída contém "${valor}"`).not.toContain(valor);
  }
}

function tudoDe(r: RelatorioDoEnsaio): string {
  return formatarRelatorioDoEnsaio(r) + JSON.stringify(r);
}

describe("ensaiarBanco: o caminho feliz sobre uma cópia no formato de 0000_base", () => {
  it("marca a base, aplica todas as migrações e prova que as contagens e a conversão batem", async () => {
    const b = await antigo();
    const r = await ensaiarBanco({ url: b.url });
    expect(r.falha).toBeUndefined();
    expect(r.passou).toBe(true);
    expect(r.marcouBase).toBe(true);
    expect(r.migracoesAplicadas[0]).toMatch(/^0001_/);
    expect(r.migracoesAplicadas.at(-1)).toMatch(/^0008_/);

    const leads = r.tabelas.find((t) => t.nome === "leads");
    expect(leads).toEqual({ nome: "leads", antes: 3, depois: 3 });
    expect(r.tabelas.every((t) => t.antes === t.depois)).toBe(true);
    expect(r.tabelas.map((t) => t.nome)).not.toContain("migracoes_aplicadas");
    expect(r.tabelasNovas.map((t) => t.nome)).toEqual(expect.arrayContaining(["empresas", "membros"]));

    expect(r.etapas).toEqual(
      expect.arrayContaining([
        { antiga: "novo", nova: "novo_lead", leads: 1 },
        { antiga: "proposta", nova: "proposta_enviada", leads: 1 },
        { antiga: "ganho", nova: "cliente_ativo", leads: 1 },
      ]),
    );
    expect(r.etapasForaDaLista).toEqual({ valoresDistintos: 0, leads: 0 });
    expect(r.origens).toEqual([{ valor: "site", leads: 3 }]);
    expect(r.origensForaDaLista).toEqual({ valoresDistintos: 0, leads: 0 });
    expect(r.naoConverteram).toEqual({ etapa: 0, origem: 0 });
  });

  it("a saída tem tabelas, contagens e valores de etapa, e nenhum dado das linhas", async () => {
    const b = await antigo();
    const r = await ensaiarBanco({ url: b.url });
    const texto = tudoDe(r);
    semDadosSensiveis(texto);
    const impresso = formatarRelatorioDoEnsaio(r);
    expect(impresso).toContain("leads: 3 → 3");
    expect(impresso).toContain("proposta → proposta_enviada: 1");
    expect(impresso).toMatch(/Resultado: APROVADO/);
    expect(impresso).toMatch(/não converteram: etapa 0, origem 0/i);
  });

  it("repetir sobre uma cópia que já tem histórico não marca a base e não aplica nada", async () => {
    const b = await antigo();
    await ensaiarBanco({ url: b.url });
    const r = await ensaiarBanco({ url: b.url });
    expect(r.passou).toBe(true);
    expect(r.marcouBase).toBe(false);
    expect(r.migracoesAplicadas).toEqual([]);
  });
});

describe("ensaiarBanco: o que reprova", () => {
  it("uma tabela que já existia e muda de contagem reprova", async () => {
    const b = await antigo();
    const pasta = await pastaDeMigracoes({
      acrescentar: { "0009_apaga": "delete from public.opt_outs;" },
    });
    const r = await ensaiarBanco({ url: b.url, pasta });
    expect(r.passou).toBe(false);
    expect(r.falha).toBeUndefined();
    expect(r.tabelas.find((t) => t.nome === "opt_outs")).toEqual({ nome: "opt_outs", antes: 1, depois: 0 });
    const impresso = formatarRelatorioDoEnsaio(r);
    expect(impresso).toContain("opt_outs: 1 → 0");
    expect(impresso).toMatch(/REPROVADO/);
    semDadosSensiveis(tudoDe(r));
  });

  it("linhas cuja etapa não converteu reprovam e entram na contagem", async () => {
    const b = await antigo();
    // A conversão da etapa deixa de rodar: só a origem é convertida.
    const pasta = await pastaDeMigracoes({
      trocar: {
        "0006_funil_e_carteira": (sql) =>
          sql.replace("SET etapa = app.etapa_de_stage(stage),\n       origem =", "SET origem ="),
      },
    });
    const r = await ensaiarBanco({ url: b.url, pasta });
    expect(r.passou).toBe(false);
    expect(r.falha).toBeUndefined();
    // Ana (proposta) e Carlos (ganho) ficaram em novo_lead; Bia (novo) já estava certa.
    expect(r.naoConverteram).toEqual({ etapa: 2, origem: 0 });
    expect(formatarRelatorioDoEnsaio(r)).toContain("proposta → novo_lead: 1");
    semDadosSensiveis(tudoDe(r));
  });

  it("origem que não virou uma das origens conhecidas reprova, sem imprimir o valor antigo nem o novo", async () => {
    const b = await antigo();
    const pasta = await pastaDeMigracoes({
      trocar: {
        "0006_funil_e_carteira": (sql) => sql.replace("origem = app.origem_de_source(source)", "origem = source"),
      },
    });
    const r = await ensaiarBanco({ url: b.url, pasta });
    expect(r.passou).toBe(false);
    expect(r.naoConverteram).toEqual({ etapa: 0, origem: 3 });
    expect(r.origensForaDaLista).toEqual({ valoresDistintos: 3, leads: 3 });
    expect(r.origens).toEqual([]);
    expect(formatarRelatorioDoEnsaio(r)).toContain("fora da lista: 3 valores distintos, 3 linhas");
    semDadosSensiveis(tudoDe(r));
  });

  it("etapa fora da lista conhecida só aparece como contagem, nunca escrita", async () => {
    const b = await antigo();
    await b.sql.query("alter type lead_stage add value 'estranho_do_parceiro'");
    await b.sql.query(
      "insert into leads (name, phone, stage, source) values ('Dario', '+5581900000044', 'estranho_do_parceiro', 'site')",
    );
    const pasta = await pastaDeMigracoes({
      trocar: {
        "0006_funil_e_carteira": (sql) =>
          sql.replace(
            "SET etapa = app.etapa_de_stage(stage),",
            "SET etapa = coalesce(app.etapa_de_stage(stage), 'novo_lead'),",
          ),
      },
    });
    const r = await ensaiarBanco({ url: b.url, pasta });
    expect(r.passou).toBe(false);
    expect(r.etapasForaDaLista).toEqual({ valoresDistintos: 1, leads: 1 });
    expect(r.naoConverteram.etapa).toBe(1);
    const texto = tudoDe(r);
    expect(texto).not.toContain("estranho_do_parceiro");
    expect(texto).toContain("fora da lista: 1 valores distintos, 1 linhas");
  });

  it("uma migração que o banco recusa vira uma falha sem dados e reprova", async () => {
    const b = await antigo();
    // Sem a conversão da origem, a restrição leads_origem_preenchida recusa a migração 0006.
    const pasta = await pastaDeMigracoes({
      trocar: {
        "0006_funil_e_carteira": (sql) => sql.replace("origem = app.origem_de_source(source),", ""),
      },
    });
    const r = await ensaiarBanco({ url: b.url, pasta });
    expect(r.passou).toBe(false);
    expect(r.falha).toMatch(/0006_funil_e_carteira/);
    expect(r.falha).toContain("23514");
    expect(r.falha).toContain("leads_origem_preenchida");
    expect(r.marcouBase).toBe(true);
    expect(r.migracoesAplicadas).toEqual(expect.arrayContaining(["0005_cadastros"]));
    expect(r.migracoesAplicadas).not.toContain("0006_funil_e_carteira");
    const impresso = formatarRelatorioDoEnsaio(r);
    expect(impresso).toMatch(/REPROVADO/);
    expect(impresso).toContain("0006_funil_e_carteira");
    semDadosSensiveis(tudoDe(r));
  });

  it("um erro do banco com dados da linha na mensagem não chega à saída", async () => {
    const b = await antigo();
    await b.sql.query(`
      create function public.gatilho_de_teste() returns trigger language plpgsql as $f$
      begin
        raise exception 'linha invalida: %', new.name
          using errcode = '23514', detail = new.phone, hint = new.cpf_cnpj,
                schema = 'public', table = 'leads';
      end $f$;
      create trigger gatilho_de_teste before update on public.leads
        for each row execute function public.gatilho_de_teste();
    `);
    const r = await ensaiarBanco({ url: b.url });
    expect(r.passou).toBe(false);
    expect(r.falha).toMatch(/Falha ao aplicar 0\d{3}_/);
    expect(r.falha).toContain("23514");
    semDadosSensiveis(tudoDe(r));
    expect(tudoDe(r)).not.toContain("linha invalida");
  });
});

describe("lerArgumentosDeEnsaio", () => {
  const url = "postgres://x@127.0.0.1:1/y";

  it("recusa sem --copia-descartavel, sem tocar em nada", () => {
    expect(() => lerArgumentosDeEnsaio([], { DATABASE_URL: url })).toThrow(ErroDaFerramenta);
    expect(() => lerArgumentosDeEnsaio([], { DATABASE_URL: url })).toThrow(/--copia-descartavel/);
  });

  it("recusa sem DATABASE_URL", () => {
    expect(() => lerArgumentosDeEnsaio(["--copia-descartavel"], {})).toThrow(/DATABASE_URL/);
  });

  it("aceita a bandeira, com ou sem o separador do pnpm, e devolve a URL pronta para a ferramenta", () => {
    expect(lerArgumentosDeEnsaio(["--", "--copia-descartavel"], { DATABASE_URL: `${url}?sslmode=require` })).toEqual({
      url: `${url}?sslmode=require&uselibpqcompat=true`,
    });
  });

  it("não repete um argumento desconhecido", () => {
    expect(() =>
      lerArgumentosDeEnsaio(["--copia-descartavel", "postgresql://usuario_secreto:senha_secreta@db.exemplo.test/x"], {
        DATABASE_URL: url,
      }),
    ).toThrow(/desconhecido/);
    try {
      lerArgumentosDeEnsaio(["postgresql://usuario_secreto:senha_secreta@db.exemplo.test/x"], { DATABASE_URL: url });
    } catch (erro) {
      expect((erro as Error).message).not.toContain("usuario_secreto");
    }
  });
});

describe("ensaiar-banco (linha de comando)", () => {
  const tsx = path.join(PASTA_DO_PACOTE, "node_modules/.bin/tsx");

  function rodarCli(env: Record<string, string>, args: string[] = []) {
    return new Promise<{ codigo: number | null; tudo: string }>((resolve, reject) => {
      const filho = spawn(tsx, ["./scripts/ensaiar-banco.ts", ...args], {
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

  it("sem --copia-descartavel recusa e o banco fica como estava", async () => {
    const b = await antigo();
    const antes = await fotografiaDoBanco(b);
    const r = await rodarCli({ DATABASE_URL: b.url });
    expect(r.codigo).toBe(1);
    expect(r.tudo).toContain("--copia-descartavel");
    expect(await fotografiaDoBanco(b)).toEqual(antes);
    const historico = await b.sql.query("select to_regclass('public.migracoes_aplicadas') t");
    expect(historico.rows[0].t).toBeNull();
  });

  it("com a bandeira, sai com 0, imprime o relatório e nenhum dado nem a conexão", async () => {
    const b = await antigo();
    const r = await rodarCli({ DATABASE_URL: b.url }, ["--copia-descartavel"]);
    expect(r.codigo, r.tudo).toBe(0);
    semDadosSensiveis(r.tudo);
    expect(r.tudo).not.toContain("127.0.0.1");
    expect(r.tudo).not.toContain("pyx_dono_teste");
    expect(r.tudo).toContain("leads: 3 → 3");
    expect(r.tudo).toMatch(/APROVADO/);
  });

  it("sai com 1 quando o ensaio reprova", async () => {
    const b = await antigo();
    await b.sql.query("alter table leads add constraint recusa_tudo check (false) not valid");
    const r = await rodarCli({ DATABASE_URL: b.url }, ["--copia-descartavel"]);
    // O CHECK não validado deixa de fora o que existe, mas recusa a conversão feita pela 0006.
    expect(r.codigo).toBe(1);
    expect(r.tudo).toMatch(/REPROVADO/);
    expect(r.tudo).toContain("recusa_tudo");
    semDadosSensiveis(r.tudo);
  });

  it("uma conexão que falha não imprime usuário, senha nem endereço", async () => {
    const r = await rodarCli(
      { DATABASE_URL: "postgres://usuario_secreto:senha_secreta@127.0.0.1:1/banco_secreto" },
      ["--copia-descartavel"],
    );
    expect(r.codigo).toBe(1);
    for (const segredo of ["usuario_secreto", "senha_secreta", "banco_secreto", "127.0.0.1"]) {
      expect(r.tudo).not.toContain(segredo);
    }
  });
});
