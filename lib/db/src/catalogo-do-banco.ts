// Fotografia do catálogo do esquema `public` (e das funções do esquema `app`) e a comparação
// de duas fotografias. Só lê o catálogo do PostgreSQL: nenhuma linha de tabela passa por aqui,
// e as diferenças são descritas pelo NOME da tabela, coluna ou objeto, nunca pela definição.
import type pg from "pg";

export type TipoDeObjeto =
  | "tabela"
  | "coluna"
  | "restrição"
  | "índice"
  | "enum"
  | "sequência"
  | "função"
  | "gatilho"
  | "política"
  | "segurança por linha";

export type SituacaoDaDiferenca =
  | "faltando no destino"
  | "a mais no destino"
  | "definição diferente"
  | "ligada no destino, não forçada"
  | "a mais no destino, de outro sistema";

/**
 * A segurança por linha ligada (e não forçada) num destino cuja referência ainda a tem desligada.
 * O dono das tabelas não é afetado por ela, e a migração 0004 a liga de qualquer forma: é uma
 * diferença que não impede migrar. Forçada é outro caso: aí o próprio dono fica sem acesso.
 */
export const SITUACAO_ACEITA: SituacaoDaDiferenca = "ligada no destino, não forçada";

/**
 * Prefixos dos nomes de objetos que pertencem a outro sistema que divide o mesmo banco. Hoje, o
 * Radar de prospecção do dono (tabelas `radar_*`). As migrações deste pacote citam as próprias
 * tabelas pelo nome e não tocam nessas; por isso elas não impedem migrar, não entram na cópia de
 * segurança e vão para o ensaio só com a estrutura (ver `scripts/copia-para-ensaio.sh`, que repete
 * o prefixo).
 */
export const PREFIXOS_DE_OUTROS_SISTEMAS: readonly string[] = ["radar_"];

/** Um objeto a mais no destino cujo nome (ou o da tabela dele) tem o prefixo de outro sistema. */
export const SITUACAO_DE_OUTRO_SISTEMA: SituacaoDaDiferenca = "a mais no destino, de outro sistema";

/** As situações que aparecem no relatório mas não reprovam a conferência. */
export const SITUACOES_ACEITAS: readonly SituacaoDaDiferenca[] = [SITUACAO_ACEITA, SITUACAO_DE_OUTRO_SISTEMA];

export function ehDeOutroSistema(nome: string | null | undefined): boolean {
  return !!nome && PREFIXOS_DE_OUTROS_SISTEMAS.some((prefixo) => nome.startsWith(prefixo));
}

export type Diferenca = { tipo: TipoDeObjeto; objeto: string; situacao: SituacaoDaDiferenca };

type Objeto = { tipo: TipoDeObjeto; objeto: string; tabela: string | null; definicao: string };
export type Catalogo = Map<string, Objeto>;

/** O histórico de migrações é do executor, não do esquema de negócio: fica fora da comparação. */
const TABELA_IGNORADA = "migracoes_aplicadas";

const ORDEM_DOS_TIPOS: TipoDeObjeto[] = [
  "tabela",
  "coluna",
  "restrição",
  "índice",
  "enum",
  "sequência",
  "função",
  "gatilho",
  "política",
  "segurança por linha",
];

// As consultas rodam com search_path = pg_catalog (ver abrirSomenteLeitura), então os nomes
// de tipos e funções saem sempre qualificados, iguais nos dois bancos.
const TABELAS_DE_PUBLIC = `
  select c.oid, c.relname
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind in ('r', 'p') and c.relname <> '${TABELA_IGNORADA}'`;

