import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { ErroDeMigracao, textoDeErroDaMigracao } from "../src/ferramentas-do-banco";
import { aplicarMigracoes, migracoesAplicadas } from "../src/migrar";
import { criarBancoDeTeste, type BancoDeTeste } from "./banco";
import { criarBancoAntigo, PEDACOS_SENSIVEIS, VALORES_SENSIVEIS } from "./banco-antigo";

const PASTA_DO_PACOTE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const tsx = path.join(PASTA_DO_PACOTE, "node_modules/.bin/tsx");
const bancos: BancoDeTeste[] = [];
const pastas: string[] = [];

afterEach(async () => {
  await Promise.all(bancos.splice(0).map((b) => b.destruir()));
  await Promise.all(pastas.splice(0).map((p) => rm(p, { recursive: true, force: true })));
  delete process.env.MIGRAR_ERRO_COMPLETO;
});

async function pastaCom(arquivos: Record<string, string>) {
  const pasta = await mkdtemp(path.join(tmpdir(), "pyx-migracoes-"));
  pastas.push(pasta);
  for (const [nome, conteudo] of Object.entries(arquivos)) {
    await writeFile(path.join(pasta, nome), conteudo);
  }
  return pasta;
}

// Uma migração que falha com um erro cheio de dados de linhas, como o driver os devolve.
const MIGRACAO_QUE_VAZA = `do $$ begin
  raise exception 'valor invalido: Ana Cristina Albuquerque Teste'
    using errcode = '23514',
          detail = 'Linha com telefone +5581987654321 e documento 987.654.321-00',
          hint = 'dica com ana.albuquerque@exemplo.test',
          schema = 'public', table = 'leads', column = 'name',
          constraint = 'regra_de_teste', datatype = 'text';
end $$;`;

function semDadosSensiveis(texto: string) {
  for (const valor of [...VALORES_SENSIVEIS, ...PEDACOS_SENSIVEIS]) {
    expect(texto, `a saída contém "${valor}"`).not.toContain(valor);
  }
}

async function falhaDe(promessa: Promise<unknown>): Promise<unknown> {
  try {
    await promessa;
  } catch (erro) {
    return erro;
  }
  throw new Error("era esperado que falhasse");
}

describe("aplicarMigracoes: o erro do driver fica na causa", () => {
  it("mantém a mensagem de sempre e anexa o erro do driver como cause", async () => {
    const pasta = await pastaCom({ "0000_ruim.sql": MIGRACAO_QUE_VAZA });
    const b = await criarBancoDeTeste({ ate: "0000_base" });
    bancos.push(b);
    const erro = await falhaDe(aplicarMigracoes(b.url, { pasta }));
    expect(erro).toBeInstanceOf(ErroDeMigracao);
    const e = erro as ErroDeMigracao;
    expect(e.message).toMatch(/^Falha ao aplicar 0000_ruim: .*Ana Cristina Albuquerque Teste/);
    expect(e.tag).toBe("0000_ruim");
    expect((e.cause as { code?: string }).code).toBe("23514");
  });
});

describe("textoDeErroDaMigracao", () => {
  async function erroDoDriver(): Promise<ErroDeMigracao> {
    const pasta = await pastaCom({ "0000_ruim.sql": MIGRACAO_QUE_VAZA });
    const b = await criarBancoDeTeste({ ate: "0000_base" });
    bancos.push(b);
    return (await falhaDe(aplicarMigracoes(b.url, { pasta }))) as ErroDeMigracao;
  }

  it("imprime só a tag, o código e os nomes: nunca mensagem, detalhe, dica nem local", async () => {
    const texto = textoDeErroDaMigracao(await erroDoDriver());
    expect(texto).toContain("0000_ruim");
    expect(texto).toContain("23514");
    for (const nome of ["public", "leads", "name", "regra_de_teste", "text"]) {
      expect(texto).toContain(nome);
    }
    semDadosSensiveis(texto);
    expect(texto).not.toContain("valor invalido");
    expect(texto).not.toContain("dica com");
    expect(texto).not.toContain("PL/pgSQL");
  });

  it("MIGRAR_ERRO_COMPLETO=1 devolve a mensagem inteira, para depurar na máquina local", async () => {
    const erro = await erroDoDriver();
    expect(textoDeErroDaMigracao(erro, { MIGRAR_ERRO_COMPLETO: "1" })).toBe(erro.message);
    expect(textoDeErroDaMigracao(erro, { MIGRAR_ERRO_COMPLETO: "0" })).not.toContain("Ana Cristina");
  });

  it("os erros nossos saem como hoje", () => {
    for (const mensagem of [
      'Migração "0099_nada" não existe em /x',
      'A tabela leads pertence ao papel "a", mas a migração está rodando como "b". Nada foi aplicado.',
      "A migração 0001_x estourou o tempo limite de espera por uma trava (5s): uma tabela está em uso.",
      "DATABASE_URL must be set.",
    ]) {
      expect(textoDeErroDaMigracao(new Error(mensagem))).toBe(mensagem);
    }
  });

  it("um erro de conexão ou de servidor que não é nosso não imprime a mensagem do driver", () => {
    const rede = Object.assign(new Error("connect ECONNREFUSED 10.9.8.7:5432 usuario_secreto"), {
      code: "ECONNREFUSED",
    });
    const senha = Object.assign(new Error('password authentication failed for user "usuario_secreto"'), {
      code: "28P01",
    });
    for (const erro of [rede, senha]) {
      const texto = textoDeErroDaMigracao(erro);
      expect(texto).not.toContain("usuario_secreto");
      expect(texto).not.toContain("10.9.8.7");
      expect(texto).toContain((erro as { code: string }).code);
    }
  });

  it("nomes que não parecem nomes não saem", () => {
    const causa = Object.assign(new Error("x"), {
      code: "23505",
      table: "leads",
      constraint: "Valor com espaços e (+5581987654321) vazado; drop table",
    });
    const texto = textoDeErroDaMigracao(new ErroDeMigracao("0001_x", "Falha ao aplicar 0001_x: x", causa));
    expect(texto).toContain("leads");
    expect(texto).not.toContain("5581987654321");
    expect(texto).not.toContain("vazado");
  });
});

