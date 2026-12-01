import { obterDb, obterPool, preguicoso } from "./conexao";

export const pool = preguicoso(obterPool);
export const db = preguicoso(obterDb);

export * from "./schema";
