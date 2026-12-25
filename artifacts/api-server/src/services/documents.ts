/**
 * Documents the customer sends after approving the simulation (regra do Marconi,
 * 25/12/2026). Only then come the contract with PYX and the plant's own
 * adhesion term.
 */
const PERSON = "a CNH do titular da conta";
const COMPANY = "o contrato social, a conta de luz em nome da empresa e a CNH do sócio administrador";

export function requiredDocuments(customerType?: string | null): string {
  if (customerType === "CPF") return PERSON;
  if (customerType === "CNPJ") return COMPANY;
  return `se for pessoa física, ${PERSON}; se for empresa, ${COMPANY}`;
}

const APPROVED = /^\[APROVADA [^\]]+\]\s*/;

export function approvalReply(reference: string, customerType?: string | null): { stored: string; sent: string } {
  const sent = `Perfeito, simulação ${reference} aprovada! Agora preciso dos documentos para a sua adesão: ${requiredDocuments(customerType)}. Pode mandar foto ou PDF por aqui, um de cada vez, e escrever "pronto" quando terminar.`;
  return { stored: `[APROVADA ${reference}] ${sent}`, sent };
}

type Turn = { role: string; text: string };

/** Where the customer is: a new simulation asks for a new approval. */
export function approvalState(history: Turn[]): "none" | "simulated" | "approved" {
  for (let i = history.length - 1; i >= 0; i--) {
    if (history[i].role !== "agente") continue;
    if (APPROVED.test(history[i].text)) return "approved";
    if (history[i].text.includes("[PDF] Seu contrato")) return "none";
    if (history[i].text.includes("[PDF] Simulação")) return "simulated";
  }
  return "none";
}

/** A file came in after the last approval. */
export function sentDocuments(history: Turn[]): boolean {
  for (let i = history.length - 1; i >= 0; i--) {
    if (history[i].role === "agente" && APPROVED.test(history[i].text)) return false;
    if (history[i].role === "agente" && history[i].text.startsWith("Recebido, obrigado!")) return true;
  }
  return false;
}

export function documentReceivedReply(customerType?: string | null): string {
  return `Recebido, obrigado! Para a adesão eu preciso de: ${requiredDocuments(customerType)}. Se ainda falta algum, é só mandar por aqui. Já mandou tudo? Escreva "pronto".`;
}

export function saysDocumentsAreDone(message: string): boolean {
  return /^\s*(pronto|prontinho|terminei|(j[áa]\s+)?(mandei|enviei)(\s+(tudo|todos))?|[ée]\s+(s[óo]\s+)?isso|s[óo]\s+isso|tudo\s+(enviado|a[íi]))\s*[!.]*\s*$/i.test(message);
}

export const DOCUMENTS_DONE_REPLY =
  "Documentos recebidos, obrigado! Vamos conferir tudo e preparar o contrato com a PYX e o termo de adesão da usina. Você recebe os dois para assinar.";
