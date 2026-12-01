import { obterPool } from "./conexao";

export const ESQUEMA_REQUERIDO: string = "0004_acessos_e_politicas";

const TABELA_INEXISTENTE = "42P01";

export async function esquemaAplicado(tag: string = ESQUEMA_REQUERIDO): Promise<boolean> {
  try {
    const { rows } = await obterPool().query(
      "select 1 from public.migracoes_aplicadas where tag = $1",
      [tag],
    );
    return rows.length > 0;
  } catch (erro) {
    if ((erro as { code?: unknown }).code === TABELA_INEXISTENTE) return false;
    throw erro;
  }
}
