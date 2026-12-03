import { createInsertSchema } from "drizzle-zod";
import { sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  pgEnum,
  pgTable,
  integer,
  real,
  serial,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { empresaIdColuna } from "./empresas";
import { membrosTable } from "./identidade";
import { z } from "zod/v4";

export const leadStageValues = [
  "novo",
  "qualificacao",
  "fatura",
  "proposta",
  "documentos",
  "assinatura",
  "ativacao",
  "ganho",
  "perdido",
] as const;

/** Funil novo (6 etapas). O stage de 9 valores segue existindo para o código anterior. */
export const leadEtapaValues = [
  "novo_lead",
  "fatura_recebida",
  "proposta_enviada",
  "assinatura",
  "cliente_ativo",
  "perdido",
] as const;
export type LeadEtapa = (typeof leadEtapaValues)[number];

export const customerTypeValues = ["CPF", "CNPJ"] as const;
export const stateValues = [
  "PE",
  "CE",
  "AL",
  "BA",
  "MA",
  "PB",
  "PI",
  "RN",
  "SE",
  "AC",
  "AM",
  "AP",
  "DF",
  "ES",
  "GO",
  "MG",
  "MS",
  "MT",
  "PA",
  "PR",
  "RJ",
  "RO",
  "RR",
  "RS",
  "SC",
  "SP",
  "TO",
] as const;

export const leadStageEnum = pgEnum("lead_stage", leadStageValues);
export const leadEtapaEnum = pgEnum("lead_etapa", leadEtapaValues);
export const customerTypeEnum = pgEnum("customer_type", customerTypeValues);
export const stateEnum = pgEnum("brazil_state", stateValues);

export const leadsTable = pgTable(
  "leads",
  {
    id: serial("id").primaryKey(),
    empresaId: empresaIdColuna(),
    name: text("name").notNull(),
    phone: text("phone").notNull(),
    // Everything below name/phone is optional: leads captured by the WhatsApp or
    // site agent start with almost nothing and get enriched during qualification.
    customerType: customerTypeEnum("customer_type"),
    cpfCnpj: text("cpf_cnpj"),
    company: text("company"),
    jobTitle: text("job_title"),
    segment: text("segment"),
    unitCount: integer("unit_count"),
    state: stateEnum("state"),
    city: text("city"),
    distributor: text("distributor"),
    averageBill: real("average_bill"),
    contractYears: integer("contract_years"),
    generatorName: text("generator_name"),
    estimatedMonthlySavings: real("estimated_monthly_savings"),
    estimatedAnnualSavings: real("estimated_annual_savings"),
    source: text("source").notNull().default("calculator"),
    stage: leadStageEnum("stage").notNull().default("novo"),
    /** Gatilho leads_sincroniza mantém etapa e stage coerentes; o código novo grava só etapa. */
    etapa: leadEtapaEnum("etapa").notNull().default("novo_lead"),
    /** Vazia só na entrada: o gatilho a preenche a partir de source (app.origem_de_source). */
    origem: text("origem").notNull().default(""),
    responsavelMembroId: integer("responsavel_membro_id"),
    ultimaMovimentacaoEm: timestamp("ultima_movimentacao_em", { withTimezone: true })
      .notNull()
      .defaultNow(),
    motivoPerda: text("motivo_perda"),
    observacaoPerda: text("observacao_perda"),
    consentAt: timestamp("consent_at", { withTimezone: true }),
    consentText: text("consent_text"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
    nextFollowUpAt: timestamp("next_follow_up_at", { withTimezone: true }),
    notes: text("notes"),
  },
  (table) => [
    uniqueIndex("leads_phone").on(table.phone),
    uniqueIndex("leads_empresa_id_phone").on(table.empresaId, table.phone),
    unique("leads_empresa_id_id").on(table.empresaId, table.id),
    check("leads_origem_preenchida", sql`${table.origem} <> ''`),
    // O SQL usa ON DELETE SET NULL ("responsavel_membro_id"): ver migração 0006.
    foreignKey({
      name: "leads_responsavel_da_empresa_fk",
      columns: [table.empresaId, table.responsavelMembroId],
      foreignColumns: [membrosTable.empresaId, membrosTable.id],
    }).onDelete("set null"),
  ],
);

export const insertLeadSchema = createInsertSchema(leadsTable).omit({
  id: true,
  empresaId: true,
  createdAt: true,
  updatedAt: true,
  consentAt: true,
  etapa: true,
  origem: true,
  responsavelMembroId: true,
  ultimaMovimentacaoEm: true,
  motivoPerda: true,
  observacaoPerda: true,
});

export type InsertLead = z.infer<typeof insertLeadSchema>;
export type Lead = typeof leadsTable.$inferSelect;
