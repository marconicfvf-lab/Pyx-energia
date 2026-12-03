-- Expansão: o código que está em produção grava só leads.stage e leads.source, sem contexto;
-- continua funcionando sobre este esquema. Colunas novas têm padrão ou são preenchidas por
-- gatilho; nada é removido nem renomeado. O ALTER TYPE ... ADD VALUE abaixo não pode ser
-- usado dentro desta mesma migração (por isso as políticas comparam type::text).
CREATE TYPE "public"."lead_etapa" AS ENUM('novo_lead', 'fatura_recebida', 'proposta_enviada', 'assinatura', 'cliente_ativo', 'perdido');
--> statement-breakpoint
ALTER TYPE "public"."activity_type" ADD VALUE 'mudanca_responsavel';
--> statement-breakpoint
CREATE TABLE "avisos" (
	"id" serial PRIMARY KEY NOT NULL,
	"empresa_id" integer DEFAULT app.empresa_id() NOT NULL,
	"tipo" text NOT NULL,
	"lead_id" integer NOT NULL,
	"solicitante_membro_id" integer,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"resolvido_em" timestamp with time zone,
	"resolvido_por_membro_id" integer,
	CONSTRAINT "avisos_empresa_id_id" UNIQUE("empresa_id","id")
);
--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "etapa" "lead_etapa" DEFAULT 'novo_lead' NOT NULL;
--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "origem" text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "responsavel_membro_id" integer;
--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "ultima_movimentacao_em" timestamp with time zone DEFAULT now() NOT NULL;
--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "motivo_perda" text;
--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "observacao_perda" text;
--> statement-breakpoint
ALTER TABLE "activities" ADD COLUMN "autor_membro_id" integer;
--> statement-breakpoint
ALTER TABLE "avisos" ADD CONSTRAINT "avisos_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "avisos" ADD CONSTRAINT "avisos_lead_da_empresa_fk" FOREIGN KEY ("empresa_id","lead_id") REFERENCES "public"."leads"("empresa_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "avisos" ADD CONSTRAINT "avisos_solicitante_da_empresa_fk" FOREIGN KEY ("empresa_id","solicitante_membro_id") REFERENCES "public"."membros"("empresa_id","id") ON DELETE SET NULL ("solicitante_membro_id") ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "avisos" ADD CONSTRAINT "avisos_resolvido_por_da_empresa_fk" FOREIGN KEY ("empresa_id","resolvido_por_membro_id") REFERENCES "public"."membros"("empresa_id","id") ON DELETE SET NULL ("resolvido_por_membro_id") ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "avisos_aberto_por_lead_e_solicitante" ON "avisos" USING btree ("empresa_id","lead_id","solicitante_membro_id") WHERE "avisos"."resolvido_em" IS NULL;
--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_responsavel_da_empresa_fk" FOREIGN KEY ("empresa_id","responsavel_membro_id") REFERENCES "public"."membros"("empresa_id","id") ON DELETE SET NULL ("responsavel_membro_id") ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "activities" ADD CONSTRAINT "activities_autor_da_empresa_fk" FOREIGN KEY ("empresa_id","autor_membro_id") REFERENCES "public"."membros"("empresa_id","id") ON DELETE SET NULL ("autor_membro_id") ON UPDATE no action;
--> statement-breakpoint
-- Conversões entre o funil antigo (stage, 9 valores) e o novo (etapa, 6 valores).
CREATE FUNCTION app.etapa_de_stage(p_stage public.lead_stage) RETURNS public.lead_etapa
  LANGUAGE sql IMMUTABLE
  SET search_path = pg_catalog, pg_temp
  AS $$
    SELECT CASE p_stage
      WHEN 'novo' THEN 'novo_lead'::public.lead_etapa
      WHEN 'qualificacao' THEN 'novo_lead'::public.lead_etapa
      WHEN 'fatura' THEN 'fatura_recebida'::public.lead_etapa
      WHEN 'proposta' THEN 'proposta_enviada'::public.lead_etapa
      WHEN 'documentos' THEN 'assinatura'::public.lead_etapa
      WHEN 'assinatura' THEN 'assinatura'::public.lead_etapa
      WHEN 'ativacao' THEN 'assinatura'::public.lead_etapa
      WHEN 'ganho' THEN 'cliente_ativo'::public.lead_etapa
      WHEN 'perdido' THEN 'perdido'::public.lead_etapa
    END
  $$;
