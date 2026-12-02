import { sql } from "drizzle-orm";
import { foreignKey, integer, pgTable, serial, text, timestamp, unique, uniqueIndex } from "drizzle-orm/pg-core";
import { empresaIdColunaDoContexto } from "./empresas";
import { membrosTable } from "./identidade";
import { leadsTable } from "./leads";

/**
 * Avisos ao administrador. O vendedor não lê nem grava aqui: o único caminho de entrada é
 * a função app.avisar_contato_repetido (migração 0006).
 */
export const avisosTable = pgTable(
  "avisos",
  {
    id: serial("id").primaryKey(),
    empresaId: empresaIdColunaDoContexto(),
    tipo: text("tipo").notNull(),
    leadId: integer("lead_id").notNull(),
    solicitanteMembroId: integer("solicitante_membro_id"),
    criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
    resolvidoEm: timestamp("resolvido_em", { withTimezone: true }),
    resolvidoPorMembroId: integer("resolvido_por_membro_id"),
  },
  (t) => [
    unique("avisos_empresa_id_id").on(t.empresaId, t.id),
    // Um aviso aberto por lead e solicitante.
    uniqueIndex("avisos_aberto_por_lead_e_solicitante")
      .on(t.empresaId, t.leadId, t.solicitanteMembroId)
      .where(sql`${t.resolvidoEm} IS NULL`),
    foreignKey({
      name: "avisos_lead_da_empresa_fk",
      columns: [t.empresaId, t.leadId],
      foreignColumns: [leadsTable.empresaId, leadsTable.id],
    }).onDelete("cascade"),
    // O SQL usa ON DELETE SET NULL ("solicitante_membro_id"): ver migração 0006.
    foreignKey({
      name: "avisos_solicitante_da_empresa_fk",
      columns: [t.empresaId, t.solicitanteMembroId],
      foreignColumns: [membrosTable.empresaId, membrosTable.id],
    }).onDelete("set null"),
    // O SQL usa ON DELETE SET NULL ("resolvido_por_membro_id"): ver migração 0006.
    foreignKey({
      name: "avisos_resolvido_por_da_empresa_fk",
      columns: [t.empresaId, t.resolvidoPorMembroId],
      foreignColumns: [membrosTable.empresaId, membrosTable.id],
    }).onDelete("set null"),
  ],
);

export type Aviso = typeof avisosTable.$inferSelect;
