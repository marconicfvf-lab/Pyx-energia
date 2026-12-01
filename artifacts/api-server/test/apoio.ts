import { vi } from "vitest";
import request from "supertest";
import { criarBancoDeTeste, type BancoDeTeste } from "@workspace/db/teste";

export type { BancoDeTeste };

export interface AppDeTeste {
  /** Agente autenticado como `clerkUserId` (ou anônimo quando for null). */
  agente: ReturnType<typeof request.agent>;
  /** Agente sempre anônimo, para checar o que exige login. */
  anonimo: ReturnType<typeof request.agent>;
  banco: BancoDeTeste;
  encerrar(): Promise<void>;
}

/** Banco descartável com todas as migrações e o ambiente de teste, sem subir o app. */
export async function iniciarBanco(variaveis: Record<string, string> = {}): Promise<BancoDeTeste> {
  const banco = await criarBancoDeTeste();
  process.env.DATABASE_URL = banco.url;
  process.env.WHATSAPP_PROVIDER = "log";
  process.env.GEMINI_API_KEY = "";
  process.env.WHATSAPP_WEBHOOK_TOKEN = "teste";
  process.env.CRON_SECRET = "teste";
  process.env.LOG_LEVEL = "silent";
  Object.assign(process.env, variaveis);

  vi.stubGlobal("fetch", () => {
    throw new Error("Chamada de rede bloqueada nos testes");
  });
  return banco;
}

export async function iniciarApp(
  opcoes: { clerkUserId?: string | null } = {},
): Promise<AppDeTeste> {
  const banco = await iniciarBanco();

  const bd = await import("@workspace/db");
  const { criarApp } = await import("../src/app");
  const clerkUserId = opcoes.clerkUserId === undefined ? "user_teste" : opcoes.clerkUserId;
  const agente = request.agent(criarApp({ autenticar: () => clerkUserId }));
  const anonimo = request.agent(criarApp({ autenticar: () => null }));

  return {
    agente,
    anonimo,
    banco,
    async encerrar() {
      await bd.pool.end();
      await banco.destruir();
      vi.unstubAllGlobals();
    },
  };
}

/** Repete a leitura até ela devolver algo; o webhook processa fora do tempo da resposta. */
export async function esperar<T>(
  ler: () => Promise<T | null | undefined | false>,
  limiteMs = 10_000,
): Promise<T> {
  const fim = Date.now() + limiteMs;
  for (;;) {
    const valor = await ler();
    if (valor) return valor;
    if (Date.now() > fim) throw new Error("Tempo esgotado esperando o estado no banco");
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

export function baixarBytes(
  res: NodeJS.ReadableStream,
  callback: (erro: Error | null, corpo: Buffer) => void,
): void {
  const partes: Buffer[] = [];
  res.on("data", (parte: Buffer) => partes.push(parte));
  res.on("end", () => callback(null, Buffer.concat(partes)));
}
