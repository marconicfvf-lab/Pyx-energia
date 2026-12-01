import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  foreignKey,
  integer,
  pgEnum,
  pgTable,
  serial,
  text,
  timestamp,
  unique,
} from "drizzle-orm/pg-core";
import { empresasTable } from "./empresas";

export const perfilMembroValues = ["administrador", "vendedor", "gerador", "cliente"] as const;
export const perfilMembroEnum = pgEnum("perfil_membro", perfilMembroValues);

export const usuariosTable = pgTable(
  "usuarios",
  {
    id: serial("id").primaryKey(),
    clerkUserId: text("clerk_user_id").notNull().unique(),
    email: text("email").notNull(),
    nome: text("nome"),
    superAdmin: boolean("super_admin").notNull().default(false),
    criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check("usuarios_email_minusculo", sql`${t.email} = lower(${t.email})`)],
);

export const membrosTable = pgTable(
  "membros",
  {
    id: serial("id").primaryKey(),
    empresaId: integer("empresa_id")
      .notNull()
      .references(() => empresasTable.id),
    usuarioId: integer("usuario_id")
      .notNull()
      .references(() => usuariosTable.id),
    perfil: perfilMembroEnum("perfil").notNull(),
    ativo: boolean("ativo").notNull().default(true),
    criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("membros_empresa_id_usuario_id").on(t.empresaId, t.usuarioId),
    unique("membros_empresa_id_id").on(t.empresaId, t.id),
  ],
);

export const convitesTable = pgTable(
  "convites",
  {
    id: serial("id").primaryKey(),
    empresaId: integer("empresa_id")
      .notNull()
      .references(() => empresasTable.id),
    email: text("email").notNull(),
    perfil: perfilMembroEnum("perfil").notNull(),
    token: text("token").notNull().unique(),
    criadoPorMembroId: integer("criado_por_membro_id"),
    expiraEm: timestamp("expira_em", { withTimezone: true }).notNull(),
    aceitoEm: timestamp("aceito_em", { withTimezone: true }),
    revogadoEm: timestamp("revogado_em", { withTimezone: true }),
    criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("convites_email_minusculo", sql`${t.email} = lower(${t.email})`),
    foreignKey({
      name: "convites_criado_por_membro_da_empresa_fk",
      columns: [t.empresaId, t.criadoPorMembroId],
      foreignColumns: [membrosTable.empresaId, membrosTable.id],
    }),
  ],
);

export type Usuario = typeof usuariosTable.$inferSelect;
export type Membro = typeof membrosTable.$inferSelect;
export type Convite = typeof convitesTable.$inferSelect;
