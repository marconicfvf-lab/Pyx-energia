import { createInsertSchema } from "drizzle-zod";
import {
  customType,
  foreignKey,
  integer,
  pgEnum,
  pgTable,
  serial,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import { empresaIdColuna } from "./empresas";
import { leadsTable } from "./leads";
import { z } from "zod/v4";

// bytea is absent from drizzle's pg-core helpers, hence the small custom type.
const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return "bytea";
  },
});

export const documentKindValues = ["fatura", "documento", "outro"] as const;
export const documentKindEnum = pgEnum("document_kind", documentKindValues);

/**
 * Files the customer sends on WhatsApp (bill photos, id documents). They live
 * in Postgres because the volume is low and it avoids extra storage infra.
 */
export const leadDocumentsTable = pgTable(
  "lead_documents",
  {
    id: serial("id").primaryKey(),
    empresaId: empresaIdColuna(),
    leadId: integer("lead_id")
      .notNull()
      .references(() => leadsTable.id, { onDelete: "cascade" }),
    kind: documentKindEnum("kind").notNull().default("outro"),
    mimeType: text("mime_type").notNull(),
    fileName: text("file_name"),
    caption: text("caption"),
    content: bytea("content").notNull(),
    providerMessageId: text("provider_message_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      name: "lead_documents_lead_da_empresa_fk",
      columns: [table.empresaId, table.leadId],
      foreignColumns: [leadsTable.empresaId, leadsTable.id],
    }).onDelete("cascade"),
  ],
);

export const insertLeadDocumentSchema = createInsertSchema(leadDocumentsTable).omit({
  id: true,
  empresaId: true,
  createdAt: true,
});

export type InsertLeadDocument = z.infer<typeof insertLeadDocumentSchema>;
export type LeadDocument = typeof leadDocumentsTable.$inferSelect;
