import { sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { encerrarPool, obterDb } from "./conexao";
import type * as schema from "./schema";

export type Perfil = "administrador" | "vendedor" | "gerador" | "cliente";
export type PerfilDeContexto = Perfil | "sistema";

export interface ContextoUsuario {
  empresaId: number;
  usuarioId: number;
  membroId: number;
  perfil: Perfil;
  somenteLeitura: boolean;
}

export type Tx = Parameters<
  Parameters<NodePgDatabase<typeof schema>["transaction"]>[0]
>[0];

export interface Acesso {
  readonly empresaId: number;
  readonly perfil: PerfilDeContexto;
  readonly usuarioId: number | null;
  readonly membroId: number | null;
  /** Toda consulta precisa ser aguardada dentro de `fn`: depois dela o contexto e a transação acabam. */
  run<T>(fn: (tx: Tx) => Promise<T>): Promise<T>;
}

type Papel = "app_pyx" | "plataforma_pyx";

interface Configuracoes {
  empresaId: string;
  usuarioId: string;
  membroId: string;
  perfil: string;
  somenteLeitura: string;
}

const SEM_CONTEXTO: Configuracoes = {
  empresaId: "",
  usuarioId: "",
  membroId: "",
  perfil: "",
  somenteLeitura: "",
};

function inteiroPositivo(valor: unknown, nome: string): number {
  if (typeof valor !== "number" || !Number.isSafeInteger(valor) || valor <= 0) {
    throw new Error(`${nome} deve ser um inteiro positivo`);
  }
  return valor;
}

async function executar<T>(
  papel: Papel,
  configuracoes: Configuracoes,
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  return obterDb().transaction(async (tx) => {
    await tx.execute(sql.raw(`set local role ${papel}`));
    await tx.execute(sql`select
      set_config('app.empresa_id', ${configuracoes.empresaId}, true),
      set_config('app.usuario_id', ${configuracoes.usuarioId}, true),
      set_config('app.membro_id', ${configuracoes.membroId}, true),
      set_config('app.perfil', ${configuracoes.perfil}, true),
      set_config('app.somente_leitura', ${configuracoes.somenteLeitura}, true)`);
    return fn(tx);
  });
}

export function acessoUsuario(ctx: ContextoUsuario): Acesso {
  const empresaId = inteiroPositivo(ctx.empresaId, "empresaId");
  const usuarioId = inteiroPositivo(ctx.usuarioId, "usuarioId");
  const membroId = inteiroPositivo(ctx.membroId, "membroId");
  const configuracoes: Configuracoes = {
    empresaId: String(empresaId),
    usuarioId: String(usuarioId),
    membroId: String(membroId),
    perfil: ctx.perfil,
    somenteLeitura: ctx.somenteLeitura ? "1" : "0",
  };
  return {
    empresaId,
    perfil: ctx.perfil,
    usuarioId,
    membroId,
    run: (fn) => executar("app_pyx", configuracoes, fn),
  };
}

export function acessoSistema(empresaId: number): Acesso {
  const empresa = inteiroPositivo(empresaId, "empresaId");
  const configuracoes: Configuracoes = {
    empresaId: String(empresa),
    usuarioId: "",
    membroId: "",
    perfil: "sistema",
    somenteLeitura: "0",
  };
  return {
    empresaId: empresa,
    perfil: "sistema",
    usuarioId: null,
    membroId: null,
    run: (fn) => executar("app_pyx", configuracoes, fn),
  };
}

export function plataforma<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return executar("plataforma_pyx", SEM_CONTEXTO, fn);
}

export function encerrarConexoes(): Promise<void> {
  return encerrarPool();
}
