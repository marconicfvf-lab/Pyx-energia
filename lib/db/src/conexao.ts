import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema";

let pool: pg.Pool | undefined;
let db: NodePgDatabase<typeof schema> | undefined;

export function obterPool(): pg.Pool {
  if (!pool) {
    if (!process.env.DATABASE_URL) {
      throw new Error(
        "DATABASE_URL must be set. Did you forget to provision a database?",
      );
    }
    const maximo = Number(process.env.PGPOOL_MAX);
    pool = new pg.Pool({
      connectionString: process.env.DATABASE_URL,
      ...(Number.isInteger(maximo) && maximo > 0 ? { max: maximo } : {}),
    });
  }
  return pool;
}

export function obterDb(): NodePgDatabase<typeof schema> {
  if (!db) {
    db = drizzle(obterPool(), { schema });
  }
  return db;
}

export async function encerrarPool(): Promise<void> {
  const atual = pool;
  pool = undefined;
  db = undefined;
  await atual?.end();
}

export function preguicoso<T extends object>(obter: () => T): T {
  return new Proxy({} as T, {
    get(_, propriedade) {
      const alvo = obter();
      const valor = Reflect.get(alvo, propriedade, alvo);
      return typeof valor === "function" ? valor.bind(alvo) : valor;
    },
  });
}
