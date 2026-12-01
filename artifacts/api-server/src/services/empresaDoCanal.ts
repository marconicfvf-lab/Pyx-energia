import { eq } from "drizzle-orm";
import { empresasTable, plataforma } from "@workspace/db";
import { empresaPadraoId } from "./identidade";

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

export async function empresaEstaAtiva(empresaId: number): Promise<boolean> {
  const [empresa] = await plataforma((tx) =>
    tx
      .select({ situacao: empresasTable.situacao })
      .from(empresasTable)
      .where(eq(empresasTable.id, empresaId)),
  );
  return empresa?.situacao === "ativa";
}
