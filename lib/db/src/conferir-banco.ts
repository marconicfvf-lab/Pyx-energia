// Conferência SOMENTE LEITURA do banco que vai receber as migrações da fase 1. Devolve um
// relatório estruturado; `scripts/conferir-banco.ts` só imprime e define o código de saída.
//
// O log do GitHub Actions é público: o relatório tem contagens e NOMES de tabelas, colunas e
// objetos, nunca valores de linhas (ver `resumo`) nem a conexão.
import pg from "pg";
import {
  compararCatalogos,
  lerCatalogo,
  SITUACAO_ACEITA,
  SITUACAO_DE_OUTRO_SISTEMA,
  SITUACOES_ACEITAS,
  type Diferenca,
} from "./catalogo-do-banco";
import { ErroDaFerramenta } from "./ferramentas-do-banco";
import { aplicarMigracoes, listarTags } from "./migrar";

const TAG_BASE = "0000_base";
const VERSAO_MINIMA_PADRAO = 160000;
const PAPEIS_DE_ACESSO_PADRAO = ["app_pyx", "plataforma_pyx"] as const;

// Os valores que as migrações sabem tratar (0006_funil_e_carteira.sql): só estes saem escritos.
const ETAPAS_CONHECIDAS = [
  "novo", "qualificacao", "fatura", "proposta", "documentos", "assinatura", "ativacao", "ganho", "perdido",
];
const ORIGENS_CONHECIDAS = ["calculator", "chat-site", "empresas", "empresas:google", "indicacao", "whatsapp"];

export type OpcoesConferencia = {
  /** O banco a conferir. Nunca é escrito. */
  url: string;
  /** Um banco VAZIO, descartável, onde a estrutura esperada é montada para a comparação. */
  referenciaUrl: string;
  /** Exige um lead com este nome criado nas últimas 24 horas. */
  leadDeTeste?: string;
  versaoMinima?: number;
  /** Os papéis que a migração 0002 cria; só se altera nos testes. */
  papeisDeAcesso?: readonly string[];
};

export type Condicao = { id: string; descricao: string; ok: boolean; mensagem: string };

type Contagem = { valor: string; leads: number };
type ForaDaLista = { valoresDistintos: number; leads: number };

export type ResumoDoBanco = {
  tabelas: { nome: string; linhas: number | null }[];
  etapas: Contagem[];
  etapasForaDaLista: ForaDaLista;
  origens: { conhecidas: Contagem[]; foraDaLista: ForaDaLista };
};

export type RelatorioConferencia = {
  passou: boolean;
  condicoes: Condicao[];
  /** As diferenças que reprovam. */
  diferencas: Diferenca[];
  /** As que não impedem a migração (ver SITUACOES_ACEITAS): aparecem no relatório, não reprovam. */
  diferencasAceitas: Diferenca[];
  /**
   * As tabelas de outro sistema que dividem o banco e se a segurança por linha está ligada nelas.
   * A migração não toca nelas; a informação serve para o dono conferir a proteção dos dados.
   */
  outrosSistemas: { tabela: string; segurancaPorLinha: boolean }[];
  /** A migração mais nova registrada no destino (ou a base, se não há histórico). */
  tagDeReferencia: string;
  resumo: ResumoDoBanco;
};

/**
 * Abre o destino numa transação que o próprio PostgreSQL impede de escrever. Não há `commit`:
 * quem usa a conexão só lê e a encerra.
 */
export async function abrirSomenteLeitura(url: string): Promise<pg.Client> {
  const c = new pg.Client({ connectionString: url });
  // Uma conexão derrubada no meio emitiria 'error' sem ouvinte e imprimiria a mensagem do driver.
  c.on("error", () => {});
  await c.connect().catch(async (erro) => {
    await c.end().catch(() => {});
    throw erro;
  });
  try {
    await c.query("begin transaction read only");
    await c.query("set local lock_timeout = '5s'");
    await c.query("set local statement_timeout = '120s'");
    // Nomes sempre qualificados, iguais no destino e na referência.
    await c.query("set local search_path = pg_catalog");
  } catch (erro) {
    await c.end().catch(() => {});
    throw erro;
  }
  return c;
}

function identificador(nome: string): string {
  return `"${nome.replace(/"/g, '""')}"`;
}

