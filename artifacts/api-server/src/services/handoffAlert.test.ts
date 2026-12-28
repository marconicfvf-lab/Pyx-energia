import { test } from "node:test";
import assert from "node:assert/strict";
import { handoffAlertText } from "./handoffAlert.ts";

test("aviso de conversa passada para uma pessoa traz nome, telefone e o painel", () => {
  const text = handoffAlertText("Ana Teste", "5581900000000");
  assert.match(text, /Ana Teste/);
  assert.match(text, /5581900000000/);
  assert.match(text, /robô parou de responder/);
  assert.match(text, /painel da PYX/);
});
