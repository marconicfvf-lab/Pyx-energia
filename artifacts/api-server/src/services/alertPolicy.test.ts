import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ASK_BILL_FOR_HANDOFF_REPLY,
  ASK_BILL_MARK,
  BIG_ACCOUNT_HANDOFF_REPLY,
  SMALL_ACCOUNT_HANDOFF_REPLY,
  decideHandoff,
  isBigAccount,
  pendingHandoffAsk,
  shouldAlertDocument,
} from "./alertPolicy.ts";

test("conta grande que pede uma pessoa: robô para e avisa, como hoje", () => {
  assert.deepEqual(decideHandoff({ handoff: true, pendingAsk: false, bill: 6200 }), { handoff: true });
  assert.deepEqual(decideHandoff({ handoff: true, pendingAsk: false, bill: 5000 }), { handoff: true });
});

test("conta menor que pede uma pessoa: robô segue e não promete consultor", () => {
  const d = decideHandoff({ handoff: true, pendingAsk: false, bill: 1800 });
  assert.equal(d.handoff, false);
  assert.equal(d.reply, SMALL_ACCOUNT_HANDOFF_REPLY);
  assert.doesNotMatch(d.reply ?? "", /chamando|consultor da PYX vai|vou te passar/);
});

test("pede uma pessoa sem ter mandado a conta: pede a foto e guarda a marca", () => {
  const d = decideHandoff({ handoff: true, pendingAsk: false, bill: null });
  assert.equal(d.handoff, false);
  assert.equal(d.reply, ASK_BILL_FOR_HANDOFF_REPLY);
  assert.equal(d.stored, ASK_BILL_MARK + ASK_BILL_FOR_HANDOFF_REPLY);
  assert.match(d.reply ?? "", /foto/);
  assert.doesNotMatch(d.reply ?? "", /me diz o valor/);
});

test("depois da pergunta, valor a partir de R$ 5 mil: chama a pessoa", () => {
  const d = decideHandoff({ handoff: false, pendingAsk: true, bill: 7000 });
  assert.deepEqual(d, { handoff: true, reply: BIG_ACCOUNT_HANDOFF_REPLY });
});

test("depois da pergunta, média menor: o robô explica que ele mesmo atende", () => {
  assert.deepEqual(decideHandoff({ handoff: false, pendingAsk: true, bill: 900 }), { handoff: false, reply: SMALL_ACCOUNT_HANDOFF_REPLY });
  assert.deepEqual(decideHandoff({ handoff: false, pendingAsk: true, bill: null }), { handoff: false });
});

test("sem pedido de pessoa nada muda", () => {
  assert.deepEqual(decideHandoff({ handoff: false, pendingAsk: false, bill: 9000 }), { handoff: false });
});

test("o pedido de pessoa continua enquanto o robô pede o histórico ou confirma a média", () => {
  assert.ok(pendingHandoffAsk([
    { role: "agente", text: ASK_BILL_MARK + ASK_BILL_FOR_HANDOFF_REPLY },
    { role: "lead", text: "[foto]" },
    { role: "agente", text: "[PEDIU HISTORICO] Conta recebida..." },
    { role: "lead", text: "[foto]" },
    { role: "agente", text: "[CONFIRMA-MEDIA 6100|12] Recebi..." },
  ]));
});

test("marca vale até o robô responder outra coisa", () => {
  assert.ok(pendingHandoffAsk([
    { role: "cliente", text: "quero falar com um atendente" },
    { role: "agente", text: ASK_BILL_MARK + ASK_BILL_FOR_HANDOFF_REPLY },
  ]));
  assert.ok(!pendingHandoffAsk([
    { role: "agente", text: ASK_BILL_MARK + ASK_BILL_FOR_HANDOFF_REPLY },
    { role: "cliente", text: "uns 800" },
    { role: "agente", text: "Com uma conta de R$ 800..." },
  ]));
  assert.ok(!pendingHandoffAsk([]));
});

test("fatura ou documento novo não chamam ninguém, nem de média tensão", () => {
  assert.ok(!shouldAlertDocument(false));
  assert.ok(!shouldAlertDocument(true));
  assert.ok(!isBigAccount(undefined));
});