function mesmoBanco(a: string, b: string): boolean {
  try {
    const x = new URL(a);
    const y = new URL(b);
    const porta = (u: URL) => u.port || "5432";
    return (
      x.hostname.toLowerCase() === y.hostname.toLowerCase() &&
      porta(x) === porta(y) &&
      decodeURIComponent(x.pathname) === decodeURIComponent(y.pathname)
    );
  } catch {
    return a === b;
  }
}

type Fatos = {
  versaoNumero: number;
  versaoTexto: string;
  donoDeLeads: { dono: string; atual: string } | null;
  podeCriarPapeis: boolean;
  tags: string[];
  papeis: { nome: string; privilegios: string[] }[];
  leadDeTesteEncontrado: boolean | null;
  resumo: ResumoDoBanco;
};

async function contarLeadsPorValor(c: pg.Client, expressao: string): Promise<Contagem[]> {
  const { rows } = await c.query(
    `select ${expressao} as valor, count(*)::int as n from public.leads group by 1`,
  );
  return rows.map((r) => ({ valor: String(r.valor ?? ""), leads: r.n as number }));
}

/** Agrupa pelo que está na lista conhecida; o resto vira só contagem. */
function separarPelaLista(contagens: Contagem[], conhecidas: string[]) {
  const dentro = contagens.filter((c) => conhecidas.includes(c.valor));
  const fora = contagens.filter((c) => !conhecidas.includes(c.valor));
  return {
    dentro: dentro.sort((a, b) => conhecidas.indexOf(a.valor) - conhecidas.indexOf(b.valor)),
    fora: {
      valoresDistintos: fora.length,
      leads: fora.reduce((soma, c) => soma + c.leads, 0),
    } satisfies ForaDaLista,
  };
}

async function lerResumo(c: pg.Client): Promise<ResumoDoBanco> {
  const tabelas: ResumoDoBanco["tabelas"] = [];
  const lista = await c.query(
    `select c.relname as nome, has_table_privilege(c.oid, 'select') as pode
       from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind in ('r', 'p') order by 1`,
  );
  for (const t of lista.rows) {
    let linhas: number | null = null;
    if (t.pode) {
      linhas = (await c.query(`select count(*)::int as n from public.${identificador(t.nome)}`)).rows[0].n;
    }
    tabelas.push({ nome: t.nome, linhas });
  }
  const colunas = await c.query(
    `select count(*)::int as n from pg_attribute
      where attrelid = to_regclass('public.leads') and attname in ('stage', 'source') and not attisdropped`,
  );
  const temEtapaEOrigem = colunas.rows[0].n === 2 && tabelas.some((t) => t.nome === "leads" && t.linhas !== null);
  if (!temEtapaEOrigem) {
    return {
      tabelas,
      etapas: [],
      etapasForaDaLista: { valoresDistintos: 0, leads: 0 },
      origens: { conhecidas: [], foraDaLista: { valoresDistintos: 0, leads: 0 } },
    };
  }
  const etapas = separarPelaLista(await contarLeadsPorValor(c, "stage::text"), ETAPAS_CONHECIDAS);
  // A origem tem o formato "<origem> | utm_source=x ...": só a parte antes do " | " é comparada.
  const origens = separarPelaLista(
    await contarLeadsPorValor(c, "split_part(source, ' | ', 1)"),
    ORIGENS_CONHECIDAS,
  );
  return {
    tabelas,
    etapas: etapas.dentro,
    etapasForaDaLista: etapas.fora,
    origens: { conhecidas: origens.dentro, foraDaLista: origens.fora },
  };
}

