import { env } from "../lib/env";
import { logger } from "../lib/logger";

/**
 * Tells Garimpa (the prospecting app) that a contact answered or asked to stop,
 * so its funnel stays right and nobody calls a company that opted out. Only the
 * phone and the kind of event go; the conversation stays here. Off until both
 * GARIMPA_URL and GARIMPA_SEGREDO are set, and a failure never affects the reply.
 */
export async function notifyGarimpa(event: "respondeu" | "sair", phone: string): Promise<void> {
  if (!env.garimpaUrl || !env.garimpaSecret) return;
  try {
    const response = await fetch(`${env.garimpaUrl.replace(/\/$/, "")}/api/app-pyx`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-app-pyx-segredo": env.garimpaSecret },
      body: JSON.stringify({ evento: event, telefone: phone }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) logger.error({ status: response.status, event }, "Garimpa recusou o aviso");
  } catch (error) {
    logger.error({ err: error, event }, "Falha ao avisar a Garimpa");
  }
}
