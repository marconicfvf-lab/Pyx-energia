CREATE TYPE "public"."cadastro_situacao" AS ENUM('ativo', 'inativo');--> statement-breakpoint
CREATE TYPE "public"."entidade_faturadora_tipo" AS ENUM('propria', 'cooperativa');--> statement-breakpoint
CREATE TYPE "public"."usina_modalidade" AS ENUM('gd1', 'gd2');--> statement-breakpoint
CREATE TYPE "public"."cliente_situacao" AS ENUM('em_adesao', 'ativo', 'inativo');--> statement-breakpoint
CREATE TYPE "public"."pessoa_tipo" AS ENUM('fisica', 'juridica');--> statement-breakpoint
CREATE TABLE "distribuidoras" (
	"id" serial PRIMARY KEY NOT NULL,
	"nome" text NOT NULL,
	"uf" char(2) NOT NULL,
	CONSTRAINT "distribuidoras_nome_uf" UNIQUE("nome","uf")
);
--> statement-breakpoint
CREATE TABLE "entidades_faturadoras" (
	"id" serial PRIMARY KEY NOT NULL,
	"empresa_id" integer DEFAULT app.empresa_id() NOT NULL,
	"nome" text NOT NULL,
	"tipo" "entidade_faturadora_tipo" NOT NULL,
	"cnpj" text,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "entidades_faturadoras_empresa_id_id" UNIQUE("empresa_id","id")
);
--> statement-breakpoint
CREATE TABLE "geradores" (
	"id" serial PRIMARY KEY NOT NULL,
	"empresa_id" integer DEFAULT app.empresa_id() NOT NULL,
	"nome" text NOT NULL,
	"cnpj" text,
	"contato_nome" text,
	"contato_email" text,
	"contato_telefone" text,
	"situacao" "cadastro_situacao" DEFAULT 'ativo' NOT NULL,
	"margem_padrao" numeric(5, 2) NOT NULL,
	"piso_spread_padrao" numeric(5, 2) NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "geradores_empresa_id_id" UNIQUE("empresa_id","id"),
	CONSTRAINT "geradores_empresa_id_cnpj" UNIQUE("empresa_id","cnpj"),
	CONSTRAINT "geradores_margem_padrao_faixa" CHECK ("geradores"."margem_padrao" BETWEEN 0 AND 100),
	CONSTRAINT "geradores_piso_spread_padrao_minimo" CHECK ("geradores"."piso_spread_padrao" >= 0),
	CONSTRAINT "geradores_piso_ate_margem" CHECK ("geradores"."piso_spread_padrao" <= "geradores"."margem_padrao")
);
--> statement-breakpoint
CREATE TABLE "usinas" (
	"id" serial PRIMARY KEY NOT NULL,
	"empresa_id" integer DEFAULT app.empresa_id() NOT NULL,
	"gerador_id" integer NOT NULL,
	"nome" text NOT NULL,
	"distribuidora_id" integer NOT NULL,
	"uf" char(2) NOT NULL,
	"capacidade_kwp" numeric(12, 2) NOT NULL,
	"geracao_prevista_kwh_mes" numeric(14, 2) NOT NULL,
	"energia_livre_kwh_mes" numeric(14, 2) NOT NULL,
	"modalidade" "usina_modalidade" DEFAULT 'gd1' NOT NULL,
	"margem_maxima" numeric(5, 2),
	"piso_spread" numeric(5, 2),
	"situacao" "cadastro_situacao" DEFAULT 'ativo' NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "usinas_empresa_id_id" UNIQUE("empresa_id","id"),
	CONSTRAINT "usinas_margem_maxima_faixa" CHECK ("usinas"."margem_maxima" BETWEEN 0 AND 100),
	CONSTRAINT "usinas_piso_spread_minimo" CHECK ("usinas"."piso_spread" >= 0),
	CONSTRAINT "usinas_piso_ate_margem" CHECK ("usinas"."piso_spread" IS NULL OR "usinas"."margem_maxima" IS NULL OR "usinas"."piso_spread" <= "usinas"."margem_maxima"),
	CONSTRAINT "usinas_capacidade_positiva" CHECK ("usinas"."capacidade_kwp" > 0),
	CONSTRAINT "usinas_geracao_prevista_minima" CHECK ("usinas"."geracao_prevista_kwh_mes" >= 0),
	CONSTRAINT "usinas_energia_livre_faixa" CHECK ("usinas"."energia_livre_kwh_mes" BETWEEN 0 AND "usinas"."geracao_prevista_kwh_mes")
);
--> statement-breakpoint
CREATE TABLE "clientes" (
	"id" serial PRIMARY KEY NOT NULL,
	"empresa_id" integer DEFAULT app.empresa_id() NOT NULL,
	"tipo_pessoa" "pessoa_tipo" NOT NULL,
	"nome" text NOT NULL,
	"cpf_cnpj" text NOT NULL,
	"email" text,
	"telefone" text,
	"responsavel_membro_id" integer,
	"entidade_faturadora_id" integer NOT NULL,
	"lead_id" integer,
	"situacao" "cliente_situacao" DEFAULT 'em_adesao' NOT NULL,
	"consentimento_em" timestamp with time zone,
	"consentimento_texto" text,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "clientes_empresa_id_id" UNIQUE("empresa_id","id"),
	CONSTRAINT "clientes_empresa_id_cpf_cnpj" UNIQUE("empresa_id","cpf_cnpj"),
	CONSTRAINT "clientes_empresa_id_lead_id" UNIQUE("empresa_id","lead_id"),
	CONSTRAINT "clientes_cpf_cnpj_digitos" CHECK ("clientes"."cpf_cnpj" ~ '^([0-9]{11}|[0-9]{14})$')
);
--> statement-breakpoint
CREATE TABLE "unidades_consumidoras" (
	"id" serial PRIMARY KEY NOT NULL,
	"empresa_id" integer DEFAULT app.empresa_id() NOT NULL,
	"cliente_id" integer NOT NULL,
	"numero" text NOT NULL,
	"distribuidora_id" integer NOT NULL,
	"uf" char(2) NOT NULL,
	"cidade" text NOT NULL,
	"endereco" text,
	"classe" text,
	"subgrupo" text,
	"titular_nome" text,
	"titular_documento" text,
	"situacao" "cadastro_situacao" DEFAULT 'ativo' NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "unidades_consumidoras_empresa_id_id" UNIQUE("empresa_id","id"),
	CONSTRAINT "unidades_consumidoras_empresa_distribuidora_numero" UNIQUE("empresa_id","distribuidora_id","numero")
);
--> statement-breakpoint
ALTER TABLE "entidades_faturadoras" ADD CONSTRAINT "entidades_faturadoras_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "geradores" ADD CONSTRAINT "geradores_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "usinas" ADD CONSTRAINT "usinas_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "usinas" ADD CONSTRAINT "usinas_distribuidora_id_distribuidoras_id_fk" FOREIGN KEY ("distribuidora_id") REFERENCES "public"."distribuidoras"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "usinas" ADD CONSTRAINT "usinas_gerador_da_empresa_fk" FOREIGN KEY ("empresa_id","gerador_id") REFERENCES "public"."geradores"("empresa_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "clientes" ADD CONSTRAINT "clientes_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "clientes" ADD CONSTRAINT "clientes_responsavel_da_empresa_fk" FOREIGN KEY ("empresa_id","responsavel_membro_id") REFERENCES "public"."membros"("empresa_id","id") ON DELETE SET NULL ("responsavel_membro_id") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "clientes" ADD CONSTRAINT "clientes_entidade_da_empresa_fk" FOREIGN KEY ("empresa_id","entidade_faturadora_id") REFERENCES "public"."entidades_faturadoras"("empresa_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "clientes" ADD CONSTRAINT "clientes_lead_da_empresa_fk" FOREIGN KEY ("empresa_id","lead_id") REFERENCES "public"."leads"("empresa_id","id") ON DELETE SET NULL ("lead_id") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "unidades_consumidoras" ADD CONSTRAINT "unidades_consumidoras_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "unidades_consumidoras" ADD CONSTRAINT "unidades_consumidoras_distribuidora_id_distribuidoras_id_fk" FOREIGN KEY ("distribuidora_id") REFERENCES "public"."distribuidoras"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "unidades_consumidoras" ADD CONSTRAINT "unidades_consumidoras_cliente_da_empresa_fk" FOREIGN KEY ("empresa_id","cliente_id") REFERENCES "public"."clientes"("empresa_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
-- Margem e piso efetivos: o valor da usina, quando existe, senão o padrão do gerador. A
-- soma das duas regras (CHECK por tabela e este gatilho) garante piso <= margem também
-- quando um dos lados vem do gerador. O FOR SHARE segura a linha do gerador até o fim da
-- transação, para uma alteração concorrente do gerador esperar e enxergar a usina nova.
CREATE FUNCTION app.confere_margem_efetiva() RETURNS trigger
  LANGUAGE plpgsql
  AS $$
