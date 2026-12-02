-- Regra do dono (02/12/2026): a margem do gerador é o teto. Uma usina pode ter margem própria
-- igual ou menor que a do gerador, nunca maior. Migração de expansão: só acrescenta uma regra
-- ao gatilho que já existe (0005), sem mexer em dado nem em coluna.
--
-- Não adivinhamos dado de negócio: se já houver usina acima do gerador, a migração para e lista
-- quais. A trava de escrita (SHARE) em usinas e geradores, até o fim desta transação, fecha a
-- janela entre a conferência e a troca da função: uma gravação do código antigo ainda em curso
-- termina antes de conferirmos, e as seguintes já passam pela função nova.
LOCK TABLE public.geradores, public.usinas IN SHARE MODE;
--> statement-breakpoint
DO $$
DECLARE
  v_usinas text;
BEGIN
  SELECT string_agg(
           format('%s (id %s, empresa %s, gerador "%s": margem %s%% > %s%%)',
                  u.nome, u.id, u.empresa_id, g.nome, u.margem_maxima, g.margem_padrao),
           '; ' ORDER BY u.empresa_id, u.id)
    INTO v_usinas
    FROM public.usinas u
    JOIN public.geradores g ON g.empresa_id = u.empresa_id AND g.id = u.gerador_id
   WHERE u.margem_maxima > g.margem_padrao;
  IF v_usinas IS NOT NULL THEN
    RAISE EXCEPTION 'Usinas com margem própria acima da margem do gerador: %. Corrija os dados (baixe a margem da usina ou suba a do gerador) e rode a migração de novo.', v_usinas;
  END IF;
END $$;
--> statement-breakpoint
-- Mesma função e mesmos gatilhos da 0005 (CREATE OR REPLACE mantém os gatilhos e os privilégios).
-- Ordem de trancas inalterada: a usina segura o gerador com FOR SHARE antes de conferir, e o
-- UPDATE do gerador tranca a própria linha antes do gatilho rodar; as duas alterações
-- concorrentes (subir a usina, baixar o gerador) se serializam nessa linha, e a que espera
-- lê o que a outra gravou (READ COMMITTED: a consulta do gatilho enxerga o commit dela).
CREATE OR REPLACE FUNCTION app.confere_margem_efetiva() RETURNS trigger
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
    IF FOUND THEN
      IF NEW.margem_maxima > g_margem THEN
        RAISE EXCEPTION 'A margem própria da usina não pode passar da margem do gerador'
          USING ERRCODE = '23514';
      END IF;
      IF coalesce(NEW.piso_spread, g_piso) > coalesce(NEW.margem_maxima, g_margem) THEN
        RAISE EXCEPTION 'O piso de spread efetivo da usina não pode passar da margem efetiva'
          USING ERRCODE = '23514';
      END IF;
    END IF;
  ELSE
    IF EXISTS (
      SELECT 1 FROM public.usinas u
       WHERE u.empresa_id = NEW.empresa_id AND u.gerador_id = NEW.id
         AND u.margem_maxima > NEW.margem_padrao
    ) THEN
      RAISE EXCEPTION 'A margem do gerador não pode ficar abaixo da margem própria de uma usina dele'
        USING ERRCODE = '23514';
    END IF;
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
