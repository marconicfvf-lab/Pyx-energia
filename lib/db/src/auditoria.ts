import { isDeepStrictEqual } from "node:util";
import type { Acesso, PerfilDeContexto, Tx } from "./acesso";
import { auditoriaTable } from "./schema/auditoria";

export const CAMPOS_COM_VALOR: ReadonlySet<string> = new Set([
  "id",
  "empresaId",
  "empresa_id",
  "usuarioId",
  "usuario_id",
  "membroId",
  "membro_id",
  "leadId",
  "lead_id",
  "perfil",
  "ativo",
  "situacao",
  "planoId",
  "plano_id",
  "assinaturaVenceEm",
  "assinatura_vence_em",
  "slug",
  "dominio",
  "marca",
  "configuracoes",
  "superAdmin",
  "super_admin",
  "stage",
  "etapa",
  "status",
  "botEnabled",
  "bot_enabled",
  "expiraEm",
  "expira_em",
  "aceitoEm",
  "aceito_em",
  "revogadoEm",
  "revogado_em",
  "limiteUsuarios",
  "limite_usuarios",
  "limiteClientes",
  "limite_clientes",
  "limiteMensagensMes",
  "limite_mensagens_mes",
  "margemPadrao",
  "margem_padrao",
  "pisoSpreadPadrao",
  "piso_spread_padrao",
  "margemMaxima",
  "margem_maxima",
  "pisoSpread",
  "piso_spread",
  "modalidade",
  "tipo",
  "tipoPessoa",
  "tipo_pessoa",
  "geradorId",
  "gerador_id",
  "distribuidoraId",
  "distribuidora_id",
  "entidadeFaturadoraId",
  "entidade_faturadora_id",
  "clienteId",
  "cliente_id",
  "uf",
  "capacidadeKwp",
  "capacidade_kwp",
  "geracaoPrevistaKwhMes",
  "geracao_prevista_kwh_mes",
  "energiaLivreKwhMes",
  "energia_livre_kwh_mes",
  "responsavelMembroId",
  "responsavel_membro_id",
  "motivoPerda",
  "motivo_perda",
  "origem",
]);

export interface EventoDeAuditoria {
  acao: string;
  entidade: string;
  entidadeId?: string | number | null;
  antes?: Record<string, unknown> | null;
  depois?: Record<string, unknown> | null;
}

export interface AutorDaAuditoria {
  empresaId: number | null;
  usuarioId: number | null;
  membroId: number | null;
  perfil: PerfilDeContexto | "super_admin";
}

type Registro = Record<string, unknown>;

export interface DiferencaDeAuditoria {
  antes: Registro | null;
  depois: Registro | null;
}

const tem = (registro: Registro, chave: string) => Object.hasOwn(registro, chave);

function lado(
  origem: Registro | null | undefined,
  outro: Registro | null | undefined,
): Registro | null {
  if (origem == null) return null;
  const resultado: Registro = {};
  for (const [chave, valor] of Object.entries(origem)) {
    const nosDoisLados = outro != null && tem(outro, chave);
    if (nosDoisLados && isDeepStrictEqual(valor, outro[chave])) continue;
    const gravado = CAMPOS_COM_VALOR.has(chave)
      ? valor
      : nosDoisLados
        ? "alterado"
        : "informado";
    Object.defineProperty(resultado, chave, {
      value: gravado,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return resultado;
}

export function diferencaParaAuditoria(
  antes?: Registro | null,
  depois?: Registro | null,
): DiferencaDeAuditoria {
  return { antes: lado(antes, depois), depois: lado(depois, antes) };
}

export async function registrarAuditoria(
  tx: Tx,
  quem: AutorDaAuditoria,
  evento: EventoDeAuditoria,
): Promise<void> {
  const { antes, depois } = diferencaParaAuditoria(evento.antes, evento.depois);
  await tx.insert(auditoriaTable).values({
    empresaId: quem.empresaId,
    usuarioId: quem.usuarioId,
    membroId: quem.membroId,
    perfil: quem.perfil,
    acao: evento.acao,
    entidade: evento.entidade,
    entidadeId: evento.entidadeId == null ? null : String(evento.entidadeId),
    antes,
    depois,
  });
}

export function auditar(acesso: Acesso, tx: Tx, evento: EventoDeAuditoria): Promise<void> {
  return registrarAuditoria(
    tx,
    {
      empresaId: acesso.empresaId,
      usuarioId: acesso.usuarioId,
      membroId: acesso.membroId,
      perfil: acesso.perfil,
    },
    evento,
  );
}
