import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { effectiveDiscountPercent, estimateSavings } from "./pricing.ts";

describe("desconto por estado", () => {
  it("mantém os planos 20/25 menos ICMS nos estados atendidos só pela Joa", () => {
    assert.equal(effectiveDiscountPercent(1, "AL"), 4.5);
    assert.equal(effectiveDiscountPercent(4, "AL"), 4.5);
    assert.equal(effectiveDiscountPercent(1, "PI"), 7);
    assert.equal(effectiveDiscountPercent(0, "GO", false), 1);
  });

  it("cota Sergipe como qualquer estado sem usina parceira, sem os planos 20/25", () => {
    assert.equal(effectiveDiscountPercent(1, "SE"), 4.5);
    assert.equal(effectiveDiscountPercent(4, "SE"), 19.5);
    assert.deepEqual(estimateSavings(14000, 4, "SE"), {
      discountPercent: 19.5,
      monthly: 2490.5,
      annual: 29886,
    });
  });
});
