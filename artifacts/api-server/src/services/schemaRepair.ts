import type { SchemaGaps } from "./schemaCheck.ts";

/**
 * Conserto temporário (dez/2026). O banco de produção ficou sem três mudanças
 * do fim de novembro, porque o esquema só chegava lá por comando manual. Este
 * arquivo diz o que se sabe consertar e com quais comandos; quem executa é
 * `schemaRepairRun.ts`. Sai do código junto com o diagnóstico, quando as
 * migrações versionadas da fase 1 entrarem em produção.
 */
const KNOWN: SchemaGaps = {
  missingTables: ["lead_documents"],
  missingColumns: ["leads.contract_years", "leads.generator_name"],
  missingEnums: ["document_kind"],
  missingEnumValues: [],
};

export type RepairDecision = "nada" | "consertar" | "desconhecido";

/**
 * Só conserta quando tudo o que falta está na lista conhecida. Se faltar
 * qualquer outra coisa, o banco não está no estado que este conserto supõe e
 * ele não mexe em nada.
 */
export function decideRepair(gaps: SchemaGaps): RepairDecision {
  const keys = ["missingTables", "missingColumns", "missingEnums", "missingEnumValues"] as const;
  let missing = 0;
  for (const key of keys) {
    for (const item of gaps[key]) {
      if (!KNOWN[key].includes(item)) return "desconhecido";
      missing += 1;
    }
  }
  return missing === 0 ? "nada" : "consertar";
}

/**
 * Comandos que só acrescentam e podem rodar mais de uma vez. As definições
 * são as mesmas da migração-base da fase 1 (`0000_base`), para o banco ficar
 * igual ao que ela espera. A tabela de documentos nasce com a proteção por
 * linha ligada: o dono da tabela (a conexão do site) continua lendo e
 * gravando, e nenhum outro papel do banco enxerga os arquivos dos clientes.
 */
export const REPAIR_STATEMENTS: readonly string[] = [
  `DO $$ BEGIN
     IF NOT EXISTS (
       SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
        WHERE n.nspname = 'public' AND t.typname = 'document_kind'
     ) THEN
       CREATE TYPE "public"."document_kind" AS ENUM('fatura', 'documento', 'outro');
     END IF;
   END $$`,
  `ALTER TABLE "public"."leads" ADD COLUMN IF NOT EXISTS "contract_years" integer`,
  `ALTER TABLE "public"."leads" ADD COLUMN IF NOT EXISTS "generator_name" text`,
  `CREATE TABLE IF NOT EXISTS "public"."lead_documents" (
     "id" serial PRIMARY KEY NOT NULL,
     "lead_id" integer NOT NULL,
     "kind" "public"."document_kind" DEFAULT 'outro' NOT NULL,
     "mime_type" text NOT NULL,
     "file_name" text,
     "caption" text,
     "content" "bytea" NOT NULL,
     "provider_message_id" text,
     "created_at" timestamp with time zone DEFAULT now() NOT NULL
   )`,
  `DO $$ BEGIN
     IF NOT EXISTS (
       SELECT 1 FROM pg_constraint
        WHERE conname = 'lead_documents_lead_id_leads_id_fk'
          AND conrelid = '"public"."lead_documents"'::regclass
     ) THEN
       ALTER TABLE "public"."lead_documents"
         ADD CONSTRAINT "lead_documents_lead_id_leads_id_fk"
         FOREIGN KEY ("lead_id") REFERENCES "public"."leads"("id")
         ON DELETE cascade ON UPDATE no action;
     END IF;
   END $$`,
  `ALTER TABLE "public"."lead_documents" ENABLE ROW LEVEL SECURITY`,
];
