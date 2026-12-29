/**
 * Modo "antes da abertura" (pedido do Marconi em 29/12/2026: "Preparar assim";
 * "a pyx so vai funcionar oficial com tudo pronto"). No WhatsApp o robô só se
 * apresenta, anota nome, cidade e valor da conta e diz que a PYX entra em
 * contato. Sem data, desconto, simulação, proposta, documentos ou contrato.
 * Guardado e desligado desde 29/12 ("faça como se ja tivesse funcioando tudo");
 * PYX_MODO_PRE_ABERTURA="1" liga de novo.
 */
import { BIG_ACCOUNT_HANDOFF_REPLY, isBigAccount, type HandoffDecision } from "./alertPolicy.ts";

export const PRE_LAUNCH_HELLO =
  "Olá! Aqui é o assistente da PYX Energia, de energia solar por assinatura. Ainda estamos nos preparando para começar, e eu anoto o seu contato para a PYX falar com você.";
export const PRE_LAUNCH_DONE = "Obrigado, anotei tudo! A PYX vai entrar em contato com você por aqui.";
export const PRE_LAUNCH_QUESTION = "Boa pergunta! Quem vai te explicar tudo é a PYX, quando entrar em contato com você por aqui.";
export const PRE_LAUNCH_PHOTO_REPLY = "Recebi, obrigado! Já está anotado, e a PYX vai entrar em contato com você por aqui.";

function joinItems(items: string[]): string {
  return items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} e ${items[items.length - 1]}`;
}

export function preLaunchReply(params: {
  name?: string | null;
  city?: string | null;
  bill?: number | null;
  message: string;
  firstContact: boolean;
}): string {
  const missing = [
    params.name ? "" : "o seu nome",
    params.city ? "" : "a sua cidade",
    params.bill ? "" : "o valor médio da sua conta de luz",
  ].filter(Boolean);
  const asks = /\?\s*$/.test(params.message.trim());
  if (missing.length === 0) return asks ? `${PRE_LAUNCH_QUESTION} Seus dados já estão anotados.` : PRE_LAUNCH_DONE;
  const ask = `Pode me dizer ${joinItems(missing)}?`;
  if (params.firstContact) return `${PRE_LAUNCH_HELLO} ${ask}`;
  return `${asks ? PRE_LAUNCH_QUESTION : "Anotado!"} ${ask}`;
}

/** Antes da abertura, o Marconi só é chamado quando o cliente pede atendente e diz uma conta a partir de R$ 5 mil. */
export function preLaunchHandoff(params: { handoff: boolean; bill: number | null | undefined }): HandoffDecision {
  return params.handoff && isBigAccount(params.bill) ? { handoff: true, reply: BIG_ACCOUNT_HANDOFF_REPLY } : { handoff: false };
}
