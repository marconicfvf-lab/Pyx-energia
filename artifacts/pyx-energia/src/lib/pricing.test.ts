import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  discountPercentForBill,
  formatCurrency,
  MIN_BILL,
  parseBillInput,
  quoteSavings,
} from "./pricing.ts";

const brl = (value: number) => formatCurrency(value).replace(/ /g, " ");

describe("tabela de desconto pelo valor da conta", () => {
  it("20% de R$ 450 a R$ 3 mil, 25% até R$ 10 mil, 30% até R$ 20 mil e 35% acima", () => {
    assert.equal(discountPercentForBill(449), 0);
    assert.equal(discountPercentForBill(MIN_BILL), 20);
    assert.equal(discountPercentForBill(2999), 20);
    assert.equal(discountPercentForBill(3000), 25);
    assert.equal(discountPercentForBill(9999), 25);
    assert.equal(discountPercentForBill(10000), 30);
    assert.equal(discountPercentForBill(19999), 30);
    assert.equal(discountPercentForBill(20000), 35);
    assert.equal(discountPercentForBill(80000), 35);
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
