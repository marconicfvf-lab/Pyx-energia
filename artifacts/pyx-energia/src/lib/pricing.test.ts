import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  contractYearsOnStateChange,
  discountPercentForYears,
  effectiveDiscountPercent,
  formatCurrency,
  initialContractYears,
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
    assert.equal(quote1y.discountPercent, 4.5);
    assert.equal(brl(quote1y.compensatedEnergy), "R$ 12.772");
    assert.equal(brl(quote1y.monthly), "R$ 575");
    assert.equal(brl(quote1y.annual), "R$ 6.897");
    assert.equal(quote1y.annual, quote1y.monthly * 12);

    const quote4y = quoteSavings(parseBillInput("14000"), "trifasica", 4);
    assert.equal(quote4y.discountPercent, 19.5);
    assert.equal(brl(quote4y.monthly), "R$ 2.490");
    assert.equal(brl(quote4y.annual), "R$ 29.886");

    for (const bill of [500, 2500, 14000, 20000]) {
      const quote = quoteSavings(bill);
      assert.equal(quote.annual, quote.monthly * 12);
      assert.equal(quote.discountPercent, 4.5);
    }
    assert.equal(brl(quoteSavings(500).monthly), "R$ 16");
    assert.equal(brl(quoteSavings(500).annual), "R$ 190");
    assert.equal(brl(quoteSavings(2500).monthly), "R$ 99");
    assert.equal(brl(quoteSavings(2500).annual), "R$ 1.184");
    assert.equal(brl(quoteSavings(20000).monthly), "R$ 823");
    assert.equal(brl(quoteSavings(20000).annual), "R$ 9.878");
  });

  it("quotes Sergipe like any state without a partner plant, not with the 20/25 plans", () => {
    assert.equal(effectiveDiscountPercent(1, "SE"), 4.5);
    assert.equal(effectiveDiscountPercent(4, "SE"), 19.5);
    assert.equal(brl(quoteSavings(14000, "trifasica", 4, "SE").monthly), "R$ 2.490");
  });

  it("parses intermediate keystrokes and pt-BR thousands without leaving a stale bill", () => {
    const typed = ["1", "14", "140", "1400", "14000"];
    const quotes = typed.map((raw) => quoteSavings(parseBillInput(raw)));
    assert.deepEqual(
      typed.map((raw) => parseBillInput(raw)),
      [1, 14, 140, 1400, 14000],
    );
    for (const quote of quotes) assert.equal(quote.annual, quote.monthly * 12);
    assert.equal(brl(quotes[4].monthly), "R$ 575");
    assert.equal(parseBillInput("14.000"), 14000);
    assert.equal(parseBillInput("R$ 2.500"), 2500);
    assert.equal(parseBillInput(""), 0);
    assert.equal(parseBillInput("999999999"), 1_000_000);
  });
});

describe("escolha inicial do plano no simulador", () => {
  it("o simulador abre sem fidelidade (20%) nos estados de plano com/sem fidelidade", () => {
    assert.equal(initialContractYears("PE"), 0);
    assert.equal(initialContractYears("AL"), 0);
    assert.equal(effectiveDiscountPercent(initialContractYears("PE"), "PE", false), 20);
  });

  it("nos estados de tabela por prazo o simulador abre em 1 ano (não existe sem fidelidade)", () => {
    assert.equal(initialContractYears("BA"), 1);
    assert.equal(initialContractYears("CE"), 1);
  });

  it("trocar para um estado com/sem fidelidade vindo da tabela por prazo volta para sem fidelidade", () => {
    assert.equal(contractYearsOnStateChange("BA", "PE", 3), 0);
    assert.equal(contractYearsOnStateChange("CE", "AL", 1), 0);
  });

  it("trocar entre estados com/sem fidelidade mantém a escolha da pessoa", () => {
    assert.equal(contractYearsOnStateChange("PE", "AL", 1), 1);
    assert.equal(contractYearsOnStateChange("PE", "PA", 0), 0);
  });

  it("trocar para a tabela por prazo nunca fica em zero", () => {
    assert.equal(contractYearsOnStateChange("PE", "BA", 0), 1);
    assert.equal(contractYearsOnStateChange("PE", "BA", 1), 1);
    assert.equal(contractYearsOnStateChange("BA", "CE", 3), 3);
  });
});
