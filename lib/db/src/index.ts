import { obterDb, obterPool, preguicoso } from "./conexao";

export const pool = preguicoso(obterPool);
export const db = preguicoso(obterDb);

export * from "./acesso";
export * from "./auditoria";

export const ESQUEMA_REQUERIDO: string = "0004_acessos_e_politicas";

export * from "./schema";
