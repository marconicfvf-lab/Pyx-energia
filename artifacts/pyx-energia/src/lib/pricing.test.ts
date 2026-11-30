import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  discountPercentForYears,
  formatCurrency,
  parseBillInput,
  quoteSavings,
} from "./pricing.ts";

const brl = (value: number) => formatCurrency(value).replace(/\u00a0/g, " ");

describe("simulator quote", () => {
  it("prices by contract years: 25% at 1 year up to 40% above 3 years", () => {
    assert.equal(discountPercentForYears(1), 25);
    assert.equal(discountPercentForYears(2), 30);
    assert.equal(discountPercentForYears(3), 35);
    assert.equal(discountPercentForYears(4), 40);
    assert.equal(discountPercentForYears(5), 40);
    assert.equal(discountPercentForYears(0), 25);
  });

  it("keeps taxes in the base and monthly/annual in lockstep", () => {
    const quote1y = quoteSavings(parseBillInput("14000"));
    assert.equal(quote1y.discountPercent, 25);
    assert.equal(brl(quote1y.compensatedEnergy), "R$ 12.772");
    assert.equal(brl(quote1y.monthly), "R$ 3.193");
    assert.equal(brl(quote1y.annual), "R$ 38.315");
    assert.equal(quote1y.annual, quote1y.monthly * 12);

    const quote4y = quoteSavings(parseBillInput("14000"), "trifasica", 4);
    assert.equal(quote4y.discountPercent, 40);
    assert.equal(brl(quote4y.monthly), "R$ 5.109");
    assert.equal(brl(quote4y.annual), "R$ 61.305");

    for (const bill of [500, 2500, 14000, 20000]) {
      const quote = quoteSavings(bill);
      assert.equal(quote.annual, quote.monthly * 12);
      assert.equal(quote.discountPercent, 25);
    }
    assert.equal(brl(quoteSavings(500).monthly), "R$ 88");
    assert.equal(brl(quoteSavings(500).annual), "R$ 1.055");
    assert.equal(brl(quoteSavings(2500).monthly), "R$ 548");
    assert.equal(brl(quoteSavings(2500).annual), "R$ 6.575");
    assert.equal(brl(quoteSavings(20000).monthly), "R$ 4.573");
    assert.equal(brl(quoteSavings(20000).annual), "R$ 54.875");
  });

  it("parses intermediate keystrokes and pt-BR thousands without leaving a stale bill", () => {
    const typed = ["1", "14", "140", "1400", "14000"];
    const quotes = typed.map((raw) => quoteSavings(parseBillInput(raw)));
    assert.deepEqual(
      typed.map((raw) => parseBillInput(raw)),
      [1, 14, 140, 1400, 14000],
    );
    for (const quote of quotes) assert.equal(quote.annual, quote.monthly * 12);
    assert.equal(brl(quotes[4].monthly), "R$ 3.193");
    assert.equal(parseBillInput("14.000"), 14000);
    assert.equal(parseBillInput("R$ 2.500"), 2500);
    assert.equal(parseBillInput(""), 0);
    assert.equal(parseBillInput("999999999"), 1_000_000);
  });
});
