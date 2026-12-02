import assert from "node:assert/strict";
import { describe, it } from "vitest";
import { publicLeadResponse } from "./publicLead.ts";
import { gerarCnpj } from "../../test/documentos-de-teste.ts";

const CNPJ_DE_TESTE = gerarCnpj([9, 8, 7, 6, 5, 4, 3, 2, 0, 0, 0, 1]);

const agora = new Date("2026-12-02T12:00:00.000Z");

describe("resposta do formulário público de lead", () => {
  it("leva só o que esta submissão informou, nunca dados de um lead que já existia", () => {
    const resposta = publicLeadResponse(
      42,
      "+5581999990000",
      {
        name: "Maria Teste",
        customerType: "CPF",
        state: "PE",
        city: "Recife",
        averageBill: 800,
        estimatedMonthlySavings: 160,
        estimatedAnnualSavings: 1920,
        source: "calculator",
        consentText: "Autorizo o contato.",
      },
      agora,
    );
    assert.deepEqual(resposta, {
      id: 42,
      name: "Maria Teste",
      phone: "+5581999990000",
      customerType: "CPF",
      cpfCnpj: null,
      company: null,
      jobTitle: null,
      segment: null,
      unitCount: null,
      state: "PE",
      city: "Recife",
      distributor: null,
      averageBill: 800,
      estimatedMonthlySavings: 160,
      estimatedAnnualSavings: 1920,
      source: "calculator",
      stage: "novo",
      consentAt: agora,
      consentText: "Autorizo o contato.",
      createdAt: agora,
      updatedAt: agora,
      nextFollowUpAt: null,
      notes: null,
    });
  });

  it("devolve os campos opcionais quando a própria submissão os informou", () => {
    const resposta = publicLeadResponse(
      7,
      "+5585988880000",
      {
        name: "Empresa Teste",
        customerType: "CNPJ",
        cpfCnpj: CNPJ_DE_TESTE,
        company: "Empresa Teste Ltda",
        jobTitle: "Diretora",
        segment: "mercado",
        unitCount: 3,
        state: "CE",
        city: "Fortaleza",
        distributor: "Enel Ceará",
        averageBill: 5000,
        estimatedMonthlySavings: 1000,
        estimatedAnnualSavings: 12000,
        source: "empresas",
        consentText: "Autorizo o contato.",
      },
      agora,
    );
    assert.equal(resposta.cpfCnpj, CNPJ_DE_TESTE);
    assert.equal(resposta.company, "Empresa Teste Ltda");
    assert.equal(resposta.jobTitle, "Diretora");
    assert.equal(resposta.segment, "mercado");
    assert.equal(resposta.unitCount, 3);
    assert.equal(resposta.distributor, "Enel Ceará");
  });
});
