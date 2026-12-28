/**
 * Regra do Marconi (28/12/2026, ajustada às 19h41): no WhatsApp tudo fica com o
 * robô. Ele só é chamado quando o cliente pede para falar com um atendente E a
 * média anual da conta, lida na própria conta, passa de R$ 5 mil. O robô não
 * promete uma pessoa que não vai ser avisada.
 */

export const ALERT_MIN_BILL = 5000;

export function isBigAccount(bill: number | null | undefined): boolean {
  return typeof bill === "number" && bill >= ALERT_MIN_BILL;
}

/**
 * Fatura ou documento novo não chamam mais ninguém, de conta grande ou pequena.
 * Fica só a média tensão, porque nesse caso o robô para e só uma pessoa atende
 * (exceção proposta, à espera do sim do Marconi).
 */
export function shouldAlertDocument(mediumVoltage: boolean): boolean {
  return mediumVoltage;
}

/** Cliente menor, com o valor da conta já conhecido, pede uma pessoa. */
export const SMALL_ACCOUNT_HANDOFF_REPLY =
  "Entendo! Neste atendimento sou eu, o assistente virtual da PYX, que acompanho tudo, do começo até o contrato, e consigo te responder agora. Qual é a sua dúvida?";

/** Pede uma pessoa sem ter mandado a conta: primeiro a foto, não basta dizer o valor. */
export const ASK_BILL_FOR_HANDOFF_REPLY =
  "Claro! Para eu te direcionar certinho, me manda uma foto da sua última conta de luz, com a parte do histórico de consumo dos últimos 12 meses (costuma ficar no verso, ou em Histórico no app da distribuidora).";

/** Depois da pergunta acima, a média anual da conta passou de R$ 5 mil. */
export const BIG_ACCOUNT_HANDOFF_REPLY =
  "Obrigado! Já estou chamando um consultor da PYX para falar com você por aqui.";

// Marca guardada no histórico (o cliente não vê) para lembrar que ele pediu uma pessoa.
export const ASK_BILL_MARK = "[PEDIU PESSOA] ";

type Turn = { role: string; text: string };

/**
 * O cliente pediu uma pessoa e ainda esperamos a conta dele. O pedido continua
 * valendo enquanto o robô pede o histórico ou confirma a média; acaba quando o
 * robô responde de novo sem essas marcas, manda a simulação ou chama alguém.
 */
const WAITING_FOR_BILL = /^\[(PEDIU HISTORICO|CONFIRMA-MEDIA)/;

export function pendingHandoffAsk(history: Turn[]): boolean {
  for (let i = history.length - 1; i >= 0; i--) {
    if (history[i].role !== "agente") continue;
    const text = history[i].text;
    if (text.startsWith(ASK_BILL_MARK)) return true;
    if (WAITING_FOR_BILL.test(text)) continue;
    return false;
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
  /** Média anual lida na conta e confirmada pelo cliente; valor só digitado não conta. */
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
  if (pendingAsk && typeof bill === "number" && bill > 0) return { handoff: false, reply: SMALL_ACCOUNT_HANDOFF_REPLY };
  return { handoff: false };
}
