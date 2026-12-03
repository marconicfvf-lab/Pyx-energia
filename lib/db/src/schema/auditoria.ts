import {
  bigserial,
  foreignKey,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import { empresasTable } from "./empresas";
import { membrosTable, usuariosTable } from "./identidade";

export const auditoriaTable = pgTable(
  "auditoria",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    empresaId: integer("empresa_id").references(() => empresasTable.id),
    usuarioId: integer("usuario_id").references(() => usuariosTable.id),
    membroId: integer("membro_id").references(() => membrosTable.id),
    perfil: text("perfil").notNull(),
    acao: text("acao").notNull(),
    entidade: text("entidade").notNull(),
    entidadeId: text("entidade_id"),
    antes: jsonb("antes"),
    depois: jsonb("depois"),
    criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: "auditoria_membro_da_empresa_fk",
      columns: [t.empresaId, t.membroId],
      foreignColumns: [membrosTable.empresaId, membrosTable.id],
    }),
  ],
);

export type Auditoria = typeof auditoriaTable.$inferSelect;
