import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  discountPercentForBill,
  MIN_BILL,
  minBillForState,
  parseBillInput,
  quoteSavings,
} from "./pricing.ts";

describe("tabela de desconto pelo valor da conta", () => {
  it("20% até 10.000 kWh/mês, 30% até 20.000 kWh/mês e 32% acima (faixas em kWh)", () => {
    assert.equal(discountPercentForBill(449), 0);
    assert.equal(discountPercentForBill(MIN_BILL), 15);
    assert.equal(discountPercentForBill(3000), 20);
    // sem kWh informado, estima pela tarifa (R$ 1,0821/kWh): 10.000 kWh ≈ R$ 10.821
    assert.equal(discountPercentForBill(10000), 20);
    assert.equal(discountPercentForBill(10900), 30);
    assert.equal(discountPercentForBill(21000), 30);
    assert.equal(discountPercentForBill(22000), 32);
    // com o kWh da fatura, vale o kWh
    assert.equal(discountPercentForBill(9000, "PE", 9999), 20);
    assert.equal(discountPercentForBill(9000, "PE", 10000), 30);
    assert.equal(discountPercentForBill(15000, "PE", 20000), 32);
  });

  it("Piauí em espera: sem desconto nem economia em qualquer conta", () => {
    for (const bill of [450, 3000, 25000]) {
      assert.equal(discountPercentForBill(bill, "PI"), 0);
      assert.equal(quoteSavings(bill, undefined, "PI").monthly, 0);
    }
    assert.equal(discountPercentForBill(9999, "PI", 10000), 0);
  });

  it("30% e 32% só onde há Altis (PE, CE e BA); estados só com Joá ficam em 15%", () => {
    for (const uf of ["PE", "CE", "BA"]) assert.equal(discountPercentForBill(25000, uf), 32);
    for (const uf of ["AL", "PA", "RN"]) {
      assert.equal(discountPercentForBill(25000, uf), 20);
      assert.equal(discountPercentForBill(400, uf), 0);
    }
  });

  it("Goiás de volta: 20% a partir de R$ 450, sem 30%/32% em consumo alto", () => {
    assert.equal(minBillForState("GO"), MIN_BILL);
    assert.equal(discountPercentForBill(449, "GO"), 0);
    assert.equal(discountPercentForBill(450, "GO"), 20);
    assert.equal(discountPercentForBill(2000, "GO", 999), 20);
    assert.equal(discountPercentForBill(9000, "GO", 9999), 20);
    assert.equal(discountPercentForBill(15000, "GO", 15000), 20);
    assert.equal(discountPercentForBill(30000, "GO", 25000), 20);
    const q = quoteSavings(2000, "trifasica", "GO");
    assert.equal(q.tariff, 1.23);
    assert.equal(q.discountPercent, 20);
    assert.ok(q.monthly > 0);
  });

  it("usa a tarifa do estado na taxa mínima", () => {
    const pa = quoteSavings(2000, "trifasica", "PA");
    const ce = quoteSavings(2000, "trifasica", "CE");
    assert.equal(pa.tariff, 1.3701);
    assert.ok(pa.minimumCharge > ce.minimumCharge);
  });

  it("deixa o ICMS fora do desconto na Altis e na Joa, não na Conecta, e o anual igual a 12 vezes o mensal", () => {
    const quote = quoteSavings(parseBillInput("14000"), undefined, "CE");
    assert.equal(quote.discountPercent, 30);
    assert.equal(quote.retainedIcms, quote.compensatedEnergy * 0.2);
    assert.equal(quote.monthly, (quote.compensatedEnergy - quote.retainedIcms) * 0.3);
    // Conecta: PE abaixo de 1.000 kWh/mês
    assert.equal(quoteSavings(636, undefined, "PE").retainedIcms, 0);
    assert.equal(quoteSavings(636, undefined, "PE").monthly.toFixed(2), "71.73");
    // Altis em PE; Joa em todos os outros estados, inclusive no Ceará
    for (const bill of [1069, 3000, 15000]) assert.ok(quoteSavings(bill, undefined, "PE").retainedIcms > 0);
    assert.equal(quoteSavings(1068, undefined, "PE").retainedIcms, 0);
    for (const uf of ["AL", "CE", "PA", "RN"]) assert.ok(quoteSavings(1000, undefined, uf).retainedIcms > 0);
    for (const bill of [500, 2500, 5000, 14000, 20000]) {
      const q = quoteSavings(bill);
      assert.equal(q.annual, q.monthly * 12);
      assert.equal(q.discountPercent, discountPercentForBill(bill));
    }
  });

  it("conta mínima: R$ 450 em geral; na Bahia, 1.000 kWh/mês pela tarifa da Coelba", () => {
    assert.equal(minBillForState("PE"), MIN_BILL);
    assert.equal(minBillForState("BA"), 1175);
    assert.equal(discountPercentForBill(1100, "BA"), 0);
    assert.equal(discountPercentForBill(1200, "BA"), 20);
  });

  it("aceita digitação parcial e milhar no padrão brasileiro", () => {
    assert.deepEqual(["1", "14", "140", "1400", "14000"].map(parseBillInput), [1, 14, 140, 1400, 14000]);
    assert.equal(parseBillInput("14.000"), 14000);
    assert.equal(parseBillInput("R$ 2.500"), 2500);
    assert.equal(parseBillInput(""), 0);
    assert.equal(parseBillInput("999999999"), 1_000_000);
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
    // abaixo de 1.000 kWh/mês o Ceará fica com a Joá
    for (const uf of ["PE", "CE", null]) assert.equal(discountPercentForBill(900, uf, 999), 15);
    assert.equal(discountPercentForBill(1000, "PE", 1000), 20);
    assert.equal(discountPercentForBill(950, "CE", 1000), 20);
  });
});
