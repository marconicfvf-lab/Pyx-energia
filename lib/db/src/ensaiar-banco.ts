// Ensaio da migração da fase 1 sobre uma CÓPIA DESCARTÁVEL dos dados (ver DEPLOY.md): marca a base
// quando não há histórico, aplica as migrações, e compara contagens e conversões antes e depois.
// Devolve um relatório estruturado; `scripts/ensaiar-banco.ts` só imprime e define o código de saída.
//
// O log do GitHub Actions é público: o relatório tem contagens e NOMES de tabelas e os valores de
// etapa e de origem que as migrações conhecem (0006_funil_e_carteira.sql), nunca valores de linhas.
import pg from "pg";
import { textoDeErroDaMigracao } from "./ferramentas-do-banco";
import { aplicarMigracoes, marcarBase, migracoesAplicadas } from "./migrar";

const TABELA_DO_HISTORICO = "migracoes_aplicadas";

// A conversão que a migração 0006 promete (etapa antiga → etapa nova). Só estes valores saem escritos.
const CONVERSAO_DA_ETAPA: Record<string, string> = {
  novo: "novo_lead",
  qualificacao: "novo_lead",
  fatura: "fatura_recebida",
  proposta: "proposta_enviada",
  documentos: "assinatura",
  assinatura: "assinatura",
  ativacao: "assinatura",
  ganho: "cliente_ativo",
  perdido: "perdido",
};
const ETAPAS_NOVAS = new Set(Object.values(CONVERSAO_DA_ETAPA));
// As cinco origens que app.origem_de_source devolve. Origem vazia ou outra coisa não converteu.
const ORIGENS_CONHECIDAS = ["site", "anúncio", "campanha", "indicação", "WhatsApp"];

export type OpcoesDoEnsaio = {
  /** A cópia descartável: as migrações são aplicadas NELA. */
  url: string;
  /** Pasta das migrações; só se altera nos testes. */
  pasta?: string;
};

type ForaDaLista = { valoresDistintos: number; leads: number };

export type RelatorioDoEnsaio = {
  passou: boolean;
  marcouBase: boolean;
  migracoesAplicadas: string[];
  /** O texto seguro de uma migração que o banco recusou (nunca a mensagem do driver). */
  falha?: string;
  /** As tabelas de public que já existiam, sem o histórico de migrações. */
  tabelas: { nome: string; antes: number; depois: number | null }[];
  tabelasNovas: { nome: string; linhas: number }[];
  /** Quando a migração terminou: os leads têm as colunas do funil novo? */
  funilPresente: boolean;
  etapas: { antiga: string; nova: string; leads: number }[];
  etapasForaDaLista: ForaDaLista;
  origens: { valor: string; leads: number }[];
  origensForaDaLista: ForaDaLista;
  naoConverteram: { etapa: number; origem: number };
};

function identificador(nome: string): string {
  return `"${nome.replace(/"/g, '""')}"`;
}

async function contarTabelas(c: pg.Client): Promise<Map<string, number>> {
  const nomes = (
    await c.query("select tablename from pg_tables where schemaname = 'public' order by 1")
  ).rows.map((r) => r.tablename as string);
  const contagens = new Map<string, number>();
  for (const nome of nomes) {
    if (nome === TABELA_DO_HISTORICO) continue;
    const r = await c.query(`select count(*)::int as n from public.${identificador(nome)}`);
    contagens.set(nome, r.rows[0].n as number);
  }
  return contagens;
}

type Conversao = Pick<
  RelatorioDoEnsaio,
  "funilPresente" | "etapas" | "etapasForaDaLista" | "origens" | "origensForaDaLista" | "naoConverteram"
>;

const SEM_CONVERSAO: Conversao = {
  funilPresente: false,
  etapas: [],
  etapasForaDaLista: { valoresDistintos: 0, leads: 0 },
  origens: [],
  origensForaDaLista: { valoresDistintos: 0, leads: 0 },
  naoConverteram: { etapa: 0, origem: 0 },
};

async function lerConversao(c: pg.Client): Promise<Conversao> {
  const colunas = await c.query(
    `select attname from pg_attribute
      where attrelid = to_regclass('public.leads') and attname in ('etapa', 'origem')
        and attnum > 0 and not attisdropped`,
  );
  if (colunas.rows.length < 2) return SEM_CONVERSAO;

  const etapas: Conversao["etapas"] = [];
  const fora = new Set<string>();
  let etapasFora = 0;
  let etapaNaoConverteu = 0;
  const pares = await c.query(
    "select stage::text as antiga, etapa::text as nova, count(*)::int as n from public.leads group by 1, 2 order by 1, 2",
  );
  for (const p of pares.rows as { antiga: string; nova: string; n: number }[]) {
    const esperada = Object.hasOwn(CONVERSAO_DA_ETAPA, p.antiga) ? CONVERSAO_DA_ETAPA[p.antiga] : undefined;
    if (esperada !== p.nova) etapaNaoConverteu += p.n;
    if (esperada !== undefined && ETAPAS_NOVAS.has(p.nova)) {
      etapas.push({ antiga: p.antiga, nova: p.nova, leads: p.n });
    } else {
      fora.add(`${p.antiga}\u0000${p.nova}`);
      etapasFora += p.n;
    }
  }

  const origens: Conversao["origens"] = [];
  const origensFora = new Set<string>();
  let leadsOrigemFora = 0;
  const valores = await c.query(
    "select origem, count(*)::int as n from public.leads group by 1 order by 1",
  );
  for (const v of valores.rows as { origem: string | null; n: number }[]) {
    if (v.origem !== null && ORIGENS_CONHECIDAS.includes(v.origem)) {
      origens.push({ valor: v.origem, leads: v.n });
    } else {
      origensFora.add(String(v.origem));
      leadsOrigemFora += v.n;
    }
  }

  return {
    funilPresente: true,
    etapas,
    etapasForaDaLista: { valoresDistintos: fora.size, leads: etapasFora },
    origens,
    origensForaDaLista: { valoresDistintos: origensFora.size, leads: leadsOrigemFora },
    naoConverteram: { etapa: etapaNaoConverteu, origem: leadsOrigemFora },
  };
}

