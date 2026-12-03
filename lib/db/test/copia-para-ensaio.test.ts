import { execFileSync, spawn } from "node:child_process";
import { chmod, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { type BancoDeTeste, conectar, criarBancoVazio, urlDeAdministracao } from "./banco";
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

  it("objetos de outro sistema (prefixo radar_) não vão para o ensaio: nem tabela, nem linhas, nem função", async () => {
    const origem = await banco("antigo");
    const destino = await banco("vazio");
    // Criados pelo usuário da conexão, como em produção, onde ele lê as tabelas do outro sistema.
    // Lá a estrutura delas usa extensões e papéis que o banco descartável não tem; por isso ficam de fora.
    const dono = await conectar(origem.url);
    try {
      await dono.query("create table radar_leads (id serial primary key, nome text)");
      await dono.query("insert into radar_leads (nome) values ('linha do radar'), ('outra linha')");
      await dono.query("create index radar_leads_nome_idx on radar_leads (nome)");
      await dono.query("create function radar_is_user() returns boolean language sql as 'select true'");
      await dono.query("alter table radar_leads enable row level security");
      await dono.query("create policy radar_leads_ler on radar_leads for select using (radar_is_user())");
    } finally {
      await dono.end();
    }
    const r = await rodar({ ORIGEM_URL: origem.url, DESTINO_URL: destino.url });
    if (!clienteDoServidor) return recusadaPorVersao(r);
    expect(r.codigo, r.tudo).toBe(0);
    const doDestino = await contagens(destino);
    expect(Object.keys(doDestino).filter((nome) => nome.startsWith("radar_"))).toEqual([]);
    expect(doDestino.leads).toBe(3);
    const sobras = await destino.sql.query(
      `select proname as nome from pg_proc where proname like 'radar\\_%'
       union all select relname from pg_class where relname like 'radar\\_%'`,
    );
    expect(sobras.rows).toEqual([]);
    expect((await contagens(origem)).radar_leads).toBe(2);
    expect(r.tudo).not.toContain("linha do radar");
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
    // O objeto que falhou aparece por tipo e nome, sem o dono.
    expect(r.tudo).toMatch(/from TOC entry \d+; \d+ \d+ TABLE leads\b/);
    expect(r.tudo).not.toMatch(/TABLE leads \S/);
    // Nem o texto do comando que falhou (pode ter valores) nem o do erro chegam à saída.
    expect(r.tudo).not.toMatch(/Command was|CREATE TABLE|COPY |duplicate key|DETAIL|CONTEXT/);
    expect(r.tudo).not.toContain("padrao-secreto-do-default");
    semDadosSensiveis(r.tudo);
    semPedacosDaConexao(r.tudo, [origem.url, destino.url]);
    expect(r.tudo).not.toContain("pyx_dono_teste");
    expect(r.sobrouNaTemporaria).toEqual([]);
  });

  it("lista só os objetos que falharam: o que restaurou bem não aparece como erro", async () => {
    const origem = await banco("antigo");
    const destino = await banco("vazio");
    await destino.sql.query("create table public.opt_outs (id int)");
    const r = await rodar({ ORIGEM_URL: origem.url, DESTINO_URL: destino.url });
    if (!clienteDoServidor) return recusadaPorVersao(r);
    expect(r.codigo).toBe(1);
    expect(r.tudo).toMatch(/from TOC entry \d+; \d+ \d+ TABLE opt_outs\b/);
    expect(r.tudo).not.toMatch(/TABLE (leads|messages|campaigns)\b/);
    expect(r.tudo).not.toContain("pyx_dono_teste");
    semDadosSensiveis(r.tudo);
  });

  it("aceita parâmetros de conexão que o libpq não conhece (como os da Vercel e do Supabase) sem os mostrar", async () => {
    const origem = await banco("antigo");
    const destino = await banco("vazio");
    const r = await rodar({
      ORIGEM_URL: `${origem.url}?sslmode=prefer&supa=base-pooler.x&uselibpqcompat=true`,
      DESTINO_URL: `${destino.url}?pgbouncer=true`,
    });
    if (!clienteDoServidor) return recusadaPorVersao(r);
    expect(r.codigo, r.tudo).toBe(0);
    expect((await contagens(destino)).leads).toBe(3);
    expect(r.tudo).toContain("supa");
    expect(r.tudo).not.toContain("base-pooler.x");
    semPedacosDaConexao(r.tudo, [origem.url, destino.url]);
  });

  describe("valor colado com o nome da variável ou entre aspas", () => {
    async function puro(valor: string) {
      const script = await readFile(SCRIPT, "utf8");
      const m = script.match(/# inicio: limpeza da url\n([\s\S]*?)# fim: limpeza da url/);
      expect(m, "marcadores da limpeza não encontrados no script").not.toBeNull();
      return execFileSync("bash", ["-c", `${m![1]}\nvalor_puro "$1"`, "bash", valor], { encoding: "utf8" }).replace(/\n$/, "");
    }
    const url = "postgres://u:p%40ss@host.exemplo:5432/banco?sslmode=require";

    it("o valor puro fica como está", async () => {
      expect(await puro(url)).toBe(url);
    });
    it("tira NOME= e as aspas em volta, como alguns painéis copiam", async () => {
      expect(await puro(`POSTGRES_URL_NON_POOLING="${url}"`)).toBe(url);
      expect(await puro(`POSTGRES_URL_NON_POOLING=${url}`)).toBe(url);
      expect(await puro(`"${url}"`)).toBe(url);
      expect(await puro(`'${url}'`)).toBe(url);
    });
    it("apara espaço e quebra de linha nas pontas", async () => {
      expect(await puro(`  ${url}\n`)).toBe(url);
      expect(await puro(` NOME="${url}" \n`)).toBe(url);
    });
  });

  it("copia também quando a origem veio no formato NOME=\"valor\"", async () => {
    const origem = await banco("antigo");
    const destino = await banco("vazio");
    const r = await rodar({ ORIGEM_URL: `POSTGRES_URL_NON_POOLING="${origem.url}"\n`, DESTINO_URL: destino.url });
    if (!clienteDoServidor) return recusadaPorVersao(r);
    expect(r.codigo, r.tudo).toBe(0);
    expect((await contagens(destino)).leads).toBe(3);
    semPedacosDaConexao(r.tudo, [origem.url, destino.url]);
  });

  describe("limpeza dos parâmetros da conexão", () => {
    async function limpar(url: string) {
      const script = await readFile(SCRIPT, "utf8");
      const m = script.match(/# inicio: limpeza da url\n([\s\S]*?)# fim: limpeza da url/);
      expect(m, "marcadores da limpeza não encontrados no script").not.toBeNull();
      const rodar = (chamada: string) =>
        execFileSync("bash", ["-c", `${m![1]}\n${chamada} "$1"`, "bash", url], { encoding: "utf8" });
      return { url: rodar("url_para_libpq").trim(), chaves: rodar("chaves_descartadas").trim() };
    }
    const base = "postgres://u:p%40ss@host.exemplo:5432/banco";

    it("sem parâmetros fica como está", async () => {
      expect(await limpar(base)).toEqual({ url: base, chaves: "" });
    });
    it("só parâmetros conhecidos ficam como estão", async () => {
      const url = `${base}?sslmode=require&connect_timeout=5&application_name=pyx`;
      expect(await limpar(url)).toEqual({ url, chaves: "" });
    });
    it("tira o desconhecido do começo, do meio e do fim, e só ele", async () => {
      expect((await limpar(`${base}?supa=x&sslmode=require`)).url).toBe(`${base}?sslmode=require`);
      expect((await limpar(`${base}?sslmode=require&pgbouncer=true&connect_timeout=5`)).url).toBe(
        `${base}?sslmode=require&connect_timeout=5`,
      );
      const fim = await limpar(`${base}?sslmode=require&uselibpqcompat=true`);
      expect(fim).toEqual({ url: `${base}?sslmode=require`, chaves: "uselibpqcompat" });
    });
    it("sem nenhum conhecido some o ponto de interrogação e as chaves tiradas vêm sem os valores", async () => {
      const r = await limpar(`${base}?supa=base-pooler.x&pgbouncer=true`);
      expect(r.url).toBe(base);
      expect(r.chaves).toBe("supa pgbouncer");
    });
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
