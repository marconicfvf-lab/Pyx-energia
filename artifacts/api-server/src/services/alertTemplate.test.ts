import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildAlertTemplate,
  isWindowClosedError,
  sendAlertWith,
  templateParam,
  type AlertSenders,
} from "./alertTemplate.ts";

const facts = {
  text: "Cliente quer falar com uma pessoa: Ana Teste (5581900000000). Abrir no painel da PYX.",
  kind: "cliente pediu para falar com uma pessoa",
  name: "Ana Teste",
  phone: "5581900000000",
};
const config = { name: "aviso_robo_pyx", language: "pt_BR" };

function fakeSenders(textResult: { ok: boolean; error?: string }, templateResult = { ok: true }) {
  const calls: string[] = [];
  const sent: Record<string, unknown>[] = [];
  const senders: AlertSenders = {
    sendText: async () => {
      calls.push("text");
      return textResult;
    },
    sendTemplate: async (template) => {
      calls.push("template");
      sent.push(template);
      return templateResult;
    },
  };
  return { senders, calls, sent };
}

test("janela aberta: vai só o texto de hoje, sem modelo", async () => {
  const { senders, calls } = fakeSenders({ ok: true });
  const out = await sendAlertWith(senders, facts, config);
  assert.equal(out.ok, true);
  assert.equal(out.via, "text");
  assert.deepEqual(calls, ["text"]);
});

test("janela fechada e modelo configurado: manda o modelo com as 3 variáveis", async () => {
  const { senders, calls, sent } = fakeSenders({
    ok: false,
    error: 'Zapster API 400: {"code":"waba_conversation_window_closed"}',
  });
  const out = await sendAlertWith(senders, facts, config);
  assert.equal(out.ok, true);
  assert.equal(out.via, "template");
  assert.deepEqual(calls, ["text", "template"]);
  assert.deepEqual(sent[0], buildAlertTemplate(facts, config));
});

test("sem modelo configurado: continua igual a hoje, só o texto", async () => {
  const { senders, calls } = fakeSenders({ ok: false, error: "waba_conversation_window_closed" });
  const out = await sendAlertWith(senders, facts, null);
  assert.equal(out.ok, false);
  assert.deepEqual(calls, ["text"]);
});

test("outro erro (token, rede): não tenta o modelo", async () => {
  const { senders, calls } = fakeSenders({ ok: false, error: "Zapster API 401: unauthorized" });
  await sendAlertWith(senders, facts, config);
  assert.deepEqual(calls, ["text"]);
});

test("modelo também falha: devolve os dois erros", async () => {
  const { senders } = fakeSenders(
    { ok: false, error: "131047 Re-engagement message" },
    { ok: false, error: "template not approved" } as { ok: boolean },
  );
  const out = await sendAlertWith(senders, facts, config);
  assert.equal(out.ok, false);
  assert.match(out.error ?? "", /texto: .*131047.*modelo: template not approved/);
});

test("reconhece o erro de janela fechada da Zapster e da Meta", () => {
  assert.ok(isWindowClosedError("waba_conversation_window_closed"));
  assert.ok(isWindowClosedError("Cloud API 400: (#131047) Re-engagement message"));
  assert.ok(!isWindowClosedError("Zapster API 500: erro"));
  assert.ok(!isWindowClosedError(undefined));
});

test("variável do modelo nunca vai vazia nem com quebra de linha", () => {
  assert.equal(templateParam("", "cliente sem nome"), "cliente sem nome");
  assert.equal(templateParam("Ana\nTeste\t  Silva", "x"), "Ana Teste Silva");
  assert.ok(templateParam("a".repeat(500), "x").length <= 200);
});

test("formato do modelo segue o que a Zapster repassa à Meta", () => {
  const template = buildAlertTemplate(facts, config) as {
    name: string;
    language: string;
    components: Array<{ type: string; parameters: Array<{ type: string; text: string }> }>;
  };
  assert.equal(template.name, "aviso_robo_pyx");
  assert.equal(template.language, "pt_BR");
  assert.equal(template.components[0].type, "body");
  assert.deepEqual(
    template.components[0].parameters.map((p) => p.text),
    ["cliente pediu para falar com uma pessoa", "Ana Teste", "5581900000000"],
  );
});
