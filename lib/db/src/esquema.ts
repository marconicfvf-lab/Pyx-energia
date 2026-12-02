import { obterPool } from "./conexao";

export const ESQUEMA_REQUERIDO: string = "0008_teto_da_margem_da_usina";

const TABELA_INEXISTENTE = "42P01";

/** Verdadeiro quando a migração está registrada e a conexão consegue assumir app_pyx e plataforma_pyx. */
export async function esquemaAplicado(tag: string = ESQUEMA_REQUERIDO): Promise<boolean> {
  try {
    const { rows } = await obterPool().query(
      `select
         exists (select 1 from public.migracoes_aplicadas where tag = $1) as aplicada,
         (select count(*) from pg_roles r
           where r.rolname in ('app_pyx', 'plataforma_pyx')
             and pg_has_role(current_user, r.oid, 'SET')) = 2 as papeis`,
      [tag],
    );
    return rows[0].aplicada === true && rows[0].papeis === true;
  } catch (erro) {
    if ((erro as { code?: unknown }).code === TABELA_INEXISTENTE) return false;
    throw erro;
  }
}
