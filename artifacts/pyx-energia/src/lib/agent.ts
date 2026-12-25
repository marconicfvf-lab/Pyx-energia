// Código do Agente PYX: chega pelo link pyxenergia.com/?ag=CODIGO e segue com o
// cadastro do cliente, para ele ficar ligado a quem o trouxe.

const STORAGE_KEY = "pyx_agent";
const KEEP_MS = 90 * 24 * 60 * 60 * 1000;
const CODE_PATTERN = /^[BCDFGHJKMNPQRSTVWXYZ]{6}$/;

export function agentCodeFromSearch(search: string): string | null {
  const code = new URLSearchParams(search).get("ag")?.trim().toUpperCase() ?? "";
  return CODE_PATTERN.test(code) ? code : null;
}

export function readStoredCode(raw: string | null, now: number): string | null {
  try {
    const stored = JSON.parse(raw ?? "null") as { code?: unknown; at?: unknown } | null;
    if (typeof stored?.code !== "string" || typeof stored.at !== "number") return null;
    return CODE_PATTERN.test(stored.code) && now - stored.at < KEEP_MS ? stored.code : null;
  } catch {
    return null;
  }
}

export function addAgentCode(text: string | undefined, code: string | null): string | undefined {
  return code ? `${text ?? "Olá!"} Código do agente: ${code}.` : text;
}

/** O link do extrato leva um segredo: essa página não carrega nenhum rastreador. */
export function isStatementPath(pathname: string): boolean {
  return /\/extrato\/?$/.test(pathname);
}

// Reserva para quando o navegador não deixa guardar (navegação privada).
let currentCode: string | null = null;

/** Guarda o código do link. Se a pessoa abrir o link de outro agente, vale o último. */
export function captureAgentCode(): void {
  const code = agentCodeFromSearch(window.location.search);
  if (!code) return;
  currentCode = code;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ code, at: Date.now() }));
  } catch {
    /* segue só com o código em memória */
  }
}

export function getAgentCode(): string | null {
  if (currentCode || typeof window === "undefined") return currentCode;
  try {
    return readStoredCode(localStorage.getItem(STORAGE_KEY), Date.now());
  } catch {
    return null;
  }
}

/** Mensagem de cliente para o WhatsApp, com o código do agente quando houver. */
export function withAgentCode(text?: string): string | undefined {
  return addAgentCode(text, getAgentCode());
}
