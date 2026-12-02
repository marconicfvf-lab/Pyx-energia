import { sql } from "drizzle-orm";
import { char, check, foreignKey, integer, pgEnum, pgTable, serial, text, timestamp, unique } from "drizzle-orm/pg-core";
import { cadastroSituacaoEnum, distribuidorasTable, entidadesFaturadorasTable } from "./cadastros";
import { empresaIdColunaDoContexto } from "./empresas";
import { membrosTable } from "./identidade";
import { leadsTable } from "./leads";

export const pessoaTipoValues = ["fisica", "juridica"] as const;
export const pessoaTipoEnum = pgEnum("pessoa_tipo", pessoaTipoValues);

export const clienteSituacaoValues = ["em_adesao", "ativo", "inativo"] as const;
export const clienteSituacaoEnum = pgEnum("cliente_situacao", clienteSituacaoValues);

export const clientesTable = pgTable(
  "clientes",
  {
    id: serial("id").primaryKey(),
    empresaId: empresaIdColunaDoContexto(),
    tipoPessoa: pessoaTipoEnum("tipo_pessoa").notNull(),
    nome: text("nome").notNull(),
    /** Só dígitos: 11 (CPF) ou 14 (CNPJ). */
    cpfCnpj: text("cpf_cnpj").notNull(),
    email: text("email"),
    telefone: text("telefone"),
    responsavelMembroId: integer("responsavel_membro_id"),
    entidadeFaturadoraId: integer("entidade_faturadora_id").notNull(),
    leadId: integer("lead_id"),
    situacao: clienteSituacaoEnum("situacao").notNull().default("em_adesao"),
    consentimentoEm: timestamp("consentimento_em", { withTimezone: true }),
    consentimentoTexto: text("consentimento_texto"),
    criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
    atualizadoEm: timestamp("atualizado_em", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    unique("clientes_empresa_id_id").on(t.empresaId, t.id),
    unique("clientes_empresa_id_cpf_cnpj").on(t.empresaId, t.cpfCnpj),
    unique("clientes_empresa_id_lead_id").on(t.empresaId, t.leadId),
    check("clientes_cpf_cnpj_digitos", sql`${t.cpfCnpj} ~ '^([0-9]{11}|[0-9]{14})$'`),
    foreignKey({
      name: "clientes_responsavel_da_empresa_fk",
      columns: [t.empresaId, t.responsavelMembroId],
      foreignColumns: [membrosTable.empresaId, membrosTable.id],
    }).onDelete("set null"),
    foreignKey({
      name: "clientes_entidade_da_empresa_fk",
      columns: [t.empresaId, t.entidadeFaturadoraId],
      foreignColumns: [entidadesFaturadorasTable.empresaId, entidadesFaturadorasTable.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "clientes_lead_da_empresa_fk",
      columns: [t.empresaId, t.leadId],
      foreignColumns: [leadsTable.empresaId, leadsTable.id],
    }).onDelete("set null"),
  ],
);

export const unidadesConsumidorasTable = pgTable(
  "unidades_consumidoras",
  {
    id: serial("id").primaryKey(),
    empresaId: empresaIdColunaDoContexto(),
    clienteId: integer("cliente_id").notNull(),
    numero: text("numero").notNull(),
    distribuidoraId: integer("distribuidora_id")
      .notNull()
      .references(() => distribuidorasTable.id),
    uf: char("uf", { length: 2 }).notNull(),
    cidade: text("cidade").notNull(),
    endereco: text("endereco"),
    classe: text("classe"),
    subgrupo: text("subgrupo"),
    titularNome: text("titular_nome"),
    titularDocumento: text("titular_documento"),
    situacao: cadastroSituacaoEnum("situacao").notNull().default("ativo"),
    criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
    atualizadoEm: timestamp("atualizado_em", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    unique("unidades_consumidoras_empresa_id_id").on(t.empresaId, t.id),
    unique("unidades_consumidoras_empresa_distribuidora_numero").on(t.empresaId, t.distribuidoraId, t.numero),
    foreignKey({
      name: "unidades_consumidoras_cliente_da_empresa_fk",
      columns: [t.empresaId, t.clienteId],
      foreignColumns: [clientesTable.empresaId, clientesTable.id],
    }).onDelete("cascade"),
  ],
);

export type Cliente = typeof clientesTable.$inferSelect;
export type UnidadeConsumidora = typeof unidadesConsumidorasTable.$inferSelect;
