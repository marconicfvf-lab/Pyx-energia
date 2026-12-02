import path from "node:path";
import express, { type ErrorRequestHandler, type Express } from "express";
import cors from "cors";
import pinoHttp from "pino-http";
import { clerkMiddleware } from "@clerk/express";
import { publishableKeyFromHost } from "@clerk/shared/keys";
import {
  CLERK_PROXY_PATH,
  clerkProxyMiddleware,
  getClerkProxyHost,
} from "./middlewares/clerkProxyMiddleware";
import { guardaDeEsquema, responderErro } from "./middlewares/contexto";
import { criarRotasDeDados } from "./routes";
import publicRouter from "./routes/public";
import { env } from "./lib/env";
import { logger, resumoDoErro } from "./lib/logger";
import { dependenciasReais, type Dependencias } from "./dependencias";

export function criarApp(deps?: Partial<Dependencias>): Express {
  const dependencias: Dependencias = { ...dependenciasReais(), ...deps };
  const app: Express = express();

  app.use(
    pinoHttp({
      logger,
      serializers: {
        req(req) {
          return {
            id: req.id,
            method: req.method,
            url: req.url?.split("?")[0],
          };
        },
        res(res) {
          return {
            statusCode: res.statusCode,
          };
        },
      },
    }),
  );

  // Clerk Frontend API requests must be proxied before body parsers so raw
  // callback/request bodies are preserved.
  app.use(CLERK_PROXY_PATH, clerkProxyMiddleware());

  app.use(cors({ credentials: true, origin: true }));
  // WhatsApp media arrives embedded as base64 in the webhook payload, which is
  // far bigger than the 100 KB default; other routes keep the small limit. The
  // POST token is checked before accepting the large body, so unauthenticated
  // callers cannot impose the parse cost. (The GET verification handshake uses
  // hub.verify_token inside the route instead.)
  app.use("/api/webhooks/whatsapp", (req, res, next) => {
    if (req.method !== "POST") {
      next();
      return;
    }
    if (!env.webhookToken) {
      if (process.env.NODE_ENV === "production") {
        res.status(503).json({ error: "Webhook sem token configurado" });
        return;
      }
    } else if (req.query["token"] !== env.webhookToken) {
      res.status(401).json({ error: "Token de webhook inválido" });
      return;
    }
    next();
  });
  app.use("/api/webhooks/whatsapp", express.json({ limit: "12mb" }));
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));

  app.use("/api", guardaDeEsquema());
  app.use("/api", publicRouter);

  if (!deps?.autenticar) {
    app.use(
      clerkMiddleware((req) => ({
        publishableKey: publishableKeyFromHost(
          getClerkProxyHost(req) ?? "",
          process.env.CLERK_PUBLISHABLE_KEY,
        ),
      })),
    );
  }

  app.use("/api", criarRotasDeDados(dependencias));

  if (env.staticDir) {
    const staticDir = path.resolve(env.staticDir);
    const prerendered: Record<string, string> = {
      "/": "index.html",
      "/empresas": "empresas/index.html",
      "/privacidade": "privacidade/index.html",
      "/energia-solar-por-assinatura": "energia-solar-por-assinatura/index.html",
      "/recife": "recife/index.html",
      "/fortaleza": "fortaleza/index.html",
    };
    app.use(express.static(staticDir));
    app.get(/^(?!\/api\/).*/, (req, res) => {
      const pathname = req.path.replace(/\/+$/, "") || "/";
      const isAuth =
        pathname === "/painel" ||
        pathname.startsWith("/painel/") ||
        pathname === "/sign-in" ||
        pathname.startsWith("/sign-in/") ||
        pathname === "/sign-up" ||
        pathname.startsWith("/sign-up/");
      if (isAuth) {
        res.sendFile(path.join(staticDir, "spa.html"));
        return;
      }
      const page = prerendered[pathname];
      if (page) {
        res.sendFile(path.join(staticDir, page));
        return;
      }
      res.status(404).sendFile(path.join(staticDir, "404.html"));
    });
  }

  app.use(tratadorDeErros);

  return app;
}

// A mensagem do Drizzle carrega os parâmetros da consulta (e-mails, telefones): o log leva só
// nome, código e rota.
const tratadorDeErros: ErrorRequestHandler = (erro, req, res, next) => {
  // Erros do body-parser (JSON quebrado, corpo grande demais) são do cliente, não da aplicação.
  const status = (erro as { status?: unknown; statusCode?: unknown } | null)?.status ??
    (erro as { statusCode?: unknown } | null)?.statusCode;
  if (typeof status === "number" && Number.isInteger(status) && status >= 400 && status <= 499) {
    if (res.headersSent) {
      next(erro);
      return;
    }
    if (status === 413) responderErro(res, 413, "corpo_grande_demais");
    else responderErro(res, 400, "corpo_invalido");
    return;
  }
  logger.error({ ...resumoDoErro(erro), rota: req.originalUrl.split("?")[0] }, "Erro não tratado na requisição");
  if (res.headersSent) {
    next(erro);
    return;
  }
  res.status(500).json({ erro: "erro_interno", error: "Erro interno." });
};

export default criarApp();
