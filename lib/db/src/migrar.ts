import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { enderecoDeBanco, ErroDeMigracao, textoDeErroDaMigracao, urlDeFerramenta } from "./ferramentas-do-banco";

const PASTA_PADRAO = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../migrations",
);
const TAG_BASE = "0000_base";
const SEPARADOR_DRIZZLE = /-->\s*statement-breakpoint/g;
const CHAVE_BLOQUEIO = 7_203_001;

const CRIAR_TABELA = `create table if not exists public.migracoes_aplicadas (
  tag text primary key,
  aplicada_em timestamptz not null default now()
)`;

const PADRAO_LOCK_TIMEOUT = /^[1-9]\d*(ms|s|min)$/;
const LOCK_TIMEOUT_PADRAO = "5s";
const LOCK_NAO_DISPONIVEL = "55P03";

// Uma migração que espera uma trava exclusiva numa tabela ocupada faz toda requisição de
// produção entrar na fila atrás dela: melhor desistir logo e tentar de novo.
function lerLockTimeout(informado: string | undefined = process.env.MIGRAR_LOCK_TIMEOUT): string {
  const valor = informado?.trim() || LOCK_TIMEOUT_PADRAO;
  if (!PADRAO_LOCK_TIMEOUT.test(valor)) {
    throw new Error(
      `MIGRAR_LOCK_TIMEOUT="${valor}" é inválido: use um número maior que zero seguido de ms, s ou min (por exemplo 5s; zero desliga o limite). Nada foi aplicado.`,
    );
  }
  return valor;
}

export type OpcoesMigracao = { ate?: string; pasta?: string };

function literalDeTexto(valor: string): string {
  return `'${valor.replace(/'/g, "''")}'`;
}

/** O arquivo sem os separadores do drizzle, como o executor o envia ao banco. */
function sqlDoArquivo(conteudo: string): string {
  return conteudo.replace(SEPARADOR_DRIZZLE, "");
}

/**
 * As instruções de uma migração, na ordem em que o executor as envia. Quem imprime e quem aplica
 * usam esta mesma montagem, para o SQL impresso não se afastar do que o executor faz.
 */
function instrucoesDaMigracao(tag: string, conteudo: string, lockTimeout: string) {
  return {
    abrir: "begin",
    // Validado por lerLockTimeout: só dígitos e uma unidade conhecida.
    esperar: `set local lock_timeout = '${lockTimeout}'`,
    corpo: sqlDoArquivo(conteudo),
    registrar: `insert into public.migracoes_aplicadas (tag) values (${literalDeTexto(tag)})`,
    fechar: "commit",
  };
}

async function resolverArquivo(pasta: string, tag: string): Promise<string> {
  const arquivos = await listarArquivos(pasta);
  const arquivo = arquivos.find((a) => a.replace(/\.sql$/, "") === tag);
  if (!arquivo) throw new Error(`Migração "${tag}" não existe em ${pasta}`);
  return path.join(pasta, arquivo);
}

/**
 * O SQL que aplica uma migração como o executor a aplicaria, num texto só: valem tanto para
 * `psql -v ON_ERROR_STOP=1 -f` quanto para o protocolo simples de um driver. Não abre conexão.
 * Cada chamada aplica exatamente uma tag: cria o histórico se faltar, e a migração e o registro dela
 * vão na mesma transação.
 */
export async function imprimirMigracao(
  tag: string,
  opcoes: { pasta?: string; lockTimeout?: string } = {},
): Promise<string> {
  const lockTimeout = lerLockTimeout(opcoes.lockTimeout ?? process.env.MIGRAR_LOCK_TIMEOUT);
  const arquivo = await resolverArquivo(opcoes.pasta ?? PASTA_PADRAO, tag);
  const i = instrucoesDaMigracao(tag, await readFile(arquivo, "utf8"), lockTimeout);
  const corpo = i.corpo.trimEnd();
  return [
    `${CRIAR_TABELA};`,
    `${i.abrir};`,
    `${i.esperar};`,
    corpo.endsWith(";") ? corpo : `${corpo}\n;`,
    `${i.registrar};`,
    `${i.fechar};`,
    "",
  ].join("\n");
}

async function comCliente<T>(
  url: string,
  fn: (c: pg.Client) => Promise<T>,
): Promise<T> {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    return await fn(c);
  } finally {
    await c.end();
  }
}

/** As tags (nome do arquivo sem `.sql`) da pasta de migrações, em ordem. */
export async function listarTags(pasta: string = PASTA_PADRAO): Promise<string[]> {
  return (await listarArquivos(pasta)).map((a) => a.replace(/\.sql$/, ""));
}

async function listarArquivos(pasta: string): Promise<string[]> {
  const nomes = await readdir(pasta);
  return nomes.filter((n) => /^\d{4}_.+\.sql$/.test(n)).sort();
}

// Migrar com outro papel "funciona" e quebra depois: o código antigo grava sem contexto
// nas colunas novas e a API não consegue assumir app_pyx nem plataforma_pyx.
async function exigirDonoDasTabelas(c: pg.Client): Promise<void> {
  const { rows } = await c.query(
    `select pg_get_userbyid(relowner) as dono, current_user as atual
       from pg_class where oid = to_regclass('public.leads')`,
  );
  const linha = rows[0] as { dono: string; atual: string } | undefined;
  if (linha && linha.dono !== linha.atual) {
    throw new Error(
      `A tabela leads pertence ao papel "${linha.dono}", mas a migração está rodando como "${linha.atual}". ` +
        "Rode as migrações com o mesmo papel que é dono das tabelas e que a API usa. Nada foi aplicado.",
    );
  }
}

