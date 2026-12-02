import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Express, Request } from "express";
import { criarApp } from "./app";
import { logger } from "./lib/logger";

// Ponto de entrada só para desenvolvimento local: o usuário vem do cabeçalho
// X-Dev-Usuario (ou de Authorization: Bearer dev:<usuario>) e o Clerk é falso. Não é importado
// por index.ts nem por serverless.ts e fica fora do build.mjs, então não existe em produção.
if (process.env.NODE_ENV === "production") {
  throw new Error("dev.ts não pode rodar em produção");
}

const PREFIXO_BEARER = "dev:";

/** O usuário de desenvolvimento da requisição, ou null quando ela não traz nenhum. */
export function usuarioDeDesenvolvimento(req: Request): string | null {
  const cabecalho = req.get("x-dev-usuario");
  if (cabecalho) return cabecalho;
  const autorizacao = req.get("authorization") ?? "";
  const [esquema, credencial] = autorizacao.split(/\s+/, 2);
  if (esquema?.toLowerCase() === "bearer" && credencial?.startsWith(PREFIXO_BEARER)) {
    return credencial.slice(PREFIXO_BEARER.length) || null;
  }
  return null;
}

export function criarAppDeDesenvolvimento(): Express {
  return criarApp({
    autenticar: usuarioDeDesenvolvimento,
    clerk: {
      async buscarUsuario(clerkUserId) {
        const local = clerkUserId.toLowerCase().replace(/[^a-z0-9]/g, "") || "usuario";
        return { email: `${local}@exemplo.test`, emailVerificado: true, nome: null };
      },
      async convidar() {
        return { url: null };
      },
    },
  });
}

// Só sobe o servidor quando este arquivo é o ponto de entrada; os testes importam as funções.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const porta = Number(process.env.PORT ?? 8080);
  criarAppDeDesenvolvimento().listen(porta, () => {
    logger.info({ porta }, "API de desenvolvimento (autenticação falsa) ouvindo");
  });
}
