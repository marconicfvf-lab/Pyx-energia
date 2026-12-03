-- Acesso aos esquemas e às funções de contexto. Nada vai para PUBLIC.
GRANT USAGE ON SCHEMA public TO app_pyx, plataforma_pyx;
--> statement-breakpoint
GRANT USAGE ON SCHEMA app TO app_pyx, plataforma_pyx;
--> statement-breakpoint
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.empresa_id(), app.usuario_id(), app.membro_id(), app.perfil(), app.pode_gravar(), app.empresa_padrao()
  TO app_pyx, plataforma_pyx;
--> statement-breakpoint
-- Números de uso para a plataforma, sem dar a ela leitura das tabelas de negócio.
CREATE FUNCTION app.uso_da_empresa(p_empresa integer)
  RETURNS TABLE (usuarios integer, leads integer)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
    SELECT
      (SELECT count(*)::integer FROM public.membros m WHERE m.empresa_id = p_empresa AND m.ativo),
      (SELECT count(*)::integer FROM public.leads l WHERE l.empresa_id = p_empresa)
  $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.uso_da_empresa(integer) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.uso_da_empresa(integer) TO plataforma_pyx;
--> statement-breakpoint
-- Tabelas de negócio: só app_pyx, só a empresa do contexto, só administrador ou sistema;
-- gravar exige também app.pode_gravar(). A segurança por linha fica ligada, não forçada:
-- o dono (código atual) continua lendo tudo até a contração.
DO $$
DECLARE
  t text;
  escopo constant text := $e$empresa_id = app.empresa_id() AND app.perfil() IN ('administrador', 'sistema')$e$;
  gravar constant text := escopo || ' AND app.pode_gravar()';
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'leads', 'activities', 'follow_up_tasks', 'lead_documents',
    'conversations', 'messages', 'campaigns', 'contacts', 'opt_outs'
  ] LOOP
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO app_pyx', t);
    EXECUTE format('GRANT USAGE ON SEQUENCE %s TO app_pyx', pg_get_serial_sequence('public.' || t, 'id'));
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO app_pyx USING (%s)', t || '_app_ler', t, escopo);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR INSERT TO app_pyx WITH CHECK (%s)', t || '_app_incluir', t, gravar);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR UPDATE TO app_pyx USING (%s) WITH CHECK (%s)', t || '_app_alterar', t, gravar, gravar);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR DELETE TO app_pyx USING (%s)', t || '_app_apagar', t, gravar);
  END LOOP;
END $$;
--> statement-breakpoint
-- planos
ALTER TABLE "planos" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT ON "planos" TO app_pyx;
--> statement-breakpoint
CREATE POLICY planos_app_ler ON "planos" FOR SELECT TO app_pyx
  USING (id = (SELECT e.plano_id FROM public.empresas e WHERE e.id = app.empresa_id()));
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "planos" TO plataforma_pyx;
--> statement-breakpoint
GRANT USAGE ON SEQUENCE planos_id_seq TO plataforma_pyx;
--> statement-breakpoint
CREATE POLICY planos_plataforma ON "planos" FOR ALL TO plataforma_pyx USING (true) WITH CHECK (true);
--> statement-breakpoint
-- empresas: a empresa só altera marca e configuracoes (concessão por coluna); situação,
-- plano, vencimento, slug, nome e domínio ficam com a plataforma.
ALTER TABLE "empresas" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT ON "empresas" TO app_pyx;
--> statement-breakpoint
GRANT UPDATE (marca, configuracoes, atualizado_em) ON "empresas" TO app_pyx;
--> statement-breakpoint
CREATE POLICY empresas_app_ler ON "empresas" FOR SELECT TO app_pyx
  USING (id = app.empresa_id());
--> statement-breakpoint
CREATE POLICY empresas_app_alterar ON "empresas" FOR UPDATE TO app_pyx
  USING (id = app.empresa_id() AND app.perfil() = 'administrador' AND app.pode_gravar())
  WITH CHECK (id = app.empresa_id() AND app.perfil() = 'administrador' AND app.pode_gravar());
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "empresas" TO plataforma_pyx;
--> statement-breakpoint
GRANT USAGE ON SEQUENCE empresas_id_seq TO plataforma_pyx;
--> statement-breakpoint
CREATE POLICY empresas_plataforma ON "empresas" FOR ALL TO plataforma_pyx USING (true) WITH CHECK (true);
--> statement-breakpoint
-- membros: o vínculo só nasce e some pela plataforma (aceite de convite). O administrador
-- vê os da própria empresa e altera só perfil e ativo; cada um vê o próprio vínculo
-- (da empresa do contexto). Sem INSERT nem troca de usuario_id, um administrador não
-- consegue se dar leitura sobre usuários de outra empresa.
ALTER TABLE "membros" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT ON "membros" TO app_pyx;
--> statement-breakpoint
GRANT UPDATE (perfil, ativo) ON "membros" TO app_pyx;
--> statement-breakpoint
CREATE POLICY membros_app_ler ON "membros" FOR SELECT TO app_pyx
  USING (empresa_id = app.empresa_id() AND (app.perfil() = 'administrador' OR id = app.membro_id()));
