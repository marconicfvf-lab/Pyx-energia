import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { compensatedEnergyValue, discountPercentForBill, estimateSavings, partnerNominalDiscount, retainedIcms } from "./pricing.ts";

describe("desconto pelo valor da conta", () => {
  it("segue a tabela 20/30/32 em kWh/mês e zera abaixo da conta mínima", () => {
    assert.equal(discountPercentForBill(400), 0);
    assert.equal(discountPercentForBill(450), 15);
    assert.equal(discountPercentForBill(3000), 20);
    assert.equal(discountPercentForBill(25000, "PA"), 20);
    // Piauí em espera: nem desconto, nem economia
    assert.equal(discountPercentForBill(25000, "PI"), 0);
    assert.equal(estimateSavings(25000, "PI").monthly, 0);
    assert.equal(discountPercentForBill(25000, "CE"), 32);
    // sem kWh, estima pela tarifa (R$ 1,0821/kWh): 10.000 kWh ≈ R$ 10.821; 20.000 kWh ≈ R$ 21.642
    assert.equal(discountPercentForBill(10000), 20);
    assert.equal(discountPercentForBill(10900), 30);
    assert.equal(discountPercentForBill(22000), 32);
    // com o kWh da fatura, vale o kWh
    assert.equal(discountPercentForBill(9000, "PE", 10000), 30);
    assert.equal(discountPercentForBill(15000, "BA", 20000), 32);
    // Bahia: abaixo de 1.000 kWh/mês não há oferta
    assert.equal(discountPercentForBill(900, "BA"), 0);
    assert.equal(discountPercentForBill(1000, "BA", 999), 0);
    assert.equal(discountPercentForBill(1300, "BA", 1000), 20);
  });

  it("Goiás de volta: 20% a partir de R$ 450, sem 30%/32%, inclusive no contrato", () => {
    assert.equal(discountPercentForBill(449, "GO"), 0);
    assert.equal(discountPercentForBill(450, "GO"), 20);
    assert.equal(discountPercentForBill(9000, "GO", 9999), 20);
    assert.equal(discountPercentForBill(30000, "GO", 25000), 20);
    assert.equal(partnerNominalDiscount("Joa Energia", 2000, "GO"), 20);
    assert.equal(estimateSavings(2000, "GO").discountPercent, 20);
  });

  it("limita a Conecta a 20%, a Joa a 15% (20% a partir de 10.000 kWh) e deixa a Altis cobrir a tabela inteira", () => {
    assert.equal(partnerNominalDiscount("Conecta Energia", 25000), 20);
    assert.equal(partnerNominalDiscount("Joa Energia", 2000), 15);
    assert.equal(partnerNominalDiscount("Joa Energia", 25000, "AL"), 20);
    assert.equal(partnerNominalDiscount("Altis Energia", 25000), 32);
  });

  it("estima a economia com o desconto da faixa e anual = 12 x mensal", () => {
    const s = estimateSavings(14000);
    assert.equal(s.discountPercent, 30);
    assert.equal(s.annual, Math.round(s.monthly * 12 * 100) / 100);
  });
  it("ICMS da energia compensada fica com o cliente na Altis e na Joa, não na Conecta", () => {
    // Conecta (PE abaixo de 1.000 kWh): desconto cheio
    assert.equal(retainedIcms(636, "PE"), 0);
    assert.equal(estimateSavings(636, "PE").monthly, 71.73);
    // Joa (AL) e Altis (PE a partir de 1.000 kWh): 20,5% ficam fora da base do desconto
    for (const [bill, state, percent] of [[1000, "AL", 15], [3000, "PE", 20], [15000, "PE", 30]] as const) {
      const energy = compensatedEnergyValue(bill, state);
      assert.ok(Math.abs(retainedIcms(bill, state) - energy * 0.205) < 1e-9);
      const expected = Math.round(energy * 0.795 * (percent / 100) * 100) / 100;
      assert.equal(estimateSavings(bill, state).monthly, expected);
    }
  });

  it("usa a taxa mínima da ligação lida na fatura", () => {
    assert.equal(estimateSavings(636, "PE").monthly, 71.73);
    assert.equal(estimateSavings(636, "PE", 100).monthly, 71.73);
    assert.equal(estimateSavings(636, "PE", 30).monthly, 82.96);
  });

  it("Ceará: 25% de 5.000 a 10.000 kWh/mês; PE e BA seguem em 20% nessa faixa", () => {
    assert.equal(discountPercentForBill(7000, "CE", 4999), 20);
    assert.equal(discountPercentForBill(7000, "CE", 5000), 25);
    assert.equal(discountPercentForBill(7000, "CE", 9999), 25);
    assert.equal(discountPercentForBill(12000, "CE", 10000), 30);
    assert.equal(discountPercentForBill(7000, "PE", 7000), 20);
    assert.equal(discountPercentForBill(7000, "BA", 7000), 20);
    assert.equal(discountPercentForBill(7000, "RN", 7000), 15);
    assert.equal(discountPercentForBill(9999, "PA", 9999), 15);
    assert.equal(discountPercentForBill(9999, "PA", 10000), 20);
    for (const uf of ["PE", "CE", null]) assert.equal(discountPercentForBill(900, uf, 999), 15);
    assert.equal(discountPercentForBill(1000, "PE", 1000), 20);
    assert.equal(discountPercentForBill(950, "CE", 1000), 20);
  });
});