async function lerFatos(c: pg.Client, opcoes: OpcoesConferencia, papeis: readonly string[]): Promise<Fatos> {
  const versao = (
    await c.query("select current_setting('server_version_num')::int as numero, current_setting('server_version') as texto")
  ).rows[0];
  const dono = (
    await c.query(
      `select pg_get_userbyid(relowner) as dono, current_user as atual
         from pg_class where oid = to_regclass('public.leads')`,
    )
  ).rows[0] as { dono: string; atual: string } | undefined;
  const createrole = (await c.query("select rolcreaterole as pode from pg_roles where rolname = current_user"))
    .rows[0];
  const historico = await c.query("select to_regclass('public.migracoes_aplicadas') as t");
  const tags = historico.rows[0].t
    ? (await c.query("select tag from public.migracoes_aplicadas order by tag")).rows.map((r) => r.tag as string)
    : [];
  const papeisExistentes = await c.query(
    `select r.rolname as nome, r.rolsuper, r.rolcanlogin, r.rolbypassrls, r.rolcreaterole, r.rolcreatedb,
            r.rolreplication, exists (select 1 from pg_auth_members m where m.member = r.oid) as membro
       from pg_roles r where r.rolname = any($1::text[]) order by 1`,
    [[...papeis]],
  );
  const privilegios = (r: Record<string, unknown>) =>
    [
      r.rolcanlogin && "login",
      r.rolsuper && "superusuário",
      r.rolbypassrls && "BYPASSRLS",
      r.rolcreaterole && "CREATEROLE",
      r.rolcreatedb && "CREATEDB",
      r.rolreplication && "replicação",
      r.membro && "membro de outro papel",
    ].filter((p): p is string => typeof p === "string");
  let leadDeTesteEncontrado: boolean | null = null;
  if (opcoes.leadDeTeste !== undefined) {
    leadDeTesteEncontrado = dono
      ? (
          await c.query(
            "select 1 from public.leads where name = $1 and created_at >= now() - interval '24 hours' limit 1",
            [opcoes.leadDeTeste],
          )
        ).rows.length > 0
      : false;
  }
  return {
    versaoNumero: versao.numero,
    versaoTexto: String(versao.texto).split(" ")[0],
    donoDeLeads: dono ?? null,
    podeCriarPapeis: Boolean(createrole?.pode),
    tags,
    papeis: papeisExistentes.rows
      .map((r) => ({ nome: r.nome as string, privilegios: privilegios(r) }))
      .filter((p) => p.privilegios.length > 0),
    leadDeTesteEncontrado,
    resumo: await lerResumo(c),
  };
}

/** O banco de referência precisa ser inédito: o que já tem não entra na comparação por engano. */
async function exigirReferenciaVazia(url: string): Promise<void> {
  const c = new pg.Client({ connectionString: url });
  c.on("error", () => {});
  await c.connect();
  try {
    const r = await c.query(
      `select count(*)::int as n from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname in ('public', 'app') and c.relkind in ('r', 'p', 'v', 'm', 'S', 'f')`,
    );
    if (r.rows[0].n > 0) {
      throw new ErroDaFerramenta(
        "O banco de REFERENCIA_URL não está vazio: ele precisa ser um banco novo, sem tabelas em public. Nada foi comparado.",
      );
    }
  } finally {
    await c.end().catch(() => {});
  }
}

async function catalogoDaReferencia(url: string, ate: string) {
  await exigirReferenciaVazia(url);
  try {
    await aplicarMigracoes(url, { ate });
  } catch (erro) {
    const codigo = (erro as { code?: unknown }).code;
    if (typeof codigo === "string") throw erro; // erro do driver (conexão): sem mensagem
    throw new ErroDaFerramenta(
      `Não foi possível montar o banco de referência até ${ate}: ${erro instanceof Error ? erro.message : "erro"}`,
    );
  }
  const c = await abrirSomenteLeitura(url);
  try {
    return await lerCatalogo(c);
  } finally {
    await c.query("rollback").catch(() => {});
    await c.end().catch(() => {});
  }
}