export async function aplicarMigracoes(
  url: string,
  opcoes: OpcoesMigracao = {},
): Promise<string[]> {
  const lockTimeout = lerLockTimeout();
  const pasta = opcoes.pasta ?? PASTA_PADRAO;
  const arquivos = await listarArquivos(pasta);
  const tags = arquivos.map((a) => a.replace(/\.sql$/, ""));
  if (opcoes.ate && !tags.includes(opcoes.ate)) {
    throw new Error(`Migração "${opcoes.ate}" não existe em ${pasta}`);
  }
  const alvo = opcoes.ate ? arquivos.slice(0, tags.indexOf(opcoes.ate) + 1) : arquivos;

  return comCliente(url, async (c) => {
    await c.query("select pg_advisory_lock($1)", [CHAVE_BLOQUEIO]);
    try {
      await exigirDonoDasTabelas(c);
      await c.query(CRIAR_TABELA);
      const feitas = new Set(
        (await c.query("select tag from public.migracoes_aplicadas")).rows.map(
          (r) => r.tag as string,
        ),
      );
      const aplicadas: string[] = [];
      for (const arquivo of alvo) {
        const tag = arquivo.replace(/\.sql$/, "");
        if (feitas.has(tag)) continue;
        const i = instrucoesDaMigracao(
          tag,
          await readFile(path.join(pasta, arquivo), "utf8"),
          lockTimeout,
        );
        await c.query(i.abrir);
        try {
          await c.query(i.esperar);
          await c.query(i.corpo);
          await c.query(i.registrar);
          await c.query(i.fechar);
        } catch (erro) {
          await c.query("rollback").catch(() => {});
          if ((erro as { code?: unknown }).code === LOCK_NAO_DISPONIVEL) {
            throw new Error(
              `A migração ${tag} estourou o tempo limite de espera por uma trava (${lockTimeout}): ` +
                "uma tabela que ela altera está em uso. Nada foi aplicado desta migração e ela não foi registrada. " +
                "Tente de novo em um momento mais calmo ou aumente MIGRAR_LOCK_TIMEOUT.",
            );
          }
          // O erro do driver vai em `cause`: a linha de comando não imprime a mensagem dele.
          throw new ErroDeMigracao(
            tag,
            `Falha ao aplicar ${tag}: ${erro instanceof Error ? erro.message : String(erro)}`,
            erro,
          );
        }
        aplicadas.push(tag);
      }
      return aplicadas;
    } finally {
      await c.query("select pg_advisory_unlock($1)", [CHAVE_BLOQUEIO]).catch(() => {});
    }
  });
}

export async function marcarBase(url: string): Promise<void> {
  await comCliente(url, async (c) => {
    await c.query("select pg_advisory_lock($1)", [CHAVE_BLOQUEIO]);
    try {
      const leads = await c.query("select to_regclass('public.leads') as t");
      if (!leads.rows[0].t) {
        throw new Error("Tabela leads não existe: não há esquema atual para marcar como base");
      }
      await c.query(CRIAR_TABELA);
      const n = await c.query("select count(*)::int as n from public.migracoes_aplicadas");
      if (n.rows[0].n > 0) {
        throw new Error("Já existem migrações registradas: marcar a base não se aplica");
      }
      await c.query("insert into public.migracoes_aplicadas (tag) values ($1)", [TAG_BASE]);
    } finally {
      await c.query("select pg_advisory_unlock($1)", [CHAVE_BLOQUEIO]).catch(() => {});
    }
  });
}

export async function migracoesAplicadas(
  url: string | undefined = process.env.DATABASE_URL,
): Promise<string[]> {
  if (!url) throw new Error("DATABASE_URL must be set.");
  return comCliente(url, async (c) => {
    const existe = await c.query("select to_regclass('public.migracoes_aplicadas') as t");
    if (!existe.rows[0].t) return [];
    const r = await c.query("select tag from public.migracoes_aplicadas order by tag");
    return r.rows.map((x) => x.tag as string);
  });
}

async function cli(argv: string[]): Promise<void> {
  const k = argv.indexOf("--imprimir");
  if (k >= 0) {
    const tag = argv[k + 1];
    if (!tag || tag.startsWith("--")) throw new Error("--imprimir exige uma tag");
    process.stdout.write(await imprimirMigracao(tag));
    return;
  }
  const informada = process.env.DATABASE_URL;
  if (!informada) throw new Error("DATABASE_URL must be set.");
  // Só na linha de comando: criptografa como o psql (ver urlDeFerramenta). A API não passa por aqui.
  const url = urlDeFerramenta(enderecoDeBanco(informada, "DATABASE_URL"));
  if (argv.includes("--marcar-base")) {
    await marcarBase(url);
    console.log(`${TAG_BASE} marcada como aplicada (nada foi executado).`);
    return;
  }
  // Para o fluxo do GitHub: a primeira vez em um banco antigo marca a base; as seguintes (inclusive a
  // repetição depois de uma trava) só migram, sem tentar marcar de novo.
  if (argv.includes("--marcar-base-se-sem-historico") && (await migracoesAplicadas(url)).length === 0) {
    await marcarBase(url);
    console.log(`${TAG_BASE} marcada como aplicada (nada foi executado).`);
  }
  const i = argv.indexOf("--ate");
  const ate = i >= 0 ? argv[i + 1] : undefined;
  if (i >= 0 && !ate) throw new Error("--ate exige uma tag");
  const aplicadas = await aplicarMigracoes(url, { ate });
  console.log(
    aplicadas.length ? `Aplicadas: ${aplicadas.join(", ")}` : "Nada a aplicar.",
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  cli(process.argv.slice(2)).catch((erro) => {
    console.error(textoDeErroDaMigracao(erro));
    process.exit(1);
  });
}
