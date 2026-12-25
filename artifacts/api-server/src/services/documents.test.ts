import assert from "node:assert/strict";
import test from "node:test";
import { approvalReply, approvalState, documentReceivedReply, requiredDocuments, saysDocumentsAreDone, sentDocuments } from "./documents.ts";

test("pede os documentos certos para pessoa física e empresa", () => {
  assert.match(requiredDocuments("CPF"), /CNH do titular/);
  assert.doesNotMatch(requiredDocuments("CPF"), /contrato social/);
  for (const doc of ["contrato social", "conta de luz em nome da empresa", "CNH do sócio administrador"]) {
    assert.ok(requiredDocuments("CNPJ").includes(doc));
    assert.ok(requiredDocuments(null).includes(doc));
  }
});

test("simulação nova pede aprovação nova", () => {
  const sim = { role: "agente", text: "[PDF] Simulação de economia · ref. PYX-00001-1" };
  const ok = { role: "agente", text: approvalReply("PYX-00001-1", "CPF").stored };
  const doc = { role: "agente", text: documentReceivedReply("CPF") };
  assert.equal(approvalState([]), "none");
  assert.equal(approvalState([sim]), "simulated");
  assert.equal(approvalState([sim, ok, { role: "lead", text: "[arquivo]" }, doc]), "approved");
  assert.equal(approvalState([sim, ok, sim]), "simulated");
  assert.equal(approvalState([sim, { role: "agente", text: "[PDF] Seu contrato de adesão" }]), "none");
  assert.equal(sentDocuments([sim, ok]), false);
  assert.equal(sentDocuments([sim, ok, doc]), true);
});

test("entende quando o cliente terminou", () => {
  for (const yes of ["pronto", "Pronto!", "mandei tudo", "já enviei", "é isso", "só isso."]) assert.ok(saysDocumentsAreDone(yes), yes);
  for (const no of ["pronto para assinar?", "ainda não mandei", "já mandei a conta, falta a CNH"]) assert.ok(!saysDocumentsAreDone(no), no);
});
