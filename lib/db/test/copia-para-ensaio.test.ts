import { spawn } from "node:child_process";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { type BancoDeTeste, criarBancoVazio } from "./banco";
import { criarBancoAntigo, DADOS_SENSIVEIS, PEDACOS_SENSIVEIS, VALORES_SENSIVEIS } from "./banco-antigo";

const PASTA_DO_PACOTE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SCRIPT = path.join(PASTA_DO_PACOTE, "scripts/copia-para-ensaio.sh");
const bancos: BancoDeTeste[] = [];
const pastas: string[] = [];

afterEach(async () => {
  await Promise.all(bancos.splice(0).map((b) => b.destruir()));
  await Promise.all(pastas.splice(0).map((p) => rm(p, { recursive: true, force: true })));
});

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
      env: { ...process.env, TMPDIR: temporaria, ...env },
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
    expect(r.tudo).toMatch(/pg_dump/);
    expect(r.tudo).toMatch(/código \d+/);
    semPedacosDaConexao(r.tudo, [origem, destino.url]);
    for (const segredo of ["usuario_secreto", "senha_secreta", "banco_secreto", "127.0.0.1"]) {
      expect(r.tudo).not.toContain(segredo);
    }
    expect(r.sobrouNaTemporaria).toEqual([]);
    expect(await contagens(destino)).toEqual({});
  });

  it("um destino que não conecta falha na restauração, sem dados nem conexão", async () => {
    const origem = await banco("antigo");
    const destino = "postgres://usuario_secreto:senha_secreta@127.0.0.1:1/banco_secreto";
    const r = await rodar({ ORIGEM_URL: origem.url, DESTINO_URL: destino });
    expect(r.codigo).not.toBe(0);
    expect(r.tudo).toMatch(/pg_restore/);
    semDadosSensiveis(r.tudo);
    semPedacosDaConexao(r.tudo, [origem.url, destino]);
    expect(r.sobrouNaTemporaria).toEqual([]);
  });

  it("um destino que já tem as tabelas reprova e mostra só tipo e nome dos objetos, nunca a linha que repetiu", async () => {
    const origem = await banco("antigo");
    const destino = await banco("vazio");
    const primeira = await rodar({ ORIGEM_URL: origem.url, DESTINO_URL: destino.url });
    expect(primeira.codigo, primeira.tudo).toBe(0);
    // Segunda vez no mesmo destino: o banco recusa criar de novo e a carga esbarra num telefone que já
    // existe, e o driver põe esse telefone na mensagem (DETAIL: Key (phone)=(...)).
    await destino.sql.query("truncate leads cascade");
    await destino.sql.query("insert into leads (id, name, phone) values (999, 'Outro', $1)", [DADOS_SENSIVEIS.telefoneAna]);
    const r = await rodar({ ORIGEM_URL: origem.url, DESTINO_URL: destino.url });
    expect(r.codigo).toBe(1);
    expect(r.tudo).toMatch(/pg_restore/);
    expect(r.tudo).toMatch(/erros na restauração: \d+/);
    expect(r.tudo).toMatch(/CREATE TABLE public\.leads/);
    expect(r.tudo).toContain('COPY failed for table "leads"');
    expect(r.tudo).not.toMatch(/duplicate key|DETAIL|CONTEXT/);
    semDadosSensiveis(r.tudo);
    semPedacosDaConexao(r.tudo, [origem.url, destino.url]);
    expect(r.tudo).not.toContain("pyx_dono_teste");
    expect(r.sobrouNaTemporaria).toEqual([]);
  });
});
