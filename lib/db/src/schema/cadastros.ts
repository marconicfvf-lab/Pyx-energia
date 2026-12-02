import { sql } from "drizzle-orm";
import {
  char,
  check,
  foreignKey,
  integer,
  numeric,
  pgEnum,
  pgTable,
  serial,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { empresaIdColunaDoContexto } from "./empresas";

export const cadastroSituacaoValues = ["ativo", "inativo"] as const;
export const cadastroSituacaoEnum = pgEnum("cadastro_situacao", cadastroSituacaoValues);

export const entidadeFaturadoraTipoValues = ["propria", "cooperativa"] as const;
export const entidadeFaturadoraTipoEnum = pgEnum("entidade_faturadora_tipo", entidadeFaturadoraTipoValues);

export const usinaModalidadeValues = ["gd1", "gd2"] as const;
export const usinaModalidadeEnum = pgEnum("usina_modalidade", usinaModalidadeValues);

const percentual = (nome: string) => numeric(nome, { precision: 5, scale: 2, mode: "number" });

/** Catálogo compartilhado entre as empresas: não tem empresa_id. */
export const distribuidorasTable = pgTable(
  "distribuidoras",
  {
    id: serial("id").primaryKey(),
    nome: text("nome").notNull(),
    uf: char("uf", { length: 2 }).notNull(),
  },
  (t) => [unique("distribuidoras_nome_uf").on(t.nome, t.uf)],
);

export const entidadesFaturadorasTable = pgTable(
  "entidades_faturadoras",
  {
    id: serial("id").primaryKey(),
    empresaId: empresaIdColunaDoContexto(),
    nome: text("nome").notNull(),
    tipo: entidadeFaturadoraTipoEnum("tipo").notNull(),
    cnpj: text("cnpj"),
    criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
    atualizadoEm: timestamp("atualizado_em", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    unique("entidades_faturadoras_empresa_id_id").on(t.empresaId, t.id),
    // Uma entidade própria por empresa; cooperativas podem ser várias.
    uniqueIndex("entidades_faturadoras_uma_propria_por_empresa")
      .on(t.empresaId)
      .where(sql`${t.tipo} = 'propria'`),
  ],
);

export const geradoresTable = pgTable(
  "geradores",
  {
    id: serial("id").primaryKey(),
    empresaId: empresaIdColunaDoContexto(),
    nome: text("nome").notNull(),
    cnpj: text("cnpj"),
    contatoNome: text("contato_nome"),
    contatoEmail: text("contato_email"),
    contatoTelefone: text("contato_telefone"),
    situacao: cadastroSituacaoEnum("situacao").notNull().default("ativo"),
    margemPadrao: percentual("margem_padrao").notNull(),
    pisoSpreadPadrao: percentual("piso_spread_padrao").notNull(),
    criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
    atualizadoEm: timestamp("atualizado_em", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    unique("geradores_empresa_id_id").on(t.empresaId, t.id),
    unique("geradores_empresa_id_cnpj").on(t.empresaId, t.cnpj),
    check("geradores_margem_padrao_faixa", sql`${t.margemPadrao} BETWEEN 0 AND 100`),
    check("geradores_piso_spread_padrao_minimo", sql`${t.pisoSpreadPadrao} >= 0`),
    check("geradores_piso_ate_margem", sql`${t.pisoSpreadPadrao} <= ${t.margemPadrao}`),
  ],
);

export const usinasTable = pgTable(
  "usinas",
  {
    id: serial("id").primaryKey(),
    empresaId: empresaIdColunaDoContexto(),
    geradorId: integer("gerador_id").notNull(),
    nome: text("nome").notNull(),
    distribuidoraId: integer("distribuidora_id")
      .notNull()
      .references(() => distribuidorasTable.id),
    uf: char("uf", { length: 2 }).notNull(),
    capacidadeKwp: numeric("capacidade_kwp", { precision: 12, scale: 2, mode: "number" }).notNull(),
    geracaoPrevistaKwhMes: numeric("geracao_prevista_kwh_mes", { precision: 14, scale: 2, mode: "number" }).notNull(),
    energiaLivreKwhMes: numeric("energia_livre_kwh_mes", { precision: 14, scale: 2, mode: "number" }).notNull(),
    modalidade: usinaModalidadeEnum("modalidade").notNull().default("gd1"),
    margemMaxima: percentual("margem_maxima"),
    pisoSpread: percentual("piso_spread"),
    situacao: cadastroSituacaoEnum("situacao").notNull().default("ativo"),
    criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
    atualizadoEm: timestamp("atualizado_em", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    unique("usinas_empresa_id_id").on(t.empresaId, t.id),
    foreignKey({
      name: "usinas_gerador_da_empresa_fk",
      columns: [t.empresaId, t.geradorId],
      foreignColumns: [geradoresTable.empresaId, geradoresTable.id],
    }).onDelete("restrict"),
    check("usinas_margem_maxima_faixa", sql`${t.margemMaxima} BETWEEN 0 AND 100`),
    check("usinas_piso_spread_minimo", sql`${t.pisoSpread} >= 0`),
    check(
      "usinas_piso_ate_margem",
      sql`${t.pisoSpread} IS NULL OR ${t.margemMaxima} IS NULL OR ${t.pisoSpread} <= ${t.margemMaxima}`,
    ),
    check("usinas_capacidade_positiva", sql`${t.capacidadeKwp} > 0`),
    check("usinas_geracao_prevista_minima", sql`${t.geracaoPrevistaKwhMes} >= 0`),
    check(
      "usinas_energia_livre_faixa",
      sql`${t.energiaLivreKwhMes} BETWEEN 0 AND ${t.geracaoPrevistaKwhMes}`,
    ),
  ],
);

export type Distribuidora = typeof distribuidorasTable.$inferSelect;
export type EntidadeFaturadora = typeof entidadesFaturadorasTable.$inferSelect;
export type Gerador = typeof geradoresTable.$inferSelect;
export type Usina = typeof usinasTable.$inferSelect;