describe("migrar (linha de comando)", () => {
  function migrar(url: string, args: string[] = [], env: Record<string, string> = {}) {
    return new Promise<{ codigo: number | null; tudo: string }>((resolve, reject) => {
      const filho = spawn(tsx, ["./src/migrar.ts", ...args], {
        cwd: PASTA_DO_PACOTE,
        env: { ...process.env, DATABASE_URL: url, ...env },
        stdio: ["ignore", "pipe", "pipe"],
      });
      let tudo = "";
      filho.stdout.on("data", (d) => (tudo += d));
      filho.stderr.on("data", (d) => (tudo += d));
      filho.on("error", reject);
      filho.on("close", (codigo) => resolve({ codigo, tudo }));
    });
  }

  async function antigoQueFalhaNaMigracao() {
    const b = await criarBancoAntigo();
    bancos.push(b);
    // Qualquer migração que grave em leads dispara o gatilho, que erra com dados da linha.
    await b.sql.query(`
      create function public.gatilho_de_teste() returns trigger language plpgsql as $f$
      begin
        raise exception 'linha invalida: %', new.name
          using errcode = '23514', detail = new.phone, hint = new.cpf_cnpj,
                schema = 'public', table = 'leads', constraint = 'regra_de_teste';
      end $f$;
      create trigger gatilho_de_teste before update on public.leads
        for each row execute function public.gatilho_de_teste();
    `);
    return b;
  }

  it("quando uma migração falha imprime a tag, o código e os nomes, sem dados da linha", async () => {
    const b = await antigoQueFalhaNaMigracao();
    const r = await migrar(b.url, ["--marcar-base-se-sem-historico"]);
    expect(r.codigo).toBe(1);
    expect(r.tudo).toMatch(/Falha ao aplicar 0\d{3}_\w+/);
    expect(r.tudo).toContain("23514");
    expect(r.tudo).toContain("regra_de_teste");
    semDadosSensiveis(r.tudo);
    expect(r.tudo).not.toContain("linha invalida");
    expect(r.tudo).not.toContain("127.0.0.1");
    expect(r.tudo).not.toContain("pyx_dono_teste");
  });

  it("MIGRAR_ERRO_COMPLETO=1 na linha de comando restaura a mensagem do driver", async () => {
    const b = await antigoQueFalhaNaMigracao();
    const r = await migrar(b.url, ["--marcar-base-se-sem-historico"], { MIGRAR_ERRO_COMPLETO: "1" });
    expect(r.codigo).toBe(1);
    expect(r.tudo).toContain("linha invalida");
  });

  it("uma conexão que falha não imprime usuário, senha nem endereço", async () => {
    const r = await migrar("postgres://usuario_secreto:senha_secreta@127.0.0.1:1/banco_secreto");
    expect(r.codigo).toBe(1);
    for (const segredo of ["usuario_secreto", "senha_secreta", "banco_secreto", "127.0.0.1"]) {
      expect(r.tudo).not.toContain(segredo);
    }
  });

  it("--marcar-base-se-sem-historico: sem histórico marca a base e migra; com histórico só migra", async () => {
    const b = await criarBancoAntigo();
    bancos.push(b);
    expect(await migracoesAplicadas(b.url)).toEqual([]);
    const primeira = await migrar(b.url, ["--marcar-base-se-sem-historico"]);
    expect(primeira.codigo, primeira.tudo).toBe(0);
    expect(primeira.tudo).toMatch(/0000_base marcada/);
    expect(primeira.tudo).toMatch(/Aplicadas: 0001_/);
    const tags = await migracoesAplicadas(b.url);
    expect(tags[0]).toBe("0000_base");
    expect(tags.length).toBeGreaterThan(8);
    const dados = await b.sql.query("select count(*)::int n from leads");
    expect(dados.rows[0].n).toBe(3);

    const segunda = await migrar(b.url, ["--marcar-base-se-sem-historico"]);
    expect(segunda.codigo, segunda.tudo).toBe(0);
    expect(segunda.tudo).not.toMatch(/marcada/);
    expect(segunda.tudo).toMatch(/Nada a aplicar/);
  });

  it("repetir depois de uma migração que desistiu continua de onde parou, sem marcar a base de novo", async () => {
    const b = await criarBancoAntigo();
    bancos.push(b);
    expect((await migrar(b.url, ["--marcar-base-se-sem-historico", "--ate", "0003_empresa_nas_tabelas_de_negocio"])).codigo).toBe(0);
    const r = await migrar(b.url, ["--marcar-base-se-sem-historico"]);
    expect(r.codigo, r.tudo).toBe(0);
    expect(r.tudo).not.toMatch(/marcada/);
    expect(r.tudo).toMatch(/Aplicadas: 0004_/);
  });
});