DECLARE
  g_margem numeric;
  g_piso numeric;
BEGIN
  IF TG_TABLE_NAME = 'usinas' THEN
    SELECT g.margem_padrao, g.piso_spread_padrao INTO g_margem, g_piso
      FROM public.geradores g
     WHERE g.empresa_id = NEW.empresa_id AND g.id = NEW.gerador_id
       FOR SHARE;
    -- Gerador inexistente na empresa: a chave estrangeira recusa a linha.
    IF FOUND AND coalesce(NEW.piso_spread, g_piso) > coalesce(NEW.margem_maxima, g_margem) THEN
      RAISE EXCEPTION 'O piso de spread efetivo da usina não pode passar da margem efetiva'
        USING ERRCODE = '23514';
    END IF;
  ELSE
    IF EXISTS (
      SELECT 1 FROM public.usinas u
       WHERE u.empresa_id = NEW.empresa_id AND u.gerador_id = NEW.id
         AND coalesce(u.piso_spread, NEW.piso_spread_padrao) > coalesce(u.margem_maxima, NEW.margem_padrao)
    ) THEN
      RAISE EXCEPTION 'A margem e o piso padrão do gerador deixariam uma usina com piso de spread acima da margem'
        USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.confere_margem_efetiva() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER usinas_margem_efetiva BEFORE INSERT OR UPDATE ON "usinas"
  FOR EACH ROW EXECUTE FUNCTION app.confere_margem_efetiva();