--> statement-breakpoint
CREATE FUNCTION app.stage_de_etapa(p_etapa public.lead_etapa) RETURNS public.lead_stage
  LANGUAGE sql IMMUTABLE
  SET search_path = pg_catalog, pg_temp
  AS $$
    SELECT CASE p_etapa
      WHEN 'novo_lead' THEN 'novo'::public.lead_stage
      WHEN 'fatura_recebida' THEN 'fatura'::public.lead_stage
      WHEN 'proposta_enviada' THEN 'proposta'::public.lead_stage
      WHEN 'assinatura' THEN 'assinatura'::public.lead_stage
      WHEN 'cliente_ativo' THEN 'ganho'::public.lead_stage
      WHEN 'perdido' THEN 'perdido'::public.lead_stage
    END
  $$;
--> statement-breakpoint
-- O rótulo de source vem de withAttribution: "<origem> | utm_source=x utm_medium=cpc gclid=y".
-- Parâmetros de anúncio em qualquer posição; as demais origens pela parte antes de " | ".
CREATE FUNCTION app.origem_de_source(p_source text) RETURNS text
  LANGUAGE sql IMMUTABLE
  SET search_path = pg_catalog, pg_temp
  AS $$
    SELECT CASE
      WHEN lower(coalesce(p_source, '')) ~ '(gclid|gbraid|wbraid|fbclid)'
        OR lower(coalesce(p_source, '')) ~ 'utm_medium=(cpc|ppc|paid|paid_social)([^a-z0-9_]|$)'
        THEN 'anúncio'
      WHEN lower(coalesce(p_source, '')) LIKE 'campanha:%' THEN 'campanha'
      WHEN lower(btrim(split_part(coalesce(p_source, ''), ' | ', 1))) = 'indicacao' THEN 'indicação'
      WHEN lower(btrim(split_part(coalesce(p_source, ''), ' | ', 1))) = 'whatsapp' THEN 'WhatsApp'
      ELSE 'site'
    END
  $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.etapa_de_stage(public.lead_stage), app.stage_de_etapa(public.lead_etapa), app.origem_de_source(text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.etapa_de_stage(public.lead_stage), app.stage_de_etapa(public.lead_etapa), app.origem_de_source(text) TO app_pyx;
--> statement-breakpoint
-- Conversão dos dados existentes (antes dos gatilhos e da restrição de origem).
UPDATE public.leads
   SET etapa = app.etapa_de_stage(stage),
       origem = app.origem_de_source(source),
       ultima_movimentacao_em = updated_at;
--> statement-breakpoint
-- Validada depois da conversão: o gatilho BEFORE preenche origem em toda gravação nova.
ALTER TABLE "leads" ADD CONSTRAINT "leads_origem_preenchida" CHECK ("leads"."origem" <> '');
--> statement-breakpoint
-- Mantém etapa e stage coerentes. O código atual grava só stage; o novo grava só etapa.
-- Etapa que já corresponde ao stage não o altera (documentos e ativacao ficam como estão).
CREATE FUNCTION app.leads_sincroniza() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog, pg_temp
  AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.origem = '' THEN
      NEW.origem := app.origem_de_source(NEW.source);
    END IF;
    IF app.etapa_de_stage(NEW.stage) IS DISTINCT FROM NEW.etapa THEN
      IF NEW.etapa = 'novo_lead' THEN
        NEW.etapa := app.etapa_de_stage(NEW.stage);
      ELSE
        NEW.stage := app.stage_de_etapa(NEW.etapa);
      END IF;
    END IF;
  ELSE
    IF NEW.etapa IS DISTINCT FROM OLD.etapa THEN
      IF app.etapa_de_stage(NEW.stage) IS DISTINCT FROM NEW.etapa THEN
        NEW.stage := app.stage_de_etapa(NEW.etapa);
      END IF;
    ELSIF NEW.stage IS DISTINCT FROM OLD.stage THEN
      NEW.etapa := app.etapa_de_stage(NEW.stage);
    END IF;
    IF NEW.etapa IS DISTINCT FROM OLD.etapa THEN
      NEW.ultima_movimentacao_em := now();
    END IF;
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
-- O vendedor altera os dados do próprio lead, mas não a etapa, o responsável, a perda nem a empresa.
CREATE FUNCTION app.leads_campos_do_administrador() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog, pg_temp
  AS $$
BEGIN
  IF app.perfil() = 'vendedor' AND (
    NEW.etapa IS DISTINCT FROM OLD.etapa
    OR NEW.stage IS DISTINCT FROM OLD.stage
    OR NEW.responsavel_membro_id IS DISTINCT FROM OLD.responsavel_membro_id
    OR NEW.motivo_perda IS DISTINCT FROM OLD.motivo_perda
    OR NEW.observacao_perda IS DISTINCT FROM OLD.observacao_perda
    OR NEW.empresa_id IS DISTINCT FROM OLD.empresa_id
  ) THEN
    RAISE EXCEPTION 'Esta alteração do lead é só do administrador'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER leads_sincroniza BEFORE INSERT OR UPDATE ON "leads"
  FOR EACH ROW EXECUTE FUNCTION app.leads_sincroniza();
--> statement-breakpoint
CREATE TRIGGER leads_campos_do_administrador BEFORE UPDATE ON "leads"
  FOR EACH ROW EXECUTE FUNCTION app.leads_campos_do_administrador();
--> statement-breakpoint
-- Movimentação: nota, mensagem, tarefa concluída e mudança de etapa avançam ultima_movimentacao_em.
-- Roda como quem chamou: o vendedor só atualiza o próprio lead, que a política dele permite.
CREATE FUNCTION app.toca_lead(p_empresa integer, p_lead integer) RETURNS void
  LANGUAGE sql
  SET search_path = pg_catalog, pg_temp
  AS $$
    UPDATE public.leads SET ultima_movimentacao_em = now()
     WHERE empresa_id = p_empresa AND id = p_lead
  $$;
--> statement-breakpoint
CREATE FUNCTION app.movimenta_lead() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog, pg_temp
  AS $$
DECLARE
  v_lead integer;
BEGIN
  IF TG_TABLE_NAME = 'messages' THEN
    SELECT c.lead_id INTO v_lead
      FROM public.conversations c
     WHERE c.empresa_id = NEW.empresa_id AND c.id = NEW.conversation_id;
  ELSE
    v_lead := NEW.lead_id;
  END IF;
  IF v_lead IS NOT NULL THEN
    PERFORM app.toca_lead(NEW.empresa_id, v_lead);
  END IF;
  RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE TRIGGER activities_movimenta_lead AFTER INSERT ON "activities"
  FOR EACH ROW EXECUTE FUNCTION app.movimenta_lead();
--> statement-breakpoint
CREATE TRIGGER messages_movimenta_lead AFTER INSERT ON "messages"
  FOR EACH ROW EXECUTE FUNCTION app.movimenta_lead();
--> statement-breakpoint
CREATE TRIGGER follow_up_tasks_movimenta_lead AFTER UPDATE ON "follow_up_tasks"
  FOR EACH ROW WHEN (NEW.completed AND NOT OLD.completed) EXECUTE FUNCTION app.movimenta_lead();
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.leads_sincroniza(), app.leads_campos_do_administrador(), app.movimenta_lead(), app.toca_lead(integer, integer) FROM PUBLIC;
--> statement-breakpoint
-- Funções chamadas de dentro dos gatilhos valem para quem executa a gravação.
GRANT EXECUTE ON FUNCTION app.toca_lead(integer, integer) TO app_pyx;
--> statement-breakpoint
-- Aviso de contato repetido: o vendedor não lê nem grava avisos; só esta função inclui,
-- e só para a empresa do contexto.
CREATE FUNCTION app.avisar_contato_repetido(p_telefone text) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
DECLARE
  v_empresa integer := app.empresa_id();
  v_membro integer := app.membro_id();
  v_lead integer;
BEGIN
  IF v_empresa IS NULL
     OR v_membro IS NULL
     OR app.perfil() IS NULL
     OR app.perfil() NOT IN ('administrador', 'vendedor')
     OR NOT app.pode_gravar() THEN
    RAISE EXCEPTION 'Sem permissão para avisar contato repetido'
      USING ERRCODE = '42501';
  END IF;
  SELECT l.id INTO v_lead
    FROM public.leads l
   WHERE l.empresa_id = v_empresa AND l.phone = p_telefone;
  IF NOT FOUND THEN
    RETURN;
  END IF;
  INSERT INTO public.avisos (empresa_id, tipo, lead_id, solicitante_membro_id)
    VALUES (v_empresa, 'contato_repetido', v_lead, v_membro)
    ON CONFLICT DO NOTHING;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.avisar_contato_repetido(text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.avisar_contato_repetido(text) TO app_pyx;
--> statement-breakpoint
-- Mesmas colunas usuarios e leads, mais clientes (situação diferente de inativo).
DROP FUNCTION app.uso_da_empresa(integer);
--> statement-breakpoint
CREATE FUNCTION app.uso_da_empresa(p_empresa integer)
  RETURNS TABLE (usuarios integer, leads integer, clientes integer)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
    SELECT
      (SELECT count(*)::integer FROM public.membros m WHERE m.empresa_id = p_empresa AND m.ativo),
      (SELECT count(*)::integer FROM public.leads l WHERE l.empresa_id = p_empresa),
      (SELECT count(*)::integer FROM public.clientes c WHERE c.empresa_id = p_empresa AND c.situacao <> 'inativo')
  $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.uso_da_empresa(integer) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.uso_da_empresa(integer) TO plataforma_pyx;
--> statement-breakpoint
-- avisos: só o administrador lê e resolve; a entrada é pela função. A segurança por linha
-- fica ligada, não forçada, como nas demais tabelas de negócio.
ALTER TABLE "avisos" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT ON "avisos" TO app_pyx;
--> statement-breakpoint
GRANT UPDATE ("resolvido_em", "resolvido_por_membro_id") ON "avisos" TO app_pyx;
--> statement-breakpoint
CREATE POLICY avisos_app_ler ON "avisos" FOR SELECT TO app_pyx
  USING (empresa_id = app.empresa_id() AND app.perfil() = 'administrador');
--> statement-breakpoint
CREATE POLICY avisos_app_alterar ON "avisos" FOR UPDATE TO app_pyx
  USING (empresa_id = app.empresa_id() AND app.perfil() = 'administrador' AND app.pode_gravar())
  WITH CHECK (empresa_id = app.empresa_id() AND app.perfil() = 'administrador' AND app.pode_gravar());
--> statement-breakpoint
-- Carteira do vendedor: políticas novas, somadas (OR) às da 0004, que não mudam.
-- Ele vê o lead em que é responsável e o que pende dele; toda gravação exige pode_gravar().
-- type::text porque mudanca_responsavel foi criado nesta mesma migração.
DO $$
DECLARE
  v constant text := $e$empresa_id = app.empresa_id() AND app.perfil() = 'vendedor'$e$;
  vg constant text := v || ' AND app.pode_gravar()';
  lead_visivel constant text := $e$EXISTS (
    SELECT 1 FROM public.leads l
    WHERE l.empresa_id = %1$I.empresa_id AND l.id = %1$I.lead_id
  )$e$;
BEGIN
  -- leads
  EXECUTE format('CREATE POLICY leads_vendedor_ler ON public.leads FOR SELECT TO app_pyx USING (%s AND responsavel_membro_id = app.membro_id())', v);
  EXECUTE format($p$CREATE POLICY leads_vendedor_incluir ON public.leads FOR INSERT TO app_pyx
    WITH CHECK (%s AND responsavel_membro_id = app.membro_id() AND etapa = 'novo_lead' AND motivo_perda IS NULL)$p$, vg);
  EXECUTE format('CREATE POLICY leads_vendedor_alterar ON public.leads FOR UPDATE TO app_pyx USING (%1$s AND responsavel_membro_id = app.membro_id()) WITH CHECK (%1$s AND responsavel_membro_id = app.membro_id())', vg);

  -- activities
  EXECUTE format('CREATE POLICY activities_vendedor_ler ON public.activities FOR SELECT TO app_pyx USING (%s AND %s)', v, format(lead_visivel, 'activities'));
  EXECUTE format($p$CREATE POLICY activities_vendedor_incluir ON public.activities FOR INSERT TO app_pyx
    WITH CHECK (%s AND %s AND type::text NOT IN ('mudanca_etapa', 'mudanca_responsavel')
                AND autor_membro_id = app.membro_id())$p$, vg, format(lead_visivel, 'activities'));

  -- follow_up_tasks
  EXECUTE format('CREATE POLICY follow_up_tasks_vendedor_ler ON public.follow_up_tasks FOR SELECT TO app_pyx USING (%s AND %s)', v, format(lead_visivel, 'follow_up_tasks'));
  EXECUTE format('CREATE POLICY follow_up_tasks_vendedor_incluir ON public.follow_up_tasks FOR INSERT TO app_pyx WITH CHECK (%s AND %s)', vg, format(lead_visivel, 'follow_up_tasks'));
  EXECUTE format('CREATE POLICY follow_up_tasks_vendedor_alterar ON public.follow_up_tasks FOR UPDATE TO app_pyx USING (%1$s AND %2$s) WITH CHECK (%1$s AND %2$s)', vg, format(lead_visivel, 'follow_up_tasks'));

  -- lead_documents
  EXECUTE format('CREATE POLICY lead_documents_vendedor_ler ON public.lead_documents FOR SELECT TO app_pyx USING (%s AND %s)', v, format(lead_visivel, 'lead_documents'));
  EXECUTE format('CREATE POLICY lead_documents_vendedor_incluir ON public.lead_documents FOR INSERT TO app_pyx WITH CHECK (%s AND %s)', vg, format(lead_visivel, 'lead_documents'));

  -- conversations e messages: só leitura
  EXECUTE format('CREATE POLICY conversations_vendedor_ler ON public.conversations FOR SELECT TO app_pyx USING (%s AND %s)', v, format(lead_visivel, 'conversations'));
  EXECUTE format($p$CREATE POLICY messages_vendedor_ler ON public.messages FOR SELECT TO app_pyx
    USING (%s AND EXISTS (
      SELECT 1 FROM public.conversations c
      WHERE c.empresa_id = messages.empresa_id AND c.id = messages.conversation_id
    ))$p$, v);
END $$;
