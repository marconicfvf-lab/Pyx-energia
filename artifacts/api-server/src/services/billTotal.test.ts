import assert from "node:assert/strict";
import test from "node:test";
import { billDiffers, billQuestion, chosenBill, pendingBill, readBillTotal } from "./billTotal.ts";

test("lê o total da fatura", () => {
  assert.equal(readBillTotal("VENCIMENTO\n26/11/2026\nTOTAL A PAGAR R$\n1.829,29\nTOTAL A PAGAR R$ 1.829,29"), 1829);
  assert.equal(readBillTotal("Energia: R$ 550,00\nTotal: R$ 595,00\n"), 595);
  assert.equal(readBillTotal("VALOR DO DOCUMENTO\n350,40"), 350);
});

test("na dúvida não chuta o total", () => {
  assert.equal(readBillTotal("Consumo 350 kWh"), undefined);
  assert.equal(readBillTotal("TOTAL A PAGAR R$ 100,00\nTOTAL A PAGAR R$ 900,00"), undefined);
  assert.equal(readBillTotal("TOTAL A PAGAR R$ 0,00"), undefined);
  assert.equal(readBillTotal("Subtotal 80,00"), undefined);
});

test("só pergunta quando a diferença é grande", () => {
  assert.equal(billDiffers(2600, 2500), false);
  assert.equal(billDiffers(1800, 2500), true);
});

test("entende a resposta do cliente", () => {
  const history = [{ role: "agente", text: billQuestion(1800, 2500).stored }];
  const pending = pendingBill(history);
  assert.ok(pending);
  for (const yes of ["sim", "Pode", "ok", "Aprovo", "usa o valor da fatura", "Pode ser o total"]) assert.equal(chosenBill(yes, pending), 1800, yes);
  for (const avg of ["média", "usa a media", "não", "Não, a média"]) assert.equal(chosenBill(avg, pending), 2500, avg);
  assert.equal(chosenBill("na verdade é uns 2.000", pending), 2000);
  for (const other of ["qual o prazo?", "a fatura ou a média", "não entendi", "simples assim"]) assert.equal(chosenBill(other, pending), undefined, other);
});

test("a pergunta continua valendo, mas um sim solto depois não conta", () => {
  const asked = { role: "agente", text: billQuestion(1800, 2500).stored };
  const later = pendingBill([asked, { role: "lead", text: "qual o prazo?" }, { role: "agente", text: "1 ano. Posso avançar?" }]);
  assert.ok(later);
  assert.equal(chosenBill("sim", later), undefined);
  assert.equal(chosenBill("pode usar a média", later), 2500);
  assert.equal(pendingBill([asked, { role: "agente", text: "[PDF] Simulação de economia" }]), undefined);
});
