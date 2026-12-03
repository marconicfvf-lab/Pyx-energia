import pino from "pino";

const isProduction = process.env.NODE_ENV === "production";

export const logger = pino({
  level: process.env.LOG_LEVEL ?? "info",
  redact: [
    "req.headers.authorization",
    "req.headers.cookie",
    "res.headers['set-cookie']",
  ],
  ...(isProduction
    ? {}
    : {
        transport: {
          target: "pino-pretty",
          options: { colorize: true },
        },
      }),
});

/**
 * Só o nome e o código do erro: a mensagem do Drizzle traz os parâmetros da consulta
 * (e-mails, telefones), e a do PostgreSQL pode trazer valores das linhas.
 */
export function resumoDoErro(erro: unknown): { nome: string; code?: string } {
  if (!(erro instanceof Error)) return { nome: typeof erro };
  const causa = (erro as { cause?: unknown }).cause;
  const code = (erro as { code?: unknown }).code ?? (causa as { code?: unknown } | undefined)?.code;
  return { nome: erro.name, ...(typeof code === "string" ? { code } : {}) };
}
