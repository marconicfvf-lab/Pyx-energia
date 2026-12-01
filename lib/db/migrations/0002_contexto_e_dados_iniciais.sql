-- Papéis sem login. Papéis valem para o cluster inteiro e a migração pode rodar ao mesmo
-- tempo em vários bancos do mesmo cluster: quem chega depois encontra o papel pronto
-- (duplicate_object) ou esbarra na criação ainda não confirmada do outro (unique_violation).
DO $$
BEGIN
  CREATE ROLE app_pyx NOLOGIN;
EXCEPTION WHEN duplicate_object OR unique_violation THEN NULL;
END $$;
--> statement-breakpoint
DO $$
BEGIN
  CREATE ROLE plataforma_pyx NOLOGIN;
EXCEPTION WHEN duplicate_object OR unique_violation THEN NULL;
END $$;
--> statement-breakpoint
-- Um papel com o mesmo nome criado antes por outra via não pode ignorar as políticas:
-- nem por atributo, nem por pertencer a outro papel (herdaria, por exemplo, o dono das tabelas).
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_roles
    WHERE rolname IN ('app_pyx', 'plataforma_pyx')
      AND (rolsuper OR rolbypassrls OR rolcanlogin OR rolcreaterole OR rolcreatedb OR rolreplication)
  ) THEN
    RAISE EXCEPTION 'app_pyx e plataforma_pyx precisam ser papéis sem login e sem privilégios especiais';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_auth_members a JOIN pg_roles r ON r.oid = a.member
    WHERE r.rolname IN ('app_pyx', 'plataforma_pyx')
  ) THEN
    RAISE EXCEPTION 'app_pyx e plataforma_pyx não podem ser membros de outro papel';
  END IF;
END $$;
--> statement-breakpoint
DO $$
BEGIN
  GRANT app_pyx TO CURRENT_USER WITH SET TRUE;
EXCEPTION WHEN unique_violation THEN NULL;
END $$;
--> statement-breakpoint
DO $$
BEGIN
  GRANT plataforma_pyx TO CURRENT_USER WITH SET TRUE;
EXCEPTION WHEN unique_violation THEN NULL;
END $$;
--> statement-breakpoint
CREATE SCHEMA app;
--> statement-breakpoint
-- Contexto da requisição: configurações locais à transação, definidas pela API.
-- Ausentes ou vazias valem nulo.
CREATE FUNCTION app.empresa_id() RETURNS integer
  LANGUAGE sql STABLE
  AS $$ SELECT nullif(current_setting('app.empresa_id', true), '')::integer $$;
--> statement-breakpoint
CREATE FUNCTION app.usuario_id() RETURNS integer
  LANGUAGE sql STABLE
  AS $$ SELECT nullif(current_setting('app.usuario_id', true), '')::integer $$;
--> statement-breakpoint
CREATE FUNCTION app.membro_id() RETURNS integer
  LANGUAGE sql STABLE
  AS $$ SELECT nullif(current_setting('app.membro_id', true), '')::integer $$;
--> statement-breakpoint
CREATE FUNCTION app.perfil() RETURNS text
  LANGUAGE sql STABLE
  AS $$ SELECT nullif(current_setting('app.perfil', true), '') $$;
--> statement-breakpoint
CREATE FUNCTION app.pode_gravar() RETURNS boolean
  LANGUAGE sql STABLE
  AS $$ SELECT coalesce(current_setting('app.somente_leitura', true), '') <> '1' $$;
--> statement-breakpoint
-- Transitória: só existe para o código antigo, que grava sem contexto, cair na PYX.
CREATE FUNCTION app.empresa_padrao() RETURNS integer
  LANGUAGE sql STABLE
  AS $$ SELECT id FROM public.empresas WHERE slug = 'pyx' $$;
--> statement-breakpoint
INSERT INTO "planos" ("nome") VALUES ('Interno');
--> statement-breakpoint
INSERT INTO "empresas" ("nome", "slug", "plano_id", "marca", "configuracoes")
SELECT
  'PYX Energia',
  'pyx',
  "id",
  '{"nomeExibicao":"PYX Energia","corPrimaria":"#0E2A22","corFundo":"#F6F4EC","corDestaque":"#F2A93B","feitoComPyx":false}'::jsonb,
  '{"estadosAtendidos":["PE","CE","BA","RN","AL","PI","PA","GO"],"diasLeadParado":3,"origensLead":["anúncio","site","vendedor","indicação","WhatsApp","campanha"],"motivosPerda":["Sem resposta","Preço","Fechou com outra empresa","Fora da área atendida","Conta abaixo do mínimo","Outro"],"validadeConviteDias":7}'::jsonb
FROM "planos" WHERE "nome" = 'Interno';
