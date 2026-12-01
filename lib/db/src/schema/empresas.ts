import { sql } from "drizzle-orm";
import { integer, jsonb, pgEnum, pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";
import { z } from "zod/v4";

const corHex = z.string().regex(/^#[0-9A-Fa-f]{6}$/);

export const MarcaEmpresa = z.object({
  nomeExibicao: z.string().min(1),
  corPrimaria: corHex,
  corFundo: corHex,
  corDestaque: corHex,
  feitoComPyx: z.boolean(),
});
export type MarcaEmpresa = z.infer<typeof MarcaEmpresa>;

export const ConfiguracoesEmpresa = z.object({
  estadosAtendidos: z.array(z.string().regex(/^[A-Z]{2}$/)),
  diasLeadParado: z.number().int().positive(),
  origensLead: z.array(z.string().min(1)),
  motivosPerda: z.array(z.string().min(1)),
  validadeConviteDias: z.number().int().positive(),
});
export type ConfiguracoesEmpresa = z.infer<typeof ConfiguracoesEmpresa>;

export const CONFIGURACOES_PADRAO: ConfiguracoesEmpresa = {
  estadosAtendidos: [],
  diasLeadParado: 3,
  origensLead: ["anúncio", "site", "vendedor", "indicação", "WhatsApp", "campanha"],
  motivosPerda: [
    "Sem resposta",
    "Preço",
    "Fechou com outra empresa",
    "Fora da área atendida",
    "Conta abaixo do mínimo",
    "Outro",
  ],
  validadeConviteDias: 7,
};

export function marcaPadrao(nome: string): MarcaEmpresa {
  return {
    nomeExibicao: nome,
    corPrimaria: "#1F2937",
    corFundo: "#F9FAFB",
    corDestaque: "#2563EB",
    feitoComPyx: true,
  };
}

export const empresaSituacaoValues = ["ativa", "suspensa"] as const;
export const empresaSituacaoEnum = pgEnum("empresa_situacao", empresaSituacaoValues);

export const planosTable = pgTable("planos", {
  id: serial("id").primaryKey(),
  nome: text("nome").notNull().unique(),
  limiteUsuarios: integer("limite_usuarios"),
  limiteClientes: integer("limite_clientes"),
  limiteMensagensMes: integer("limite_mensagens_mes"),
  criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
});

export const empresasTable = pgTable("empresas", {
  id: serial("id").primaryKey(),
  nome: text("nome").notNull(),
  slug: text("slug").notNull().unique(),
  situacao: empresaSituacaoEnum("situacao").notNull().default("ativa"),
  planoId: integer("plano_id")
    .notNull()
    .references(() => planosTable.id),
  assinaturaVenceEm: timestamp("assinatura_vence_em", { withTimezone: true }),
  dominio: text("dominio").unique(),
  marca: jsonb("marca").$type<MarcaEmpresa>().notNull(),
  configuracoes: jsonb("configuracoes").$type<ConfiguracoesEmpresa>().notNull(),
  criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
  atualizadoEm: timestamp("atualizado_em", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export const empresaIdColuna = () =>
  integer("empresa_id")
    .notNull()
    .default(sql`coalesce(app.empresa_id(), app.empresa_padrao())`)
    .references(() => empresasTable.id);

/** Para as tabelas novas (fase 1B): só o código novo grava nelas, sempre com contexto. */
export const empresaIdColunaDoContexto = () =>
  integer("empresa_id")
    .notNull()
    .default(sql`app.empresa_id()`)
    .references(() => empresasTable.id);

export type Plano = typeof planosTable.$inferSelect;
export type Empresa = typeof empresasTable.$inferSelect;
