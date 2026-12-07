import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { partnersForState } from "./partners.ts";

describe("usina por estado e valor da conta", () => {
  it("PE e CE: Altis a partir de 10.000 kWh/mês, Conecta ou Joa abaixo", () => {
    assert.deepEqual(partnersForState("PE", 15000), ["Altis Energia"]);
    assert.deepEqual(partnersForState("PE", 3000), ["Conecta Energia"]);
    assert.deepEqual(partnersForState("CE", 25000), ["Altis Energia"]);
    assert.deepEqual(partnersForState("CE", 2000), ["Joa Energia"]);
    // Ceará: a Altis pega a partir de 5.000 kWh/mês (07/12/2026); PE continua em 10.000
    assert.deepEqual(partnersForState("CE", 7000, 7000), ["Altis Energia"]);
    assert.deepEqual(partnersForState("CE", 5000, 4999), ["Joa Energia"]);
    assert.deepEqual(partnersForState("PE", 7000, 7000), ["Conecta Energia"]);
  });
  it("PE com kWh informado decide pelo kWh", () => {
    assert.deepEqual(partnersForState("PE", 9000, 10000), ["Altis Energia"]);
    assert.deepEqual(partnersForState("PE", 11000, 9000), ["Conecta Energia"]);
  });
  it("BA só Altis (a Joa não atende a Bahia); AL, PA, PI e RN só Joa", () => {
    assert.deepEqual(partnersForState("BA", 2000), ["Altis Energia"]);
    assert.deepEqual(partnersForState("BA", 900), ["Altis Energia"]);
    assert.deepEqual(partnersForState("BA", 30000), ["Altis Energia"]);
    for (const uf of ["AL", "PA", "PI", "RN"]) assert.deepEqual(partnersForState(uf, 30000), ["Joa Energia"]);
  });
});
