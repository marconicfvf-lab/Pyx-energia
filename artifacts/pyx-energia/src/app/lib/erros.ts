// Leitura dos erros da API (o ApiError do cliente gerado traz `status` e o corpo em `data`:
// `{ erro: código, error: mensagem em português }`). Arquivo puro: testado com `node --test`.

export const MENSAGEM_PADRAO = "Não foi possível concluir. Tente de novo.";

function corpo(erro: unknown): Record<string, unknown> | null {
  if (!erro || typeof erro !== "object" || !("data" in erro)) return null;
  const data = (erro as { data: unknown }).data;
  return data && typeof data === "object" ? (data as Record<string, unknown>) : null;
}

function texto(valor: unknown): string | null {
  return typeof valor === "string" && valor.trim() !== "" ? valor.trim() : null;
}

/** A mensagem que a API mandou (`error`), ou a mensagem padrão (erro de rede, resposta estranha). */
export function mensagemDoErro(erro: unknown): string {
  return texto(corpo(erro)?.error) ?? MENSAGEM_PADRAO;
}

/** O código da API (`erro`, por exemplo `empresa_suspensa`), ou null. */
export function codigoDoErro(erro: unknown): string | null {
  return texto(corpo(erro)?.erro);
}

/** O status HTTP de um erro da API, ou null para erro de rede e outros. */
export function statusDoErro(erro: unknown): number | null {
  if (!erro || typeof erro !== "object" || !("status" in erro)) return null;
  const status = (erro as { status: unknown }).status;
  return typeof status === "number" ? status : null;
}

/** O `leadId` que a API manda junto da recusa `lead_ja_existe` (para o link "abrir o lead"), se vier. */
export function idDoLeadExistente(erro: unknown): number | null {
  const corpo = erro && typeof erro === "object" && "data" in erro ? (erro as { data: unknown }).data : null;
  const id = corpo && typeof corpo === "object" ? (corpo as { leadId?: unknown }).leadId : null;
  return typeof id === "number" && Number.isInteger(id) && id > 0 ? id : null;
}