--> statement-breakpoint
CREATE TRIGGER geradores_margem_efetiva BEFORE UPDATE ON "geradores"
  FOR EACH ROW EXECUTE FUNCTION app.confere_margem_efetiva();
--> statement-breakpoint
-- Catálogo de distribuidoras: dado compartilhado entre as empresas.
INSERT INTO "distribuidoras" ("uf", "nome") VALUES
  ('AL', 'Equatorial Alagoas'), ('BA', 'Neoenergia Coelba'), ('CE', 'Enel Ceará'),
  ('GO', 'Equatorial Goiás'), ('PA', 'Equatorial Pará'), ('PE', 'Neoenergia Pernambuco'),
  ('PI', 'Equatorial Piauí'), ('RN', 'Neoenergia Cosern'),
  ('AC', 'Energisa Acre'), ('AM', 'Âmbar Energia Amazonas'), ('AP', 'CEA Equatorial'),
  ('RO', 'Energisa Rondônia'), ('RR', 'Âmbar Energia Roraima'), ('TO', 'Energisa Tocantins'),
  ('MA', 'Equatorial Maranhão'), ('PB', 'Energisa Paraíba'), ('SE', 'Energisa Sergipe'), ('SE', 'Sulgipe'),
  ('DF', 'Neoenergia Brasília'), ('GO', 'Chesp'), ('MT', 'Energisa Mato Grosso'),
  ('MS', 'Energisa Mato Grosso do Sul'), ('MS', 'Neoenergia Elektro'),
  ('ES', 'EDP Espírito Santo'), ('ES', 'Santa Maria'), ('MG', 'Cemig'), ('MG', 'CPFL Santa Cruz'),
  ('MG', 'DMED'), ('MG', 'Energisa Minas Rio'), ('MG', 'Energisa Sul-Sudeste'), ('RJ', 'Enel Rio'),
  ('RJ', 'Energisa Minas Rio'), ('RJ', 'Light'), ('SP', 'CPFL Paulista'), ('SP', 'CPFL Piratininga'),
  ('SP', 'CPFL Santa Cruz'), ('SP', 'EDP São Paulo'), ('SP', 'Enel São Paulo'),
  ('SP', 'Energisa Sul-Sudeste'), ('SP', 'Neoenergia Elektro'),
  ('PR', 'Cocel'), ('PR', 'Copel'), ('PR', 'CPFL Santa Cruz'), ('PR', 'Energisa Sul-Sudeste'),
  ('PR', 'Pacto Energia PR'), ('RS', 'CEEE Equatorial'), ('RS', 'Demei'), ('RS', 'Eletrocar'),
  ('RS', 'Hidropan'), ('RS', 'Mux Energia'), ('RS', 'Nova Palma Energia'), ('RS', 'RGE'),
  ('SC', 'Celesc'), ('SC', 'Cooperaliança'), ('SC', 'DCELT Energia'), ('SC', 'EFLUL'), ('SC', 'João Cesa');
