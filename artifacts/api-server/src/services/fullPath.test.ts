/**
 * Caminho inteiro do WhatsApp da PYX, do primeiro "oi" até o contrato, com o robô
 * completo (29/12: "faça como se ja tivesse funcioando tudo"). Só regras puras;
 * nenhuma mensagem real é enviada.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { decideHandoff, pendingHandoffAsk, shouldAlertDocument } from "./alertPolicy.ts";
import { annualAverage, averageAnswer, averageQuestion, mergeReadings, pendingAverage } from "./billHistory.ts";
import {
  approvalReply,
  approvalState,
  documentReceivedReply,
  DOCUMENTS_DONE_REPLY,
  saysDocumentsAreDone,
  sentDocuments,
} from "./documents.ts";

type Turn = { role: string; text: string };
const m = (month: number, year: number) => year * 12 + month;
const here = new URL(".", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, here), "utf8");

test("do oi ao contrato: média confirmada, proposta, aprovação, documentos, contrato fica com uma pessoa", () => {
  const h: Turn[] = [{ role: "lead", text: "oi" }, { role: "agente", text: "Olá! ..." }, { role: "lead", text: "[foto da conta]" }];
  const reading = { total: 2100, month: m(11, 2026), history: Array.from({ length: 12 }, (_, i) => ({ month: m(11, 2026) - i, reais: 2000 + i * 10 })) };
  const avg = annualAverage(mergeReadings([reading]));
  assert.ok(avg && avg.months === 12);
  assert.equal(shouldAlertDocument(false), false, "foto da conta não chama ninguém");
  h.push({ role: "agente", text: averageQuestion(avg!).stored }, { role: "lead", text: "sim" });
  assert.equal(averageAnswer("sim"), "yes");
  const asked = pendingAverage(h)!;
  const d = decideHandoff({ handoff: false, pendingAsk: pendingHandoffAsk(h), bill: asked.value });
  assert.equal(d.handoff, false, "sem pedir atendente, ninguém é chamado");
  h.push({ role: "agente", text: "[PDF] Simulação de economia · ref. PYX-1" });
  assert.equal(approvalState(h), "simulated");
  h.push({ role: "lead", text: "aprovo" });
  const ok = approvalReply("PYX-1", "CPF");
  h.push({ role: "agente", text: ok.stored });
  assert.equal(approvalState(h), "approved");
  assert.match(ok.sent, /CNH do titular/);
  h.push({ role: "lead", text: "[foto da CNH]" }, { role: "agente", text: documentReceivedReply("CPF") }, { role: "lead", text: "pronto" });
  assert.ok(saysDocumentsAreDone("pronto") && sentDocuments(h));
  assert.match(DOCUMENTS_DONE_REPLY, /preparar o contrato/);
});

test("contrato e termo falam em boleto único, PYX paga a conta de luz depois de receber, titular continua o mesmo", () => {
  const c = read("contractPdf.ts");
  assert.match(c, /boleto único, emitido pela INTERMEDIADORA/);
  assert.match(c, /depois de confirmado o pagamento, a pagar em nome dele a fatura da distribuidora/);
  assert.match(c, /sem mudança de titularidade/);
  assert.match(c, /Enquanto o boleto único não for pago, a INTERMEDIADORA não paga a fatura/);
  assert.doesNotMatch(c, /continuará recebendo a fatura da distribuidora/);
  assert.match(c, /entram no boleto único do contrato/);
});

test("robô, site e contrato dizem o mesmo sobre a cobrança e a média tensão", () => {
  const agent = read("agent.ts");
  const site = read("../../../pyx-energia/src/lib/public-offer.ts");
  assert.match(agent, /a PYX paga a conta de luz dele pelo código de barras/);
  assert.match(site, /Depois que você paga o boleto, a PYX paga a sua conta de luz/);
  for (const text of [agent, site]) assert.doesNotMatch(text, /dividido automaticamente entre/);
  assert.doesNotMatch(site, /a PYX faturará a energia/);
  assert.match(read("../../../pyx-energia/src/pages/Empresas.tsx"), /atende só unidades de baixa tensão/);
  assert.doesNotMatch(read("../../../pyx-energia/src/pages/Home.tsx"), /mercado livre/i);
});

test("modo antes da abertura fica guardado e desligado", () => {
  assert.match(read("../lib/env.ts"), /preLaunch: str\("PYX_MODO_PRE_ABERTURA"\) === "1"/);
});
