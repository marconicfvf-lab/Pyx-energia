-- Segurança de dados: nenhuma empresa pode ter mais de uma entidade própria. Não adivinhamos
-- dado de negócio: se houver duplicidade (só possível em dados de desenvolvimento), a migração para.
DO $$
DECLARE
  v_empresas text;
BEGIN
  SELECT string_agg(empresa_id::text || ' (' || n || ' entidades próprias)', ', ' ORDER BY empresa_id)
    INTO v_empresas
    FROM (
      SELECT empresa_id, count(*) AS n
        FROM public.entidades_faturadoras
       WHERE tipo = 'propria'
       GROUP BY empresa_id
      HAVING count(*) > 1
    ) d;
  IF v_empresas IS NOT NULL THEN
    RAISE EXCEPTION 'Empresas com mais de uma entidade faturadora própria: %. Corrija os dados (deixe uma só) e rode a migração de novo.', v_empresas;
  END IF;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX "entidades_faturadoras_uma_propria_por_empresa" ON "entidades_faturadoras" USING btree ("empresa_id") WHERE "entidades_faturadoras"."tipo" = 'propria';
--> statement-breakpoint
-- O vendedor também não muda origem nem source, nem grava ultima_movimentacao_em direto
-- (pg_trigger_depth() = 1: comando do próprio vendedor). O caminho legítimo é app.toca_lead,
-- chamada por gatilhos AFTER (profundidade 1), cujo UPDATE chega aqui na profundidade 2.
CREATE OR REPLACE FUNCTION app.leads_campos_do_administrador() RETURNS trigger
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
    OR NEW.origem IS DISTINCT FROM OLD.origem
    OR NEW.source IS DISTINCT FROM OLD.source
    OR (pg_trigger_depth() = 1 AND NEW.ultima_movimentacao_em IS DISTINCT FROM OLD.ultima_movimentacao_em)
  ) THEN
    RAISE EXCEPTION 'Esta alteração do lead é só do administrador'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.leads_campos_do_administrador() FROM PUBLIC;
--> statement-breakpoint
-- Lead novo do vendedor: sem observação de perda, como já era sem motivo.
DROP POLICY leads_vendedor_incluir ON public.leads;
--> statement-breakpoint
CREATE POLICY leads_vendedor_incluir ON public.leads FOR INSERT TO app_pyx
  WITH CHECK (
    empresa_id = app.empresa_id() AND app.perfil() = 'vendedor' AND app.pode_gravar()
    AND responsavel_membro_id = app.membro_id() AND etapa = 'novo_lead'
    AND motivo_perda IS NULL AND observacao_perda IS NULL
  );
--> statement-breakpoint
-- O robô (sistema) não lê clientes: só o administrador, ou o vendedor responsável.
DROP POLICY clientes_app_ler ON public.clientes;
--> statement-breakpoint
CREATE POLICY clientes_app_ler ON public.clientes FOR SELECT TO app_pyx
  USING (
    empresa_id = app.empresa_id() AND (
      app.perfil() = 'administrador'
      OR (app.perfil() = 'vendedor' AND responsavel_membro_id = app.membro_id())
    )
  );
--> statement-breakpoint
-- Quem resolve o aviso é o próprio administrador que está agindo.
DROP POLICY avisos_app_alterar ON public.avisos;
--> statement-breakpoint
CREATE POLICY avisos_app_alterar ON public.avisos FOR UPDATE TO app_pyx
  USING (empresa_id = app.empresa_id() AND app.perfil() = 'administrador' AND app.pode_gravar())
  WITH CHECK (
    empresa_id = app.empresa_id() AND app.perfil() = 'administrador' AND app.pode_gravar()
    AND (resolvido_por_membro_id IS NULL OR resolvido_por_membro_id = app.membro_id())
  );
