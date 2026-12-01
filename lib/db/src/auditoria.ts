import { isDeepStrictEqual } from "node:util";
import type { Acesso, PerfilDeContexto, Tx } from "./acesso";
import { auditoriaTable } from "./schema/auditoria";

export const CAMPOS_PESSOAIS: ReadonlySet<string> = new Set([
  "name",
  "nome",
  "phone",
  "telefone",
  "email",
  "cpfCnpj",
  "cpf_cnpj",
  "city",
  "cidade",
  "endereco",
  "address",
  "notes",
  "content",
  "caption",
  "displayName",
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
    if (CAMPOS_PESSOAIS.has(chave)) {
      resultado[chave] = nosDoisLados ? "alterado" : "informado";
    } else {
      resultado[chave] = valor;
    }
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
