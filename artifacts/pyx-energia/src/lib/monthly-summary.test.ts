import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { monthlySummaryExample } from "./monthly-summary.ts";
import { ALTIS_MIN_KWH, discountPercentForBill, estimatedKwh, quoteSavings } from "./pricing.ts";

describe("exemplo do resumo mensal", () => {
  const summary = monthlySummaryExample();

  it("fecha a conta: distribuidora + PYX + economia = conta sem a PYX", () => {
    assert.equal(summary.total, summary.distributor + summary.pyx);
    assert.equal(summary.total + summary.saved, summary.bill);
    assert.equal(summary.accumulated, summary.saved * summary.months);
  });

  it("mostra uma conta que a PYX divulga: 1.000 kWh/mês ou mais, com 20%", () => {
    assert.ok(estimatedKwh(summary.bill, "PE") >= ALTIS_MIN_KWH);
    assert.equal(discountPercentForBill(summary.bill, "PE"), 20);
  });

  it("deixa a parte da PYX em 80% do que recebe desconto", () => {
    assert.ok(Math.abs(summary.pyx - summary.saved * 4) <= 4);
  });

  it("usa a mesma economia do simulador", () => {
    assert.equal(summary.saved, Math.round(quoteSavings(summary.bill, "trifasica", "PE").monthly));
  });
});
