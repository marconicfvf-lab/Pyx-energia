import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  discountPercentForBill,
  formatCurrency,
  MIN_BILL,
  minBillForState,
  parseBillInput,
  quoteSavings,
} from "./pricing.ts";

const brl = (value: number) => formatCurrency(value).replace(/ /g, " ");

describe("tabela de desconto pelo valor da conta", () => {
  it("20% de R$ 450 a R$ 10 mil, 30% até R$ 20 mil e 32% acima", () => {
    assert.equal(discountPercentForBill(449), 0);
    assert.equal(discountPercentForBill(MIN_BILL), 20);
    assert.equal(discountPercentForBill(3000), 20);
    assert.equal(discountPercentForBill(9999), 20);
    assert.equal(discountPercentForBill(10000), 30);
    assert.equal(discountPercentForBill(19999), 30);
    assert.equal(discountPercentForBill(20000), 32);
    assert.equal(discountPercentForBill(80000), 32);
  });

  it("30% e 32% só onde há Altis (PE, CE e BA); estados só com Joá ficam em 20%", () => {
    for (const uf of ["PE", "CE", "BA"]) assert.equal(discountPercentForBill(25000, uf), 32);
    for (const uf of ["AL", "PA", "PI", "RN"]) {
      assert.equal(discountPercentForBill(25000, uf), 20);
      assert.equal(discountPercentForBill(400, uf), 0);
    }
  });

  it("usa a tarifa do estado na taxa mínima", () => {
    const pa = quoteSavings(2000, "trifasica", "PA");
    const ce = quoteSavings(2000, "trifasica", "CE");
    assert.equal(pa.tariff, 1.3701);
    assert.ok(pa.minimumCharge > ce.minimumCharge);
  });

  it("mantém os impostos na base e o anual igual a 12 vezes o mensal", () => {
    const quote = quoteSavings(parseBillInput("14000"));
    assert.equal(quote.discountPercent, 30);
    assert.equal(brl(quote.compensatedEnergy), "R$ 12.772");
    assert.equal(quote.monthly, quote.compensatedEnergy * 0.3);
    for (const bill of [500, 2500, 5000, 14000, 20000]) {
      const q = quoteSavings(bill);
      assert.equal(q.annual, q.monthly * 12);
      assert.equal(q.discountPercent, discountPercentForBill(bill));
    }
  });

  it("aceita digitação parcial e milhar no padrão brasileiro", () => {
    assert.deepEqual(["1", "14", "140", "1400", "14000"].map(parseBillInput), [1, 14, 140, 1400, 14000]);
    assert.equal(parseBillInput("14.000"), 14000);
    assert.equal(parseBillInput("R$ 2.500"), 2500);
    assert.equal(parseBillInput(""), 0);
    assert.equal(parseBillInput("999999999"), 1_000_000);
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