export async function conferirBanco(opcoes: OpcoesConferencia): Promise<RelatorioConferencia> {
  if (!opcoes.url) throw new ErroDaFerramenta("A conexão do banco a conferir não foi informada.");
  if (!opcoes.referenciaUrl) throw new ErroDaFerramenta("A conexão do banco de referência não foi informada.");
  if (mesmoBanco(opcoes.url, opcoes.referenciaUrl)) {
    throw new ErroDaFerramenta(
      "REFERENCIA_URL aponta para o mesmo banco que DATABASE_URL. A referência é escrita pela ferramenta: use um banco vazio e descartável. Nada foi feito.",
    );
  }
  const papeisDeAcesso = opcoes.papeisDeAcesso ?? PAPEIS_DE_ACESSO_PADRAO;
  const versaoMinima = opcoes.versaoMinima ?? VERSAO_MINIMA_PADRAO;

  const destino = await abrirSomenteLeitura(opcoes.url);
  let fatos: Fatos;
  let catalogoDoDestino;
  try {
    fatos = await lerFatos(destino, opcoes, papeisDeAcesso);
    catalogoDoDestino = await lerCatalogo(destino);
  } finally {
    await destino.query("rollback").catch(() => {});
    await destino.end().catch(() => {});
  }

  const tagsConhecidas = new Set(await listarTags());
  const desconhecidas = fatos.tags.filter((t) => !tagsConhecidas.has(t));
  const tagDeReferencia = fatos.tags.filter((t) => tagsConhecidas.has(t)).at(-1) ?? TAG_BASE;
  const alemDaBase = tagDeReferencia !== TAG_BASE;

  const condicoes: Condicao[] = [];
  const principalDaVersao = Math.floor(fatos.versaoNumero / 10000);
  condicoes.push({
    id: "versao",
    descricao: "PostgreSQL na versão mínima",
    ok: fatos.versaoNumero >= versaoMinima,
    mensagem:
      fatos.versaoNumero >= versaoMinima
        ? `PostgreSQL ${fatos.versaoTexto}.`
        : `O banco é PostgreSQL ${fatos.versaoTexto} (${principalDaVersao}), mas as migrações exigem PostgreSQL ${Math.floor(versaoMinima / 10000)} ou mais novo.`,
  });

  const dono = fatos.donoDeLeads;
  condicoes.push({
    id: "dono",
    descricao: "o usuário da conexão é dono de leads",
    ok: dono !== null && dono.dono === dono.atual,
    mensagem: !dono
      ? "A tabela leads não existe: não há esquema atual para conferir."
      : dono.dono === dono.atual
        ? "O usuário da conexão é o dono da tabela leads."
        : "A tabela leads pertence a outro papel que não o da conexão. Rode com o papel que é dono das tabelas e que a API usa.",
  });

  condicoes.push({
    id: "createrole",
    descricao: "o usuário da conexão tem CREATEROLE",
    ok: fatos.podeCriarPapeis,
    mensagem: fatos.podeCriarPapeis
      ? "O usuário da conexão tem CREATEROLE."
      : "O usuário da conexão não tem CREATEROLE: a migração cria os papéis app_pyx e plataforma_pyx.",
  });

  // Depois da base os dois papéis existem por desenho (a migração 0002 os cria).
  if (!alemDaBase) {
    condicoes.push({
      id: "papeis",
      descricao: "os papéis de acesso não existem com privilégios",
      ok: fatos.papeis.length === 0,
      mensagem:
        fatos.papeis.length === 0
          ? "Os papéis app_pyx e plataforma_pyx não existem com privilégios."
          : fatos.papeis
              .map((p) => `O papel ${p.nome} já existe com privilégios (${p.privilegios.join(", ")}): a migração recusa.`)
              .join(" "),
    });
  }

  let diferencas: Diferenca[] = [];
  let diferencasAceitas: Diferenca[] = [];
  let outrosSistemas: RelatorioConferencia["outrosSistemas"] = [];
  if (desconhecidas.length > 0) {
    condicoes.push({
      id: "estrutura",
      descricao: "a estrutura é a esperada",
      ok: false,
      mensagem: `${desconhecidas.length} migração(ões) registrada(s) no banco não existe(m) na pasta de migrações deste código: o banco está à frente ou é de outra versão. A estrutura não foi comparada.`,
    });
  } else {
    const catalogoDaRef = await catalogoDaReferencia(opcoes.referenciaUrl, tagDeReferencia);
    const todas = compararCatalogos(catalogoDoDestino, catalogoDaRef);
    diferencas = todas.filter((d) => !SITUACOES_ACEITAS.includes(d.situacao));
    diferencasAceitas = todas.filter((d) => SITUACOES_ACEITAS.includes(d.situacao));
    outrosSistemas = diferencasAceitas
      .filter((d) => d.tipo === "tabela" && d.situacao === SITUACAO_DE_OUTRO_SISTEMA)
      .map((d) => ({
        tabela: d.objeto,
        segurancaPorLinha: /ativada=true/.test(catalogoDoDestino.get(`segurança por linha|${d.objeto}`)?.definicao ?? ""),
      }));
    const aceitas =
      diferencasAceitas.length > 0
        ? ` Há ${diferencasAceitas.length} diferença(s) aceita(s), que não impede(m) a migração; veja a lista abaixo.`
        : "";
    condicoes.push({
      id: "estrutura",
      descricao: `a estrutura é igual à de ${tagDeReferencia}`,
      ok: diferencas.length === 0,
      mensagem:
        diferencas.length === 0
          ? diferencasAceitas.length === 0
            ? `A estrutura é igual à de ${tagDeReferencia}.`
            : `A estrutura é a de ${tagDeReferencia}.${aceitas}`
          : `A estrutura difere de ${tagDeReferencia} em ${diferencas.length} ponto(s); veja a lista abaixo.${aceitas}`,
    });
  }

  if (opcoes.leadDeTeste !== undefined) {
    const achou = fatos.leadDeTesteEncontrado === true;
    condicoes.push({
      id: "lead-de-teste",
      descricao: "existe o lead de teste criado nas últimas 24 horas",
      ok: achou,
      mensagem: achou
        ? `Lead de teste "${opcoes.leadDeTeste}" encontrado (criado nas últimas 24 horas).`
        : `Lead de teste "${opcoes.leadDeTeste}" não encontrado entre os criados nas últimas 24 horas.`,
    });
  }

  return {
    passou: condicoes.every((c) => c.ok),
    condicoes,
    diferencas,
    diferencasAceitas,
    outrosSistemas,
    tagDeReferencia,
    resumo: fatos.resumo,
  };
}

