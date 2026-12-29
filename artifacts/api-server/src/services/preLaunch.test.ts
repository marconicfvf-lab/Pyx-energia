import assert from "node:assert/strict";
import test from "node:test";
import { BIG_ACCOUNT_HANDOFF_REPLY } from "./alertPolicy.ts";
import { PRE_LAUNCH_DONE, PRE_LAUNCH_HELLO, preLaunchHandoff, preLaunchReply } from "./preLaunch.ts";

const FORBIDDEN = /desconto|economia|simula|proposta|documento|contrato|boleto|\d+%|dias|semana|amanh/i;

test("primeiro contato: se apresenta e pede nome, cidade e conta", () => {
  const r = preLaunchReply({ message: "oi", firstContact: true });
  assert.ok(r.startsWith(PRE_LAUNCH_HELLO));
  assert.match(r, /o seu nome, a sua cidade e o valor médio da sua conta de luz\?$/);
});

test("conversa simulada: vai anotando e fecha dizendo que a PYX entra em contato", () => {
  const a = preLaunchReply({ name: "Ana", message: "sou a Ana", firstContact: false });
  assert.equal(a, "Anotado! Pode me dizer a sua cidade e o valor médio da sua conta de luz?");
  const b = preLaunchReply({ name: "Ana", city: "Recife", message: "Recife", firstContact: false });
  assert.equal(b, "Anotado! Pode me dizer o valor médio da sua conta de luz?");
  const c = preLaunchReply({ name: "Ana", city: "Recife", bill: 2300, message: "uns 2.300", firstContact: false });
  assert.equal(c, PRE_LAUNCH_DONE);
});

test("dúvida: resposta curta, sem promessa, e segue anotando", () => {
  const r = preLaunchReply({ name: "Ana", message: "quanto eu economizo?", firstContact: false });
  assert.match(r, /^Boa pergunta!/);
  assert.match(r, /a sua cidade/);
  const done = preLaunchReply({ name: "Ana", city: "Recife", bill: 900, message: "é golpe?", firstContact: false });
  assert.match(done, /Seus dados já estão anotados\.$/);
});

test("nenhuma frase fala em desconto, proposta, boleto ou data", () => {
  const cases = [
    preLaunchReply({ message: "oi", firstContact: true }),
    preLaunchReply({ message: "qual o desconto?", firstContact: false }),
    preLaunchReply({ name: "A", city: "B", bill: 1, message: "ok", firstContact: false }),
    preLaunchReply({ name: "A", city: "B", bill: 1, message: "e o boleto?", firstContact: false }),
  ];
  for (const text of cases) assert.doesNotMatch(text, FORBIDDEN, text);
});

test("pede atendente: só chama o Marconi com conta a partir de R$ 5 mil", () => {
  assert.deepEqual(preLaunchHandoff({ handoff: true, bill: 6000 }), { handoff: true, reply: BIG_ACCOUNT_HANDOFF_REPLY });
  assert.deepEqual(preLaunchHandoff({ handoff: true, bill: 1800 }), { handoff: false });
  assert.deepEqual(preLaunchHandoff({ handoff: true, bill: null }), { handoff: false });
  assert.deepEqual(preLaunchHandoff({ handoff: false, bill: 9000 }), { handoff: false });
});
