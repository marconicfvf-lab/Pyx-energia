-- O valor padrão preenche as linhas existentes com a PYX (app.empresa_padrao) e mantém
-- o código antigo, que grava sem contexto, funcionando até a contração.
ALTER TABLE "leads" ADD COLUMN "empresa_id" integer DEFAULT coalesce(app.empresa_id(), app.empresa_padrao()) NOT NULL;
--> statement-breakpoint
ALTER TABLE "activities" ADD COLUMN "empresa_id" integer DEFAULT coalesce(app.empresa_id(), app.empresa_padrao()) NOT NULL;
--> statement-breakpoint
ALTER TABLE "follow_up_tasks" ADD COLUMN "empresa_id" integer DEFAULT coalesce(app.empresa_id(), app.empresa_padrao()) NOT NULL;
--> statement-breakpoint
ALTER TABLE "conversations" ADD COLUMN "empresa_id" integer DEFAULT coalesce(app.empresa_id(), app.empresa_padrao()) NOT NULL;
--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "empresa_id" integer DEFAULT coalesce(app.empresa_id(), app.empresa_padrao()) NOT NULL;
--> statement-breakpoint
ALTER TABLE "campaigns" ADD COLUMN "empresa_id" integer DEFAULT coalesce(app.empresa_id(), app.empresa_padrao()) NOT NULL;
--> statement-breakpoint
ALTER TABLE "contacts" ADD COLUMN "empresa_id" integer DEFAULT coalesce(app.empresa_id(), app.empresa_padrao()) NOT NULL;
--> statement-breakpoint
ALTER TABLE "opt_outs" ADD COLUMN "empresa_id" integer DEFAULT coalesce(app.empresa_id(), app.empresa_padrao()) NOT NULL;
--> statement-breakpoint
ALTER TABLE "lead_documents" ADD COLUMN "empresa_id" integer DEFAULT coalesce(app.empresa_id(), app.empresa_padrao()) NOT NULL;
--> statement-breakpoint
-- Índices únicos por empresa ao lado dos antigos, que só saem na contração.
CREATE UNIQUE INDEX "leads_empresa_id_phone" ON "leads" USING btree ("empresa_id","phone");
--> statement-breakpoint
CREATE UNIQUE INDEX "conversations_empresa_id_channel_contact_key" ON "conversations" USING btree ("empresa_id","channel","contact_key");
--> statement-breakpoint
CREATE UNIQUE INDEX "opt_outs_empresa_id_phone" ON "opt_outs" USING btree ("empresa_id","phone");
--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_empresa_id_id" UNIQUE("empresa_id","id");
--> statement-breakpoint
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_empresa_id_id" UNIQUE("empresa_id","id");
--> statement-breakpoint
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_empresa_id_id" UNIQUE("empresa_id","id");
--> statement-breakpoint
-- Chaves compostas: uma linha filha só aponta para pai da mesma empresa. As de
-- SET NULL limpam só lead_id, nunca empresa_id.
ALTER TABLE "leads" ADD CONSTRAINT "leads_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "activities" ADD CONSTRAINT "activities_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "activities" ADD CONSTRAINT "activities_lead_da_empresa_fk" FOREIGN KEY ("empresa_id","lead_id") REFERENCES "public"."leads"("empresa_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "follow_up_tasks" ADD CONSTRAINT "follow_up_tasks_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "follow_up_tasks" ADD CONSTRAINT "follow_up_tasks_lead_da_empresa_fk" FOREIGN KEY ("empresa_id","lead_id") REFERENCES "public"."leads"("empresa_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_lead_da_empresa_fk" FOREIGN KEY ("empresa_id","lead_id") REFERENCES "public"."leads"("empresa_id","id") ON DELETE SET NULL ("lead_id") ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_conversa_da_empresa_fk" FOREIGN KEY ("empresa_id","conversation_id") REFERENCES "public"."conversations"("empresa_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "contacts" ADD CONSTRAINT "contacts_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "contacts" ADD CONSTRAINT "contacts_campanha_da_empresa_fk" FOREIGN KEY ("empresa_id","campaign_id") REFERENCES "public"."campaigns"("empresa_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "contacts" ADD CONSTRAINT "contacts_lead_da_empresa_fk" FOREIGN KEY ("empresa_id","lead_id") REFERENCES "public"."leads"("empresa_id","id") ON DELETE SET NULL ("lead_id") ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "opt_outs" ADD CONSTRAINT "opt_outs_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "lead_documents" ADD CONSTRAINT "lead_documents_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "lead_documents" ADD CONSTRAINT "lead_documents_lead_da_empresa_fk" FOREIGN KEY ("empresa_id","lead_id") REFERENCES "public"."leads"("empresa_id","id") ON DELETE cascade ON UPDATE no action;
