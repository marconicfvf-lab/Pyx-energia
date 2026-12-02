import { eq } from "drizzle-orm";
import { empresasTable, plataforma, type Acesso } from "@workspace/db";
import { assinaturaVencida, empresaPadraoId } from "./identidade";

export type Canal = "site" | "whatsapp";

export class EmpresaIndefinida extends Error {
  constructor(canal: Canal) {
    super(
      `Não foi possível definir a empresa do canal "${canal}": configure EMPRESA_PADRAO_SLUG ` +
        "com o slug de uma empresa existente (sem a variável, só funciona com uma única empresa cadastrada)",
    );
    this.name = "EmpresaIndefinida";
  }
}

/** A empresa dona do site e do número de WhatsApp; hoje a mesma para os dois canais. */
export async function empresaDoCanal(canal: Canal): Promise<number> {
  const id = await plataforma((tx) => empresaPadraoId(tx));
  if (id === null) throw new EmpresaIndefinida(canal);
  return id;
}

/**
 * Enquanto não há credenciais de WhatsApp por empresa, só a empresa do canal envia:
 * as demais usariam o número do ambiente e as respostas cairiam na empresa do canal.
 */
export async function empresaTemCanal(acesso: Acesso, canal: Canal): Promise<boolean> {
  try {
    return (await empresaDoCanal(canal)) === acesso.empresaId;
  } catch (erro) {
    if (erro instanceof EmpresaIndefinida) return false;
    throw erro;
  }
}

/**
 * A regra única dos envios automáticos (campanhas, robô do WhatsApp e do site, avisos da equipe):
 * só a empresa ativa e com a assinatura em dia envia. Suspensa ou com a assinatura vencida, as
 * mensagens que chegam continuam gravadas, mas nada sai sozinho. O instante vem por parâmetro.
 */
export async function empresaPodeEnviarAutomaticamente(empresaId: number, agora: number): Promise<boolean> {
  const [empresa] = await plataforma((tx) =>
    tx
      .select({ situacao: empresasTable.situacao, assinaturaVenceEm: empresasTable.assinaturaVenceEm })
      .from(empresasTable)
      .where(eq(empresasTable.id, empresaId)),
  );
  return empresa?.situacao === "ativa" && !assinaturaVencida(empresa.assinaturaVenceEm, agora);
}
