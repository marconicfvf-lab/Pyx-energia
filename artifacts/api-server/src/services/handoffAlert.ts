/**
 * Aviso à equipe quando o robô passa a conversa para uma pessoa: o cliente
 * pediu um atendente ou o robô não soube resolver. Sem ele, só ficava uma
 * tarefa no painel e ninguém era chamado no WhatsApp.
 */
export function handoffAlertText(name: string, phone: string): string {
  return `Cliente quer falar com uma pessoa: ${name} (${phone}). O robô parou de responder nessa conversa. Abrir no painel da PYX.`;
}
