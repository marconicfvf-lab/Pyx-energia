import { boolean, date, integer, pgTable, serial, text, timestamp, unique } from "drizzle-orm/pg-core";
import { leadsTable } from "./leads";

/** Agentes PYX (quem traz clientes e recebe comissão). Não confundir com os geradores parceiros. */
export const agentsTable = pgTable("agents", {
  id: serial("id").primaryKey(),
  code: text("code").notNull().unique(),
  name: text("name").notNull(),
  phone: text("phone").notNull().unique(),
  email: text("email"),
  city: text("city"),
  state: text("state"),
  active: boolean("active").notNull().default(true),
  /** Segredo do link do extrato. Trocar o valor invalida o link antigo. */
  statementToken: text("statement_token").notNull().unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Um parceiro por cliente: o lead só pode aparecer uma vez. */
export const agentClientsTable = pgTable("agent_clients", {
  id: serial("id").primaryKey(),
  agentId: integer("agent_id")
    .notNull()
    .references(() => agentsTable.id, { onDelete: "restrict" }),
  leadId: integer("lead_id")
    .notNull()
    .unique()
    .references(() => leadsTable.id, { onDelete: "restrict" }),
  origin: text("origin", { enum: ["link", "painel"] }).notNull(),
  linkedAt: timestamp("linked_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Uma linha por mês pago pelo cliente. Valores em centavos. */
export const agentCommissionsTable = pgTable(
  "agent_commissions",
  {
    id: serial("id").primaryKey(),
    agentClientId: integer("agent_client_id")
      .notNull()
      .references(() => agentClientsTable.id, { onDelete: "restrict" }),
    /** Mês da fatura, AAAA-MM. */
    referenceMonth: text("reference_month").notNull(),
    receivedCents: integer("received_cents").notNull(),
    commissionCents: integer("commission_cents").notNull(),
    clientPaidOn: date("client_paid_on", { mode: "string" }).notNull(),
    paidOn: date("paid_on", { mode: "string" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [unique("agent_commissions_client_month").on(table.agentClientId, table.referenceMonth)],
);

export type Agent = typeof agentsTable.$inferSelect;
export type AgentClient = typeof agentClientsTable.$inferSelect;
export type AgentCommission = typeof agentCommissionsTable.$inferSelect;
