// Cópia de segurança do esquema `public` ANTES de migrar: um esquema `copia_AAAAMMDD` no próprio
// banco, com uma tabela por tabela de `public`. Só roda se a conferência (`conferir-banco`)
// passa na mesma execução. Uma transação só, em `repeatable read`: ou a cópia inteira, com as
// contagens conferidas, ou nada. `public` nunca é alterado.
//
// O log do GitHub Actions é público: a saída tem nomes de tabelas e contagens, nada mais.
import pg from "pg";
import { ehDeOutroSistema } from "./catalogo-do-banco";
import {
  conferirBanco,
  formatarRelatorio,
  type OpcoesConferencia,
  type RelatorioConferencia,
} from "./conferir-banco";

const ESQUEMA_JA_EXISTE = "42P06";

export type OpcoesCopia = OpcoesConferencia & {
  /** O relógio, para os testes escolherem o dia. */
  agora?: () => Date;
};

export type MotivoDaRecusa = "sem-lead-de-teste" | "conferencia" | "esquema-existente" | "contagens-diferentes";

export type ResultadoDaCopia = {
  copiou: boolean;
  /** O esquema criado; nulo quando nada foi criado. */
  esquema: string | null;
  motivoDaRecusa?: MotivoDaRecusa;
  mensagem: string;
  tabelas: { nome: string; linhas: number }[];
  /** Tabelas de outro sistema que divide o banco: a migração não toca nelas, então não são copiadas. */
  foraDaCopia: string[];
  /** Nulo quando a cópia foi recusada antes de conferir. */
  relatorio: RelatorioConferencia | null;
};

/** `copia_AAAAMMDD`, com a data em UTC. */
export function nomeDoEsquemaDaCopia(agora: Date): string {
  const dia = agora.toISOString().slice(0, 10).replace(/-/g, "");
  return `copia_${dia}`;
}

/** As tabelas cuja cópia não tem o mesmo número de linhas (ou nem existe). */
export function compararContagens(
  origem: Record<string, number>,
  copia: Record<string, number>,
): string[] {
  return Object.keys(origem).filter((tabela) => copia[tabela] !== origem[tabela]);
}

function identificador(nome: string): string {
  return `"${nome.replace(/"/g, '""')}"`;
}

async function contar(c: pg.Client, esquema: string, tabela: string): Promise<number> {
  const r = await c.query(`select count(*)::int as n from ${identificador(esquema)}.${identificador(tabela)}`);
  return r.rows[0].n as number;
}

export async function copiarBanco(opcoes: OpcoesCopia): Promise<ResultadoDaCopia> {
  // Sem a prova de que este é o banco do site (o lead de teste criado agora pelo site), a cópia
  // não escreve em banco nenhum: poderia ser o segredo errado.
  if (!opcoes.leadDeTeste?.trim()) {
    return {
      copiou: false,
      esquema: null,
      motivoDaRecusa: "sem-lead-de-teste",
      mensagem:
        "A cópia exige --lead-de-teste <nome>: o nome de um lead criado pelo site nas últimas 24 horas, que prova que este é o banco do site. Nada foi conferido nem criado.",
      tabelas: [],
      foraDaCopia: [],
      relatorio: null,
    };
  }
  const relatorio = await conferirBanco(opcoes);
  if (!relatorio.passou) {
    return {
      copiou: false,
      esquema: null,
      motivoDaRecusa: "conferencia",
      mensagem: "A conferência do banco não passou: a cópia não foi feita e nada foi criado.",
      tabelas: [],
      foraDaCopia: [],
      relatorio,
    };
  }

  const esquema = nomeDoEsquemaDaCopia((opcoes.agora ?? (() => new Date()))());
  const recusa = (motivoDaRecusa: MotivoDaRecusa, mensagem: string): ResultadoDaCopia => ({
    copiou: false,
    esquema: null,
    motivoDaRecusa,
    mensagem,
    tabelas: [],
    foraDaCopia: [],
    relatorio,
  });

  const c = new pg.Client({ connectionString: opcoes.url });
  c.on("error", () => {});
  await c.connect();
  try {
    await c.query("begin isolation level repeatable read");
    try {
      await c.query("set local lock_timeout = '5s'");
      const existe = await c.query("select 1 from pg_namespace where nspname = $1", [esquema]);
      if (existe.rows.length > 0) {
        await c.query("rollback");
        return recusa(
          "esquema-existente",
          `O esquema ${esquema} já existe: a cópia de hoje já foi feita. Nada foi criado nem alterado. Confira o esquema e, se for o caso, apague-o antes de repetir.`,
        );
      }
      const lista = await c.query(
        `select c.relname as nome from pg_class c join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'public' and c.relkind in ('r', 'p') order by 1`,
      );
      const todas = lista.rows.map((r) => r.nome as string);
      const nomes = todas.filter((nome) => !ehDeOutroSistema(nome));
      const foraDaCopia = todas.filter((nome) => ehDeOutroSistema(nome));

      await c.query(`create schema ${identificador(esquema)}`);
      for (const nome of nomes) {
        await c.query(
          `create table ${identificador(esquema)}.${identificador(nome)} as table public.${identificador(nome)}`,
        );
      }
      const origem: Record<string, number> = {};
      const copia: Record<string, number> = {};
      for (const nome of nomes) {
        origem[nome] = await contar(c, "public", nome);
        copia[nome] = await contar(c, esquema, nome);
      }
      const diferentes = compararContagens(origem, copia);
      if (diferentes.length > 0) {
        await c.query("rollback");
        return recusa(
          "contagens-diferentes",
          `A cópia foi desfeita: as contagens não bateram nas tabelas ${diferentes.join(", ")}. Nada foi criado.`,
        );
      }
      await c.query("commit");
      return {
        copiou: true,
        esquema,
        mensagem: `Cópia criada no esquema ${esquema}: ${nomes.length} tabelas, contagens conferidas.`,
        tabelas: nomes.map((nome) => ({ nome, linhas: origem[nome] })),
        foraDaCopia,
        relatorio,
      };
    } catch (erro) {
      await c.query("rollback").catch(() => {});
      if ((erro as { code?: unknown }).code === ESQUEMA_JA_EXISTE) {
        return recusa("esquema-existente", `O esquema ${esquema} já existe (criado agora por outra execução). Nada foi criado.`);
      }
      throw erro;
    }
  } finally {
    await c.end().catch(() => {});
  }
}

/** O texto para o terminal e o log: o relatório da conferência se ela barrou, ou tabelas e contagens. */
export function formatarResultadoDaCopia(r: ResultadoDaCopia): string {
  if (r.motivoDaRecusa === "conferencia" && r.relatorio) {
    return `${formatarRelatorio(r.relatorio)}\n\n${r.mensagem}`;
  }
  const linhas = [r.mensagem];
  if (r.copiou) {
    linhas.push("", `Tabelas copiadas para ${r.esquema} (nome: linhas):`);
    for (const t of r.tabelas) linhas.push(`  ${t.nome}: ${t.linhas}`);
    if (r.foraDaCopia.length > 0) {
      linhas.push(
        "",
        `Tabelas de outro sistema, fora da cópia (a migração não toca nelas): ${r.foraDaCopia.join(", ")}`,
      );
    }
  }
  return linhas.join("\n");
}

