CREATE TYPE "public"."customer_type" AS ENUM('CPF', 'CNPJ');--> statement-breakpoint
CREATE TYPE "public"."lead_stage" AS ENUM('novo', 'qualificacao', 'fatura', 'proposta', 'documentos', 'assinatura', 'ativacao', 'ganho', 'perdido');--> statement-breakpoint
CREATE TYPE "public"."brazil_state" AS ENUM('PE', 'CE', 'AL', 'BA', 'MA', 'PB', 'PI', 'RN', 'SE', 'AC', 'AM', 'AP', 'DF', 'ES', 'GO', 'MG', 'MS', 'MT', 'PA', 'PR', 'RJ', 'RO', 'RR', 'RS', 'SC', 'SP', 'TO');--> statement-breakpoint
CREATE TYPE "public"."activity_type" AS ENUM('nota', 'ligacao', 'whatsapp', 'email', 'mudanca_etapa');--> statement-breakpoint
CREATE TYPE "public"."conversation_channel" AS ENUM('whatsapp', 'site');--> statement-breakpoint
CREATE TYPE "public"."conversation_status" AS ENUM('bot', 'humano', 'encerrada');--> statement-breakpoint
CREATE TYPE "public"."message_direction" AS ENUM('entrada', 'saida');--> statement-breakpoint
CREATE TYPE "public"."campaign_status" AS ENUM('rascunho', 'ativa', 'pausada', 'concluida');--> statement-breakpoint
CREATE TYPE "public"."contact_status" AS ENUM('novo', 'enviado', 'respondeu', 'invalido', 'optout', 'falhou');--> statement-breakpoint
CREATE TYPE "public"."document_kind" AS ENUM('fatura', 'documento', 'outro');--> statement-breakpoint
CREATE TABLE "leads" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"phone" text NOT NULL,
	"customer_type" "customer_type",
	"cpf_cnpj" text,
	"company" text,
	"job_title" text,
	"segment" text,
	"unit_count" integer,
	"state" "brazil_state",
	"city" text,
	"distributor" text,
	"average_bill" real,
	"contract_years" integer,
	"generator_name" text,
	"estimated_monthly_savings" real,
	"estimated_annual_savings" real,
	"source" text DEFAULT 'calculator' NOT NULL,
	"stage" "lead_stage" DEFAULT 'novo' NOT NULL,
	"consent_at" timestamp with time zone,
	"consent_text" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"next_follow_up_at" timestamp with time zone,
	"notes" text
);
--> statement-breakpoint
CREATE TABLE "activities" (
	"id" serial PRIMARY KEY NOT NULL,
	"lead_id" integer NOT NULL,
	"type" "activity_type" DEFAULT 'nota' NOT NULL,
	"content" text NOT NULL,
	"author_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "follow_up_tasks" (
	"id" serial PRIMARY KEY NOT NULL,
	"lead_id" integer NOT NULL,
	"title" text NOT NULL,
	"due_at" timestamp with time zone NOT NULL,
	"completed" boolean DEFAULT false NOT NULL,
	"completed_at" timestamp with time zone,
	"assigned_to" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "conversations" (
	"id" serial PRIMARY KEY NOT NULL,
	"lead_id" integer,
	"channel" "conversation_channel" NOT NULL,
	"contact_key" text NOT NULL,
	"display_name" text,
	"status" "conversation_status" DEFAULT 'bot' NOT NULL,
	"bot_enabled" boolean DEFAULT true NOT NULL,
	"last_inbound_at" timestamp with time zone,
	"last_outbound_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "messages" (
	"id" serial PRIMARY KEY NOT NULL,
	"conversation_id" integer NOT NULL,
	"direction" "message_direction" NOT NULL,
	"body" text NOT NULL,
	"media_url" text,
	"provider_message_id" text,
	"from_agent" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "campaigns" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"message_template" text NOT NULL,
	"status" "campaign_status" DEFAULT 'rascunho' NOT NULL,
	"daily_limit" integer DEFAULT 80 NOT NULL,
	"min_interval_seconds" integer DEFAULT 90 NOT NULL,
	"window_start_hour" integer DEFAULT 9 NOT NULL,
	"window_end_hour" integer DEFAULT 18 NOT NULL,
	"last_sent_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "contacts" (
	"id" serial PRIMARY KEY NOT NULL,
	"campaign_id" integer,
	"lead_id" integer,
	"name" text NOT NULL,
	"phone" text NOT NULL,
	"city" text,
	"business" text,
	"status" "contact_status" DEFAULT 'novo' NOT NULL,
	"failure_reason" text,
	"sent_at" timestamp with time zone,
	"replied_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "opt_outs" (
	"id" serial PRIMARY KEY NOT NULL,
	"phone" text NOT NULL,
	"reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "lead_documents" (
	"id" serial PRIMARY KEY NOT NULL,
	"lead_id" integer NOT NULL,
	"kind" "document_kind" DEFAULT 'outro' NOT NULL,
	"mime_type" text NOT NULL,
	"file_name" text,
	"caption" text,
	"content" "bytea" NOT NULL,
	"provider_message_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "activities" ADD CONSTRAINT "activities_lead_id_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."leads"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "follow_up_tasks" ADD CONSTRAINT "follow_up_tasks_lead_id_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."leads"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_lead_id_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."leads"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contacts" ADD CONSTRAINT "contacts_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contacts" ADD CONSTRAINT "contacts_lead_id_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."leads"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lead_documents" ADD CONSTRAINT "lead_documents_lead_id_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."leads"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "leads_phone" ON "leads" USING btree ("phone");--> statement-breakpoint
CREATE UNIQUE INDEX "conversations_channel_contact_key" ON "conversations" USING btree ("channel","contact_key");--> statement-breakpoint
CREATE UNIQUE INDEX "contacts_campaign_phone" ON "contacts" USING btree ("campaign_id","phone");--> statement-breakpoint
CREATE UNIQUE INDEX "opt_outs_phone" ON "opt_outs" USING btree ("phone");