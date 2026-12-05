import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { discountPercentForBill, estimateSavings, minBillForState, partnerNominalDiscount } from "./pricing.ts";

describe("desconto pelo valor da conta", () => {
  it("segue a tabela 20/30/32 e zera abaixo da conta mínima", () => {
    assert.equal(discountPercentForBill(400), 0);
    assert.equal(discountPercentForBill(450), 20);
    assert.equal(discountPercentForBill(3000), 20);
    assert.equal(discountPercentForBill(25000, "PA"), 20);
    assert.equal(discountPercentForBill(25000, "CE"), 32);
    assert.equal(discountPercentForBill(10000), 30);
    assert.equal(discountPercentForBill(20000), 32);
  });

  it("limita Conecta e Joa a 20% e deixa a Altis cobrir a tabela inteira", () => {
    assert.equal(partnerNominalDiscount("Conecta Energia", 25000), 20);
    assert.equal(partnerNominalDiscount("Joa Energia", 2000), 20);
    assert.equal(partnerNominalDiscount("Altis Energia", 25000), 32);
  });

  it("estima a economia com o desconto da faixa e anual = 12 x mensal", () => {
    const s = estimateSavings(14000);
    assert.equal(s.discountPercent, 30);
    assert.equal(s.annual, Math.round(s.monthly * 12 * 100) / 100);
  });
});

describe("Bahia: conta mínima de 1.000 kWh", () => {
  it("só dá desconto a partir de 1.000 kWh × tarifa da Bahia", () => {
    assert.equal(minBillForState("BA"), 1175);
    assert.equal(minBillForState("PE"), 450);
    assert.equal(discountPercentForBill(1000, "BA"), 0);
    assert.equal(discountPercentForBill(1175, "BA"), 20);
    assert.equal(discountPercentForBill(15000, "BA"), 30);
    assert.equal(discountPercentForBill(1000, "PE"), 20);
  });
});
