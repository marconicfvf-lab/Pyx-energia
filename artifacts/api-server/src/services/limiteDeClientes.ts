import { and, count, eq, ne, sql } from "drizzle-orm";
import { clientesTable, empresasTable, planosTable, type Acesso, type Tx } from "@workspace/db";

/** Chave do trinco que serializa a conferência do limite de clientes (par com o id da empresa). */
export const TRAVA_CLIENTES = 6_103;

/** O plano da empresa não comporta mais um cliente que conte para o limite. */
export class LimiteDeClientes extends Error {
  constructor() {
    super("Limite de clientes do plano atingido");
    this.name = "LimiteDeClientes";
  }
}

/** Primeiro passo de tudo que pode aumentar o número de clientes que contam; vale até o fim da transação. */
export async function travarLimite(acesso: Acesso, tx: Tx): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(${TRAVA_CLIENTES}::int, ${acesso.empresaId}::int)`);
}

/** Exige o trinco da empresa já tomado: conta os clientes que valem para o limite e recusa se não couber mais um. */
export async function conferirLimite(acesso: Acesso, tx: Tx): Promise<void> {
  const [plano] = await tx
    .select({ limiteClientes: planosTable.limiteClientes })
    .from(empresasTable)
    .innerJoin(planosTable, eq(planosTable.id, empresasTable.planoId))
    .where(eq(empresasTable.id, acesso.empresaId));
  if (!plano) throw new Error("Empresa não encontrada");
  if (plano.limiteClientes === null) return;
  const [{ n }] = await tx
    .select({ n: count() })
    .from(clientesTable)
    .where(and(eq(clientesTable.empresaId, acesso.empresaId), ne(clientesTable.situacao, "inativo")));
  if (n >= plano.limiteClientes) throw new LimiteDeClientes();
}
