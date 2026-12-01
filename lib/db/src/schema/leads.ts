import { createInsertSchema } from "drizzle-zod";
import {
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
  ],
);

export const insertLeadSchema = createInsertSchema(leadsTable).omit({
  id: true,
  empresaId: true,
  createdAt: true,
  updatedAt: true,
  consentAt: true,
});

export type InsertLead = z.infer<typeof insertLeadSchema>;
export type Lead = typeof leadsTable.$inferSelect;
