import { pool } from "@workspace/db";
import { logger } from "../lib/logger";
import { diagnoseSchema } from "./schemaDiagnosis";
import { decideRepair, REPAIR_STATEMENTS } from "./schemaRepair";

export type RepairOutcome = "nada" | "consertado" | "desconhecido" | "sem_conexao" | "falhou";

/** Número fixo que identifica este conserto na trava do banco. */
const LOCK_KEY = 20261203;

/**
 * Confere o banco e, se faltar só o que se sabe consertar, aplica os comandos
 * numa única transação: ou entra tudo, ou não entra nada. A trava impede duas
 * instâncias de consertarem ao mesmo tempo, e o tempo de espera curto evita
 * segurar o site se a tabela de leads estiver ocupada.
 */
export async function repairSchema(): Promise<RepairOutcome> {
  const before = await diagnoseSchema();
  if (!before.conexao) return "sem_conexao";
  const decision = decideRepair(before);
  if (decision !== "consertar") return decision;

  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query("set local lock_timeout = '5s'");
    await client.query("select pg_advisory_xact_lock($1)", [LOCK_KEY]);
    for (const statement of REPAIR_STATEMENTS) {
      await client.query(statement);
    }
    await client.query("commit");
    return "consertado";
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    const code = (error as { code?: unknown } | null)?.code;
    logger.error(
      { codigo: typeof code === "string" && /^[A-Za-z0-9_]{1,40}$/.test(code) ? code : "desconhecido" },
      "Conserto do banco falhou; nada foi alterado",
    );
    return "falhou";
  } finally {
    client.release();
  }
}

let once: Promise<RepairOutcome> | undefined;

/**
 * Uma tentativa por instância do servidor, e só em produção: as prévias
 * apontam para outros bancos, que não são assunto deste conserto.
 */
export function repairSchemaOnce(): Promise<RepairOutcome> {
  if (process.env["VERCEL_ENV"] !== "production") return Promise.resolve("nada");
  once ??= repairSchema()
    .then((outcome) => {
      if (outcome !== "nada") logger.info({ resultado: outcome }, "Conserto do banco");
      return outcome;
    })
    .catch(() => "falhou" as const);
  return once;
}
