/**
 * Regra do Marconi (28/12/2026): só contas a partir de R$ 5 mil por mês chegam
 * a ele. Contas menores seguem com o robô do começo ao contrato, e o robô não
 * promete uma pessoa que não vai ser avisada.
 */

export const ALERT_MIN_BILL = 5000;

export function isBigAccount(bill: number | null | undefined): boolean {
  return typeof bill === "number" && bill >= ALERT_MIN_BILL;
}

/** Fatura ou documento novo: só conta grande; média tensão sempre (ninguém mais atende). */
export function shouldAlertDocument(bill: number | null | undefined, mediumVoltage: boolean): boolean {
  return mediumVoltage || isBigAccount(bill);
}

/** Cliente menor, com o valor da conta já conhecido, pede uma pessoa. */
export const SMALL_ACCOUNT_HANDOFF_REPLY =
  "Entendo! Neste atendimento sou eu, o assistente virtual da PYX, que acompanho tudo, do começo até o contrato, e consigo te responder agora. Qual é a sua dúvida?";

/** Pede uma pessoa sem o valor da conta: primeiro o valor. */
export const ASK_BILL_FOR_HANDOFF_REPLY =
  "Claro! Para eu te direcionar certinho, me diz o valor médio da sua conta de luz por mês, ou me manda uma foto da última fatura.";

/** Depois da pergunta acima, a conta veio a partir de R$ 5 mil. */
export const BIG_ACCOUNT_HANDOFF_REPLY =
  "Obrigado! Já estou chamando um consultor da PYX para falar com você por aqui.";

// Marca guardada no histórico (o cliente não vê) para lembrar que ele pediu uma pessoa.
export const ASK_BILL_MARK = "[PEDIU PESSOA] ";

type Turn = { role: string; text: string };

export function pendingHandoffAsk(history: Turn[]): boolean {
  for (let i = history.length - 1; i >= 0; i--) {
    if (history[i].role === "agente") return history[i].text.startsWith(ASK_BILL_MARK);
  }
  return false;
}

export interface HandoffDecision {
  handoff: boolean;
  /** Resposta que substitui a do robô; vazia mantém a dele. */
  reply?: string;
  /** O que fica guardado no histórico, quando difere da resposta. */
  stored?: string;
}

export function decideHandoff(params: {
  handoff: boolean;
  pendingAsk: boolean;
  bill: number | null | undefined;
}): HandoffDecision {
  const { handoff, pendingAsk, bill } = params;
  if (handoff) {
    if (isBigAccount(bill)) return { handoff: true };
    if (typeof bill !== "number" || bill <= 0) {
      return {
        handoff: false,
        reply: ASK_BILL_FOR_HANDOFF_REPLY,
        stored: ASK_BILL_MARK + ASK_BILL_FOR_HANDOFF_REPLY,
      };
    }
    return { handoff: false, reply: SMALL_ACCOUNT_HANDOFF_REPLY };
  }
  if (pendingAsk && isBigAccount(bill)) return { handoff: true, reply: BIG_ACCOUNT_HANDOFF_REPLY };
  return { handoff: false };
}