function listaDe(contagens: Contagem[]): string {
  return contagens.map((c) => `${c.valor} ${c.leads}`).join(", ");
}

/** O texto do relatório para o terminal e o log: contagens e nomes, nenhuma linha do banco. */
export function formatarRelatorio(r: RelatorioConferencia): string {
  const linhas: string[] = ["Conferência do banco (somente leitura)", ""];
  for (const c of r.condicoes) {
    linhas.push(`[${c.ok ? "OK" : "FALHOU"}] ${c.descricao}: ${c.mensagem}`);
  }
  if (r.diferencas.length > 0) {
    linhas.push("", `Diferenças de estrutura em relação a ${r.tagDeReferencia}:`);
    for (const d of r.diferencas) linhas.push(`  - ${d.tipo} ${d.objeto}: ${d.situacao}`);
  }
  const jaLigadas = r.diferencasAceitas.filter((d) => d.situacao === SITUACAO_ACEITA);
  if (jaLigadas.length > 0) {
    linhas.push(
      "",
      "Diferenças aceitas (não impedem a migração: o dono das tabelas não é afetado, e a migração liga a segurança por linha de qualquer forma):",
    );
    for (const d of jaLigadas) linhas.push(`  - ${d.tipo} ${d.objeto}: ${d.situacao}`);
  }
  const deOutroSistema = r.diferencasAceitas.filter((d) => d.situacao === SITUACAO_DE_OUTRO_SISTEMA);
  if (deOutroSistema.length > 0) {
    linhas.push(
      "",
      "Diferenças aceitas, de outro sistema que divide o banco (não impedem a migração: ela não toca nesses objetos):",
    );
    for (const d of deOutroSistema) linhas.push(`  - ${d.tipo} ${d.objeto}: ${d.situacao}`);
  }
  if (r.outrosSistemas.length > 0) {
    linhas.push("", "Proteção das tabelas de outro sistema (para o dono conferir; a migração não muda isto):");
    for (const t of r.outrosSistemas) {
      linhas.push(`  - ${t.tabela}: segurança por linha ${t.segurancaPorLinha ? "ligada" : "desligada"}`);
    }
  }
  linhas.push("", "Tabelas de public e linhas:");
  for (const t of r.resumo.tabelas) {
    linhas.push(`  ${t.nome}: ${t.linhas === null ? "sem permissão para contar" : t.linhas}`);
  }
  const foraDaLista = (f: ForaDaLista) =>
    f.valoresDistintos > 0 ? `; fora da lista: ${f.valoresDistintos} valores distintos, ${f.leads} linhas` : "";
  linhas.push(
    "",
    `Leads por etapa (stage): ${listaDe(r.resumo.etapas) || "nenhuma"}${foraDaLista(r.resumo.etapasForaDaLista)}`,
    `Leads por origem (source): ${listaDe(r.resumo.origens.conhecidas) || "nenhuma"}${foraDaLista(r.resumo.origens.foraDaLista)}`,
    "",
  );
  const reprovadas = r.condicoes.filter((c) => !c.ok).length;
  linhas.push(
    r.passou
      ? "Resultado: APROVADO. Todas as condições passaram."
      : `Resultado: REPROVADO. ${reprovadas} condição(ões) falhou(aram).`,
  );
  return linhas.join("\n");
}