--> statement-breakpoint
CREATE POLICY membros_app_alterar ON "membros" FOR UPDATE TO app_pyx
  USING (empresa_id = app.empresa_id() AND app.perfil() = 'administrador' AND app.pode_gravar())
  WITH CHECK (empresa_id = app.empresa_id() AND app.perfil() = 'administrador' AND app.pode_gravar());
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "membros" TO plataforma_pyx;
--> statement-breakpoint
GRANT USAGE ON SEQUENCE membros_id_seq TO plataforma_pyx;
--> statement-breakpoint
CREATE POLICY membros_plataforma ON "membros" FOR ALL TO plataforma_pyx USING (true) WITH CHECK (true);
--> statement-breakpoint
-- convites
ALTER TABLE "convites" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "convites" TO app_pyx;
--> statement-breakpoint
GRANT USAGE ON SEQUENCE convites_id_seq TO app_pyx;
--> statement-breakpoint
CREATE POLICY convites_app_ler ON "convites" FOR SELECT TO app_pyx
  USING (empresa_id = app.empresa_id() AND app.perfil() = 'administrador');
--> statement-breakpoint
CREATE POLICY convites_app_incluir ON "convites" FOR INSERT TO app_pyx
  WITH CHECK (empresa_id = app.empresa_id() AND app.perfil() = 'administrador' AND app.pode_gravar());
--> statement-breakpoint
CREATE POLICY convites_app_alterar ON "convites" FOR UPDATE TO app_pyx
  USING (empresa_id = app.empresa_id() AND app.perfil() = 'administrador' AND app.pode_gravar())
  WITH CHECK (empresa_id = app.empresa_id() AND app.perfil() = 'administrador' AND app.pode_gravar());
--> statement-breakpoint
CREATE POLICY convites_app_apagar ON "convites" FOR DELETE TO app_pyx
  USING (empresa_id = app.empresa_id() AND app.perfil() = 'administrador' AND app.pode_gravar());
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "convites" TO plataforma_pyx;
--> statement-breakpoint
GRANT USAGE ON SEQUENCE convites_id_seq TO plataforma_pyx;
--> statement-breakpoint
CREATE POLICY convites_plataforma ON "convites" FOR ALL TO plataforma_pyx USING (true) WITH CHECK (true);
--> statement-breakpoint
-- usuarios: o administrador vê nome e e-mail de quem é membro da própria empresa; cada um
-- vê a própria linha. A empresa não grava aqui.
ALTER TABLE "usuarios" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT ON "usuarios" TO app_pyx;
--> statement-breakpoint
CREATE POLICY usuarios_app_ler ON "usuarios" FOR SELECT TO app_pyx
  USING (EXISTS (
    SELECT 1 FROM public.membros m
    WHERE m.usuario_id = usuarios.id
      AND m.empresa_id = app.empresa_id()
      AND (app.perfil() = 'administrador' OR m.id = app.membro_id())
  ));
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "usuarios" TO plataforma_pyx;
--> statement-breakpoint
GRANT USAGE ON SEQUENCE usuarios_id_seq TO plataforma_pyx;
--> statement-breakpoint
CREATE POLICY usuarios_plataforma ON "usuarios" FOR ALL TO plataforma_pyx USING (true) WITH CHECK (true);
--> statement-breakpoint
-- auditoria: só se inclui; ninguém além do dono altera ou apaga. A aplicação só grava
-- em nome do próprio contexto: empresa, perfil, membro e usuário precisam ser os dele.
ALTER TABLE "auditoria" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT ON "auditoria" TO app_pyx;
--> statement-breakpoint
GRANT INSERT ON "auditoria" TO plataforma_pyx;
--> statement-breakpoint
GRANT USAGE ON SEQUENCE auditoria_id_seq TO app_pyx, plataforma_pyx;
--> statement-breakpoint
CREATE POLICY auditoria_app_ler ON "auditoria" FOR SELECT TO app_pyx
  USING (empresa_id = app.empresa_id() AND app.perfil() = 'administrador');
--> statement-breakpoint
CREATE POLICY auditoria_app_incluir ON "auditoria" FOR INSERT TO app_pyx
  WITH CHECK (
    empresa_id = app.empresa_id()
    AND perfil = app.perfil()
    AND membro_id IS NOT DISTINCT FROM app.membro_id()
    AND usuario_id IS NOT DISTINCT FROM app.usuario_id()
  );
--> statement-breakpoint
CREATE POLICY auditoria_plataforma_incluir ON "auditoria" FOR INSERT TO plataforma_pyx WITH CHECK (true);
