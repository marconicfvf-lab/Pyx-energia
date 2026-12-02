import { execFileSync, spawn } from "node:child_process";
import { chmod, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { type BancoDeTeste, criarBancoVazio, urlDeAdministracao } from "./banco";
import pg from "pg";
import { criarBancoAntigo, DADOS_SENSIVEIS, PEDACOS_SENSIVEIS, VALORES_SENSIVEIS } from "./banco-antigo";

const PASTA_DO_PACOTE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SCRIPT = path.join(PASTA_DO_PACOTE, "scripts/copia-para-ensaio.sh");
const bancos: BancoDeTeste[] = [];
const pastas: string[] = [];

afterEach(async () => {
  await Promise.all(bancos.splice(0).map((b) => b.destruir()));
  await Promise.all(pastas.splice(0).map((p) => rm(p, { recursive: true, force: true })));
});

// As ferramentas de cliente precisam ser da mesma versão principal do servidor de destino. Não se
// presume qual está no PATH: procura-se a pasta do cliente certo (como o pg-teste.sh) e, se não
// houver, as cópias valem como prova da recusa clara, nunca são puladas.
let clienteDoServidor: string | null = null;
let versaoDoServidor = 0;

beforeAll(async () => {
  const adm = new pg.Client({ connectionString: urlDeAdministracao().toString() });
  await adm.connect();
  try {
    versaoDoServidor = Math.floor(Number((await adm.query("show server_version_num")).rows[0].server_version_num) / 10000);
  } finally {
    await adm.end();
  }
  const pasta = `/usr/lib/postgresql/${versaoDoServidor}/bin`;
  clienteDoServidor = existsSync(path.join(pasta, "pg_dump")) ? pasta : null;
});

function pathComCliente(): string {
  return clienteDoServidor ? `${clienteDoServidor}:${process.env.PATH}` : (process.env.PATH ?? "");
}

/** Sem cliente da versão do servidor nesta máquina, a cópia tem de ser recusada com clareza. */
function recusadaPorVersao(r: { codigo: number | null; tudo: string }) {
  expect(r.codigo).toBe(1);
  expect(r.tudo).toMatch(/versões? incompatíve/i);
  expect(r.tudo).toContain("Nada foi copiado");
}

async function banco(tipo: "antigo" | "vazio") {
  const b = tipo === "antigo" ? await criarBancoAntigo() : await criarBancoVazio();
  bancos.push(b);
  return b;
}

async function pastaTemporaria() {
  const pasta = await mkdtemp(path.join(tmpdir(), "pyx-tmp-"));
  pastas.push(pasta);
  return pasta;
}

/** Roda o script como o fluxo roda: o texto entra pela entrada padrão do `bash -s`. */
async function rodar(
  env: Record<string, string>,
  { pelaEntrada = true }: { pelaEntrada?: boolean } = {},
) {
  const temporaria = await pastaTemporaria();
  const resultado = await new Promise<{ codigo: number | null; tudo: string }>((resolve, reject) => {
    const filho = spawn("bash", pelaEntrada ? ["-s"] : [SCRIPT], {
      env: { ...process.env, PATH: pathComCliente(), TMPDIR: temporaria, ...env },
      stdio: ["pipe", "pipe", "pipe"],
    });
    let tudo = "";
    filho.stdout.on("data", (d) => (tudo += d));
    filho.stderr.on("data", (d) => (tudo += d));
    filho.on("error", reject);
    filho.on("close", (codigo) => resolve({ codigo, tudo }));
    readFile(SCRIPT, "utf8").then((texto) => filho.stdin.end(pelaEntrada ? texto : ""), reject);
  });
  return { ...resultado, sobrouNaTemporaria: await readdir(temporaria) };
}

function semDadosSensiveis(texto: string) {
  for (const valor of [...VALORES_SENSIVEIS, ...PEDACOS_SENSIVEIS]) {
    expect(texto, `a saída contém "${valor}"`).not.toContain(valor);
  }
}

function semPedacosDaConexao(texto: string, urls: string[]) {
  for (const u of urls) {
    const url = new URL(u);
    for (const pedaco of [u, url.hostname, url.port, url.username, url.password, url.pathname.slice(1)]) {
      if (pedaco.length >= 4) expect(texto, `a saída contém "${pedaco}"`).not.toContain(pedaco);
    }
  }
}

async function contagens(b: BancoDeTeste): Promise<Record<string, number>> {
  const nomes = (await b.sql.query("select tablename from pg_tables where schemaname = 'public' order by 1")).rows.map(
    (r) => r.tablename as string,
  );
  const resultado: Record<string, number> = {};
  for (const nome of nomes) {
    resultado[nome] = (await b.sql.query(`select count(*)::int n from public."${nome}"`)).rows[0].n;
  }
  return resultado;
}

describe("copia-para-ensaio.sh", () => {
  it("copia as tabelas e as linhas para um banco vazio, sem deixar arquivo para trás", async () => {
    const origem = await banco("antigo");
    const destino = await banco("vazio");
    const r = await rodar({ ORIGEM_URL: origem.url, DESTINO_URL: destino.url });
    if (!clienteDoServidor) return recusadaPorVersao(r);
    expect(r.codigo, r.tudo).toBe(0);
    const doDestino = await contagens(destino);
    expect(doDestino).toEqual(await contagens(origem));
    expect(doDestino.leads).toBe(3);
    expect(doDestino.messages).toBe(1);
    // Os dados chegaram inteiros, não só as contagens.
    const ana = await destino.sql.query("select cpf_cnpj, company from leads where phone = $1", [
      DADOS_SENSIVEIS.telefoneAna,
    ]);
    expect(ana.rows).toEqual([{ cpf_cnpj: DADOS_SENSIVEIS.documentoAna, company: DADOS_SENSIVEIS.empresaAna }]);
    expect(r.sobrouNaTemporaria).toEqual([]);
    semDadosSensiveis(r.tudo);
    semPedacosDaConexao(r.tudo, [origem.url, destino.url]);
    expect(r.tudo).toMatch(/concluíd/i);
  });

  it("não escreve nada na origem", async () => {
    const origem = await banco("antigo");
    const destino = await banco("vazio");
    const antes = await contagens(origem);
    const tabelas = await origem.sql.query("select count(*)::int n from pg_tables where schemaname not in ('pg_catalog', 'information_schema')");
    await rodar({ ORIGEM_URL: origem.url, DESTINO_URL: destino.url });
    expect(await contagens(origem)).toEqual(antes);
    expect(
      (await origem.sql.query("select count(*)::int n from pg_tables where schemaname not in ('pg_catalog', 'information_schema')")).rows,
    ).toEqual(tabelas.rows);
  });

  it("funciona também quando o arquivo é passado como argumento", async () => {
    const origem = await banco("antigo");
    const destino = await banco("vazio");
    const r = await rodar({ ORIGEM_URL: origem.url, DESTINO_URL: destino.url }, { pelaEntrada: false });
    if (!clienteDoServidor) return recusadaPorVersao(r);
    expect(r.codigo, r.tudo).toBe(0);
    expect((await contagens(destino)).leads).toBe(3);
  });

  it("sem as variáveis, recusa e diz quais faltam", async () => {
    const r = await rodar({ ORIGEM_URL: "", DESTINO_URL: "" });
    expect(r.codigo).not.toBe(0);
    expect(r.tudo).toContain("ORIGEM_URL");
    expect(r.tudo).toContain("DESTINO_URL");
    expect(r.sobrouNaTemporaria).toEqual([]);
  });

  it("uma origem que não conecta falha no passo certo, sem usuário, senha, endereço nem nome do banco", async () => {
    const destino = await banco("vazio");
    const origem = "postgres://usuario_secreto:senha_secreta@127.0.0.1:1/banco_secreto";
    const r = await rodar({ ORIGEM_URL: origem, DESTINO_URL: destino.url });
    expect(r.codigo).not.toBe(0);
    expect(r.tudo).toMatch(/psql|pg_dump/);
    expect(r.tudo).toMatch(/código \d+/);
    semPedacosDaConexao(r.tudo, [origem, destino.url]);
    for (const segredo of ["usuario_secreto", "senha_secreta", "banco_secreto", "127.0.0.1"]) {
      expect(r.tudo).not.toContain(segredo);
    }
    expect(r.sobrouNaTemporaria).toEqual([]);
    expect(await contagens(destino)).toEqual({});
  });

  it("um destino que não conecta falha sem dados nem conexão", async () => {
    const origem = await banco("antigo");
    const destino = "postgres://usuario_secreto:senha_secreta@127.0.0.1:1/banco_secreto";
    const r = await rodar({ ORIGEM_URL: origem.url, DESTINO_URL: destino });
    expect(r.codigo).not.toBe(0);
    expect(r.tudo).toMatch(/psql|pg_restore/);
    semDadosSensiveis(r.tudo);
    semPedacosDaConexao(r.tudo, [origem.url, destino]);
    expect(r.sobrouNaTemporaria).toEqual([]);
  });

  it("um destino que já tem as tabelas reprova e mostra só tipo e nome dos objetos, nunca a linha que repetiu", async () => {
    const origem = await banco("antigo");
    const destino = await banco("vazio");
    // Um padrão de coluna com um valor: o texto do CREATE TABLE que falhar o traria.
    await origem.sql.query("alter table opt_outs alter column reason set default 'padrao-secreto-do-default'");
    const primeira = await rodar({ ORIGEM_URL: origem.url, DESTINO_URL: destino.url });
    if (!clienteDoServidor) return recusadaPorVersao(primeira);
    expect(primeira.codigo, primeira.tudo).toBe(0);
    // Segunda vez no mesmo destino: o banco recusa criar de novo e a carga esbarra num telefone que já
    // existe, e o driver põe esse telefone na mensagem (DETAIL: Key (phone)=(...)).
    await destino.sql.query("truncate leads cascade");
    await destino.sql.query("insert into leads (id, name, phone) values (999, 'Outro', $1)", [DADOS_SENSIVEIS.telefoneAna]);
    const r = await rodar({ ORIGEM_URL: origem.url, DESTINO_URL: destino.url });
    expect(r.codigo).toBe(1);
    expect(r.tudo).toMatch(/pg_restore/);
    expect(r.tudo).toMatch(/erros na restauração: \d+/);
    // Nem o texto do comando que falhou (pode ter valores) nem o do erro chegam à saída.
    expect(r.tudo).not.toMatch(/Command was|CREATE TABLE|COPY |duplicate key|DETAIL|CONTEXT/);
    expect(r.tudo).not.toContain("padrao-secreto-do-default");
    semDadosSensiveis(r.tudo);
    semPedacosDaConexao(r.tudo, [origem.url, destino.url]);
    expect(r.tudo).not.toContain("pyx_dono_teste");
    expect(r.sobrouNaTemporaria).toEqual([]);
  });

  describe("versão das ferramentas de cliente", () => {
    /** Um pg_dump e um pg_restore falsos, na frente do PATH, que dizem ser de outra versão e não fazem nada. */
    async function clienteFalso(versao: string) {
      const pasta = await pastaTemporaria();
      for (const nome of ["pg_dump", "pg_restore"]) {
        const arquivo = path.join(pasta, nome);
        await writeFile(
          arquivo,
          `#!/bin/bash\nif [ "\${1:-}" = "--version" ]; then echo "${nome} (PostgreSQL) ${versao}"; exit 0; fi\n` +
            `echo "ERRO: ${nome} falso foi chamado para copiar" >&2; exit 9\n`,
        );
        await chmod(arquivo, 0o755);
      }
      return pasta;
    }

    it("recusa de antemão quando o cliente é de outra versão que o servidor de destino, sem copiar nada nem mostrar a conexão", async () => {
      const origem = await banco("antigo");
      const destino = await banco("vazio");
      const falso = await clienteFalso(`${versaoDoServidor + 1}.0`);
      const r = await rodar({ ORIGEM_URL: origem.url, DESTINO_URL: destino.url, PATH: `${falso}:${pathComCliente()}` });
      recusadaPorVersao(r);
      expect(r.tudo).toContain(String(versaoDoServidor + 1));
      expect(r.tudo).toContain(String(versaoDoServidor));
      expect(r.tudo).not.toContain("falso foi chamado");
      semPedacosDaConexao(r.tudo, [origem.url, destino.url]);
      expect(await contagens(destino)).toEqual({});
      expect(r.sobrouNaTemporaria).toEqual([]);
    });

    it("recusa quando o cliente é mais antigo que o servidor de origem", async () => {
      const origem = await banco("antigo");
      const destino = await banco("vazio");
      // Cliente igual ao servidor de destino, mas a origem é de uma versão mais nova (simulada pelo psql falso).
      const falso = await clienteFalso(`${versaoDoServidor}.0`);
      const psql = path.join(falso, "psql");
      await writeFile(
        psql,
        `#!/bin/bash\ncase "$*" in *${new URL(origem.url).pathname.slice(1)}*) echo ${(versaoDoServidor + 1) * 10000};; *) exec ${execFileSync("bash", ["-c", "command -v psql"], { encoding: "utf8" }).trim()} "$@";; esac\n`,
      );
      await chmod(psql, 0o755);
      const r = await rodar({ ORIGEM_URL: origem.url, DESTINO_URL: destino.url, PATH: `${falso}:${pathComCliente()}` });
      recusadaPorVersao(r);
      expect(r.tudo).not.toContain("falso foi chamado");
      semPedacosDaConexao(r.tudo, [origem.url, destino.url]);
      expect(await contagens(destino)).toEqual({});
    });
  });
});