/**
 * Marca a base (se não há histórico), aplica as migrações e compara. Escreve na cópia descartável
 * de `url` e só nela. Uma migração que o banco recusa não lança: vira `falha` (texto seguro).
 */
export async function ensaiarBanco(opcoes: OpcoesDoEnsaio): Promise<RelatorioDoEnsaio> {
  const { url } = opcoes;
  const c = new pg.Client({ connectionString: url });
  // Uma conexão derrubada no meio emitiria 'error' sem ouvinte e imprimiria a mensagem do driver.
  c.on("error", () => {});
  await c.connect().catch(async (erro) => {
    await c.end().catch(() => {});
    throw erro;
  });

  try {
    const antes = await contarTabelas(c);

    let marcouBase = false;
    let aplicadas: string[] = [];
    let falha: string | undefined;
    try {
      if ((await migracoesAplicadas(url)).length === 0) {
        await marcarBase(url);
        marcouBase = true;
      }
      aplicadas = await aplicarMigracoes(url, { pasta: opcoes.pasta });
    } catch (erro) {
      falha = textoDeErroDaMigracao(erro);
      // As que passaram antes da recusada ficaram registradas; a recusada foi desfeita.
      aplicadas = (await migracoesAplicadas(url).catch(() => [])).filter((t) => !t.startsWith("0000_"));
    }

    const depois = await contarTabelas(c);
    const tabelas = [...antes].map(([nome, n]) => ({ nome, antes: n, depois: depois.get(nome) ?? null }));
    const tabelasNovas = [...depois]
      .filter(([nome]) => !antes.has(nome))
      .map(([nome, linhas]) => ({ nome, linhas }));
    const conversao = falha ? SEM_CONVERSAO : await lerConversao(c);

    const contagensIguais = tabelas.every((t) => t.antes === t.depois);
    const naoConverteram = conversao.naoConverteram.etapa + conversao.naoConverteram.origem;
    return {
      passou: !falha && contagensIguais && conversao.funilPresente && naoConverteram === 0,
      marcouBase,
      migracoesAplicadas: aplicadas,
      falha,
      tabelas,
      tabelasNovas,
      ...conversao,
    };
  } finally {
    await c.end().catch(() => {});
  }
}

export function formatarRelatorioDoEnsaio(r: RelatorioDoEnsaio): string {
  const linhas: string[] = ["Ensaio da migração (numa cópia descartável dos dados)", ""];
  linhas.push(
    r.marcouBase
      ? "A cópia não tinha histórico: 0000_base foi marcada como aplicada (nada foi executado)."
      : "A cópia já tinha histórico de migrações.",
  );
  linhas.push(
    r.migracoesAplicadas.length > 0
      ? `Migrações aplicadas no ensaio: ${r.migracoesAplicadas.join(", ")}`
      : "Migrações aplicadas no ensaio: nenhuma",
  );
  if (r.falha) linhas.push("", `[FALHOU] ${r.falha}`);

  linhas.push("", "Tabelas que já existiam (linhas antes → depois):");
  for (const t of r.tabelas) {
    const marca = t.antes === t.depois ? "igual" : "DIFERENTE";
    linhas.push(`  ${t.nome}: ${t.antes} → ${t.depois === null ? "tabela sumiu" : t.depois} (${marca})`);
  }
  if (r.tabelasNovas.length > 0) {
    linhas.push("", "Tabelas novas e linhas:");
    for (const t of r.tabelasNovas) linhas.push(`  ${t.nome}: ${t.linhas}`);
  }

  if (!r.falha) {
    const foraDaLista = (f: ForaDaLista) =>
      f.valoresDistintos > 0 ? `fora da lista: ${f.valoresDistintos} valores distintos, ${f.leads} linhas` : "";
    linhas.push("");
    if (!r.funilPresente) {
      linhas.push("[FALHOU] A tabela leads não tem as colunas etapa e origem depois da migração.");
    } else {
      linhas.push("Conversão da etapa do lead (stage → etapa), em linhas:");
      for (const e of r.etapas) linhas.push(`  ${e.antiga} → ${e.nova}: ${e.leads}`);
      if (r.etapasForaDaLista.valoresDistintos > 0) linhas.push(`  ${foraDaLista(r.etapasForaDaLista)}`);
      linhas.push("", "Origem do lead depois da migração, em linhas:");
      for (const o of r.origens) linhas.push(`  ${o.valor}: ${o.leads}`);
      if (r.origensForaDaLista.valoresDistintos > 0) linhas.push(`  ${foraDaLista(r.origensForaDaLista)}`);
    }
    linhas.push(
      "",
      `Linhas que não converteram: etapa ${r.naoConverteram.etapa}, origem ${r.naoConverteram.origem}`,
    );
  }

  linhas.push(
    "",
    r.passou
      ? "Resultado: APROVADO. As contagens são as mesmas e todas as linhas converteram."
      : "Resultado: REPROVADO. Nada foi feito em produção; veja acima o que falhou.",
  );
  return linhas.join("\n");
}