--> statement-breakpoint
-- Uma entidade faturadora própria por empresa existente, com o nome da empresa.
INSERT INTO "entidades_faturadoras" ("empresa_id", "nome", "tipo")
  SELECT id, nome, 'propria' FROM "empresas";
--> statement-breakpoint
-- distribuidoras: o app só lê; a plataforma administra o catálogo.
ALTER TABLE "distribuidoras" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT ON "distribuidoras" TO app_pyx;
--> statement-breakpoint
CREATE POLICY distribuidoras_app_ler ON "distribuidoras" FOR SELECT TO app_pyx
  USING (app.perfil() IN ('administrador', 'vendedor', 'sistema'));
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "distribuidoras" TO plataforma_pyx;
--> statement-breakpoint
GRANT USAGE ON SEQUENCE distribuidoras_id_seq TO plataforma_pyx;
--> statement-breakpoint
CREATE POLICY distribuidoras_plataforma ON "distribuidoras" FOR ALL TO plataforma_pyx USING (true) WITH CHECK (true);
--> statement-breakpoint
-- entidades_faturadoras, geradores, usinas, clientes, unidades_consumidoras: só app_pyx.
-- A segurança por linha fica ligada, não forçada, como nas demais tabelas de negócio.
DO $$
DECLARE
  t text;
  admin_da_empresa constant text := $e$empresa_id = app.empresa_id() AND app.perfil() = 'administrador'$e$;
  gravar constant text := admin_da_empresa || ' AND app.pode_gravar()';
  ler_cliente constant text := $e$empresa_id = app.empresa_id() AND (
    app.perfil() IN ('administrador', 'sistema')
    OR (app.perfil() = 'vendedor' AND responsavel_membro_id = app.membro_id())
  )$e$;
  ler_unidade constant text := $e$empresa_id = app.empresa_id() AND EXISTS (
    SELECT 1 FROM public.clientes c
    WHERE c.empresa_id = unidades_consumidoras.empresa_id AND c.id = unidades_consumidoras.cliente_id
  )$e$;
  ler text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'entidades_faturadoras', 'geradores', 'usinas', 'clientes', 'unidades_consumidoras'
  ] LOOP
    ler := CASE t
      WHEN 'clientes' THEN ler_cliente
      WHEN 'unidades_consumidoras' THEN ler_unidade
      ELSE admin_da_empresa
    END;
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO app_pyx', t);
    EXECUTE format('GRANT USAGE ON SEQUENCE %s TO app_pyx', pg_get_serial_sequence('public.' || t, 'id'));
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO app_pyx USING (%s)', t || '_app_ler', t, ler);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR INSERT TO app_pyx WITH CHECK (%s)', t || '_app_incluir', t, gravar);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR UPDATE TO app_pyx USING (%s) WITH CHECK (%s)', t || '_app_alterar', t, gravar, gravar);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR DELETE TO app_pyx USING (%s)', t || '_app_apagar', t, gravar);
  END LOOP;
END $$;
