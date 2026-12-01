import type { Request } from "express";
import { criarApp } from "./app";
import { logger } from "./lib/logger";

// Ponto de entrada só para desenvolvimento local: o usuário vem do cabeçalho
// X-Dev-Usuario e o Clerk é falso. Não é importado por index.ts nem por
// serverless.ts e fica fora do build.mjs, então não existe em produção.
if (process.env.NODE_ENV === "production") {
  throw new Error("dev.ts não pode rodar em produção");
}

const porta = Number(process.env.PORT ?? 8080);

const app = criarApp({
  autenticar: (req: Request) => req.get("x-dev-usuario") || null,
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

app.listen(porta, () => {
  logger.info({ porta }, "API de desenvolvimento (autenticação falsa) ouvindo");
});
