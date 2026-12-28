/**
 * Conversas simuladas do WhatsApp da PYX com a regra de 28/12 (19h41): proposta
 * pela média de 12 meses lida na conta; o Marconi só é chamado quando o cliente
 * pede atendente e a média passa de R$ 5 mil. Nenhuma mensagem real é enviada.
 */
import assert from "node:assert/strict";
import test from "node:test";
import {
  ASK_BILL_FOR_HANDOFF_REPLY,
  ASK_BILL_MARK,
  BIG_ACCOUNT_HANDOFF_REPLY,
  SMALL_ACCOUNT_HANDOFF_REPLY,
  decideHandoff,
  pendingHandoffAsk,
  shouldAlertDocument,
} from "./alertPolicy.ts";
import {
  annualAverage,
  averageAnswer,
  averageQuestion,
  HISTORY_ASK_MARK,
  HISTORY_ASK_REPLY,
  mergeReadings,
  pendingAverage,
  type BillReading,
} from "./billHistory.ts";

type Turn = { role: string; text: string };
const m = (month: number, year: number) => year * 12 + month;
const last12 = (value: (i: number) => number, key: "kwh" | "reais") =>
  Array.from({ length: 12 }, (_, i) => ({ month: m(9, 2026) - i, [key]: value(i) }));

/** O que o robô faz quando chega uma foto de conta (resumo da regra em conversations.ts). */
function onBill(history: Turn[], readings: BillReading[]): { stored: string; alert: boolean } {
  const average = annualAverage(mergeReadings(readings));
  const alert = shouldAlertDocument(false);
  if (average) return { stored: averageQuestion(average).stored, alert };
  return { stored: HISTORY_ASK_MARK + HISTORY_ASK_REPLY, alert };
}

/** O que o robô faz quando o cliente responde à pergunta da média. */
function onAnswer(history: Turn[], text: string): { reply: string; handoff: boolean } | undefined {
  const asked = pendingAverage(history);
  if (!asked || averageAnswer(text) !== "yes") return undefined;
  const d = decideHandoff({ handoff: false, pendingAsk: pendingHandoffAsk(history), bill: asked.value });
  return { reply: d.reply ?? "proposta enviada", handoff: d.handoff };
}

test("conta pequena, sem pedir pessoa: média lida, cliente confirma, proposta sai, ninguém é chamado", () => {
  const history: Turn[] = [{ role: "lead", text: "oi, quero economizar" }];
  const front = { total: 1830, month: m(9, 2026), currentKwh: 1500, history: [] };
  const first = onBill(history, [front]);
  assert.ok(first.stored.startsWith(HISTORY_ASK_MARK), "só a frente: pede o histórico");
  assert.equal(first.alert, false);
  history.push({ role: "agente", text: first.stored }, { role: "lead", text: "[foto do verso]" });
  const second = onBill(history, [front, { history: last12(() => 1400, "kwh") }]);
  assert.match(second.stored, /^\[CONFIRMA-MEDIA 1708\|12\]/);
  history.push({ role: "agente", text: second.stored });
  assert.deepEqual(onAnswer(history, "sim"), { reply: "proposta enviada", handoff: false });
});

test("pede atendente sem mandar a conta: robô pede a foto, não aceita só o valor", () => {
  const d = decideHandoff({ handoff: true, pendingAsk: false, bill: null });
  assert.equal(d.handoff, false);
  assert.equal(d.reply, ASK_BILL_FOR_HANDOFF_REPLY);
});

test("pede atendente, manda a tela do app com 12 meses acima de R$ 5 mil, confirma: Marconi é chamado", () => {
  const history: Turn[] = [
    { role: "lead", text: "quero falar com um atendente" },
    { role: "agente", text: ASK_BILL_MARK + ASK_BILL_FOR_HANDOFF_REPLY },
    { role: "lead", text: "[foto da tela de faturas]" },
  ];
  const bill = onBill(history, [{ history: last12((i) => 6000 + i * 10, "reais") }]);
  assert.match(bill.stored, /^\[CONFIRMA-MEDIA 6055\|12\]/);
  history.push({ role: "agente", text: bill.stored });
  assert.deepEqual(onAnswer(history, "pode sim"), { reply: BIG_ACCOUNT_HANDOFF_REPLY, handoff: true });
});

test("pede atendente, média abaixo de R$ 5 mil: robô explica que ele mesmo atende", () => {
  const history: Turn[] = [
    { role: "agente", text: ASK_BILL_MARK + ASK_BILL_FOR_HANDOFF_REPLY },
    { role: "lead", text: "[foto]" },
  ];
  const bill = onBill(history, [{ history: last12(() => 2400, "reais") }]);
  history.push({ role: "agente", text: bill.stored });
  assert.deepEqual(onAnswer(history, "ok"), { reply: SMALL_ACCOUNT_HANDOFF_REPLY, handoff: false });
});

test("conta alta sem pedir atendente: proposta normal, ninguém é chamado", () => {
  const history: Turn[] = [{ role: "lead", text: "[foto]" }];
  const bill = onBill(history, [{ history: last12(() => 9000, "reais") }]);
  history.push({ role: "agente", text: bill.stored });
  assert.equal(bill.alert, false);
  assert.deepEqual(onAnswer(history, "sim"), { reply: "proposta enviada", handoff: false });
});

test("cliente diz que a média não confere: robô não aceita valor digitado e pede as contas", () => {
  const history: Turn[] = [{ role: "agente", text: averageQuestion({ value: 3000, months: 12 }).stored }];
  assert.equal(averageAnswer("não, é uns 4 mil"), "no");
  assert.equal(onAnswer(history, "não, é uns 4 mil"), undefined);
});
