import { createInsertSchema } from "drizzle-zod";
import { foreignKey, pgEnum, pgTable, serial, text, timestamp, integer } from "drizzle-orm/pg-core";
import { empresaIdColuna } from "./empresas";
import { membrosTable } from "./identidade";
import { leadsTable } from "./leads";
import { z } from "zod/v4";

export const activityTypeValues = [
  "nota",
  "ligacao",
  "whatsapp",
  "email",
  "mudanca_etapa",
  "mudanca_responsavel",
] as const;
export const activityTypeEnum = pgEnum("activity_type", activityTypeValues);

export const activitiesTable = pgTable(
  "activities",
  {
    id: serial("id").primaryKey(),
    empresaId: empresaIdColuna(),
    leadId: integer("lead_id")
      .notNull()
      .references(() => leadsTable.id, { onDelete: "cascade" }),
    type: activityTypeEnum("type").notNull().default("nota"),
    content: text("content").notNull(),
    authorId: text("author_id"),
    autorMembroId: integer("autor_membro_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      name: "activities_lead_da_empresa_fk",
      columns: [table.empresaId, table.leadId],
      foreignColumns: [leadsTable.empresaId, leadsTable.id],
    }).onDelete("cascade"),
    // O SQL usa ON DELETE SET NULL ("autor_membro_id"): ver migração 0006.
    foreignKey({
      name: "activities_autor_da_empresa_fk",
      columns: [table.empresaId, table.autorMembroId],
      foreignColumns: [membrosTable.empresaId, membrosTable.id],
    }).onDelete("set null"),
  ],
);

export const insertActivitySchema = createInsertSchema(activitiesTable).omit({
  id: true,
  empresaId: true,
  createdAt: true,
});
export type InsertActivity = z.infer<typeof insertActivitySchema>;
export type Activity = typeof activitiesTable.$inferSelect;
