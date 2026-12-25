import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { monthlySummaryExample } from "./monthly-summary.ts";
import { quoteSavings } from "./pricing.ts";

describe("exemplo do resumo mensal", () => {
  const summary = monthlySummaryExample();

  it("fecha a conta: distribuidora + PYX + economia = conta sem a PYX", () => {
    assert.equal(summary.total, summary.distributor + summary.pyx);
    assert.equal(summary.total + summary.saved, summary.bill);
    assert.equal(summary.accumulated, summary.saved * summary.months);
  });

  it("usa a mesma economia do simulador", () => {
    assert.equal(summary.saved, Math.round(quoteSavings(summary.bill, "trifasica", "PE").monthly));
  });
});