const CONSULTAS: { tipo: TipoDeObjeto; sql: string }[] = [
  {
    tipo: "tabela",
    sql: `select t.relname as objeto, t.relname as tabela, '' as definicao from (${TABELAS_DE_PUBLIC}) t`,
  },
  {
    tipo: "segurança por linha",
    sql: `select c.relname as objeto, c.relname as tabela,
                'ativada=' || c.relrowsecurity || ' forçada=' || c.relforcerowsecurity as definicao
            from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind in ('r', 'p') and c.relname <> '${TABELA_IGNORADA}'`,
  },
  {
    tipo: "coluna",
    sql: `select t.relname || '.' || a.attname as objeto, t.relname as tabela,
                format_type(a.atttypid, a.atttypmod)
                  || ' notnull=' || a.attnotnull
                  || ' padrao=' || coalesce(pg_get_expr(d.adbin, d.adrelid), '')
                  || ' identidade=' || a.attidentity::text
                  || ' gerada=' || a.attgenerated::text as definicao
            from (${TABELAS_DE_PUBLIC}) t
            join pg_attribute a on a.attrelid = t.oid and a.attnum > 0 and not a.attisdropped
            left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum`,
  },
  {
    tipo: "restrição",
    sql: `select t.relname || '.' || k.conname as objeto, t.relname as tabela,
                pg_get_constraintdef(k.oid) as definicao
            from (${TABELAS_DE_PUBLIC}) t join pg_constraint k on k.conrelid = t.oid`,
  },
  {
    tipo: "índice",
    sql: `select t.relname || '.' || i.relname as objeto, t.relname as tabela,
                pg_get_indexdef(x.indexrelid) as definicao
            from (${TABELAS_DE_PUBLIC}) t
            join pg_index x on x.indrelid = t.oid
            join pg_class i on i.oid = x.indexrelid`,
  },
  {
    tipo: "enum",
    sql: `select y.typname as objeto, null as tabela,
                string_agg(e.enumlabel, ',' order by e.enumsortorder) as definicao
            from pg_type y join pg_namespace n on n.oid = y.typnamespace
            join pg_enum e on e.enumtypid = y.oid
           where n.nspname = 'public' and y.typtype = 'e'
           group by y.typname`,
  },
  {
    tipo: "sequência",
    sql: `select c.relname as objeto, null as tabela,
                format_type(s.seqtypid, null) || ' início=' || s.seqstart || ' passo=' || s.seqincrement
                  || ' mínimo=' || s.seqmin || ' máximo=' || s.seqmax || ' ciclo=' || s.seqcycle as definicao
            from pg_class c join pg_namespace n on n.oid = c.relnamespace
            join pg_sequence s on s.seqrelid = c.oid
           where n.nspname = 'public' and c.relkind = 'S'`,
  },
  {
    tipo: "função",
    sql: `select 'app.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' as objeto,
                null as tabela, pg_get_functiondef(p.oid) as definicao
            from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'app' and p.prokind = 'f'`,
  },
  {
    tipo: "gatilho",
    sql: `select t.relname || '.' || g.tgname as objeto, t.relname as tabela,
                pg_get_triggerdef(g.oid) as definicao
            from (${TABELAS_DE_PUBLIC}) t join pg_trigger g on g.tgrelid = t.oid and not g.tgisinternal`,
  },
  {
    tipo: "política",
    sql: `select t.relname || '.' || p.polname as objeto, t.relname as tabela,
                p.polcmd::text || ' permissiva=' || p.polpermissive
                  || ' papeis=' || coalesce((select string_agg(r.rolname, ',' order by r.rolname)
                                               from pg_roles r where r.oid = any(p.polroles)), 'public')
                  || ' usando=' || coalesce(pg_get_expr(p.polqual, p.polrelid), '')
                  || ' verificando=' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '') as definicao
            from (${TABELAS_DE_PUBLIC}) t join pg_policy p on p.polrelid = t.oid`,
  },
];

/** Lê o catálogo pela conexão dada (que deve estar com `search_path = pg_catalog`). */
export async function lerCatalogo(c: pg.Client): Promise<Catalogo> {
  const catalogo: Catalogo = new Map();
  for (const { tipo, sql } of CONSULTAS) {
    const { rows } = await c.query(sql);
    for (const r of rows) {
      const objeto = r.objeto as string;
      catalogo.set(`${tipo}|${objeto}`, {
        tipo,
        objeto,
        tabela: (r.tabela as string | null) ?? null,
        definicao: String(r.definicao ?? ""),
      });
    }
  }
  return catalogo;
}

/**
 * As diferenças do destino em relação à referência. Colunas, restrições e demais objetos de uma
 * tabela que falta ou sobra não se repetem: a tabela já diz tudo.
 */
export function compararCatalogos(destino: Catalogo, referencia: Catalogo): Diferenca[] {
  const tabelasInteiras = new Set<string>();
  for (const [chave, o] of referencia) {
    if (o.tipo === "tabela" && !destino.has(chave)) tabelasInteiras.add(o.objeto);
  }
  for (const [chave, o] of destino) {
    if (o.tipo === "tabela" && !referencia.has(chave)) tabelasInteiras.add(o.objeto);
  }

  const diferencas: Diferenca[] = [];
  const registrar = (o: Objeto, situacao: SituacaoDaDiferenca) => {
    if (o.tipo !== "tabela" && o.tabela && tabelasInteiras.has(o.tabela)) return;
    diferencas.push({ tipo: o.tipo, objeto: o.objeto, situacao });
  };
  for (const [chave, o] of referencia) {
    const d = destino.get(chave);
    if (!d) registrar(o, "faltando no destino");
    else if (
      o.tipo === "segurança por linha" &&
      o.definicao === "ativada=false forçada=false" &&
      d.definicao === "ativada=true forçada=false"
    ) {
      registrar(d, SITUACAO_ACEITA);
    } else if (d.definicao !== o.definicao) registrar(d, "definição diferente");
  }
  for (const [chave, o] of destino) {
    if (referencia.has(chave)) continue;
    const deOutroSistema = ehDeOutroSistema(o.tabela ?? o.objeto);
    registrar(o, deOutroSistema ? SITUACAO_DE_OUTRO_SISTEMA : "a mais no destino");
  }
  return diferencas.sort(
    (a, b) =>
      ORDEM_DOS_TIPOS.indexOf(a.tipo) - ORDEM_DOS_TIPOS.indexOf(b.tipo) ||
      a.objeto.localeCompare(b.objeto) ||
      a.situacao.localeCompare(b.situacao),
  );
}
