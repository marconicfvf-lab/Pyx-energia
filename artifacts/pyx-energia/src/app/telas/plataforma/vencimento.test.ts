import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { data } from "../../lib/formato.ts";
import { diaDoVencimento, lerDataDigitada, situacaoDoVencimento, vencimentoDoDia } from "./vencimento.ts";

describe("lerDataDigitada", () => {
  it("aceita dd/mm/aaaa e aaaa-mm-dd (o que o campo de data entrega)", () => {
    assert.deepEqual(lerDataDigitada("31/12/2026"), { dia: "2026-12-31" });
    assert.deepEqual(lerDataDigitada("2026-12-31"), { dia: "2026-12-31" });
    assert.deepEqual(lerDataDigitada("  05/01/2027 "), { dia: "2027-01-05" });
  });

  it("recusa data que não existe no calendário", () => {
    assert.ok("erro" in lerDataDigitada("31/02/2027"));
    assert.ok("erro" in lerDataDigitada("2027-13-01"));
    assert.ok("erro" in lerDataDigitada("29/02/2027"));
    assert.deepEqual(lerDataDigitada("29/02/2028"), { dia: "2028-02-29" });
  });

  it("recusa texto solto, data pela metade e ano absurdo", () => {
    assert.ok("erro" in lerDataDigitada("amanhã"));
    assert.ok("erro" in lerDataDigitada("31/12"));
    assert.ok("erro" in lerDataDigitada("31/12/26"));
    assert.ok("erro" in lerDataDigitada("01/01/1999"));
    assert.ok("erro" in lerDataDigitada("01/01/2101"));
  });

  it("campo vazio é um erro (para tirar o vencimento há um botão próprio)", () => {
    assert.ok("erro" in lerDataDigitada(""));
    assert.ok("erro" in lerDataDigitada("   "));
  });
});

describe("vencimentoDoDia (fuso de Recife)", () => {
  it("o vencimento é o fim do dia escolhido, em Recife", () => {
    assert.equal(vencimentoDoDia("2026-12-31"), "2027-01-01T02:59:59.000Z");
  });

  it("a data escolhida não vira o dia anterior nem o seguinte quando exibida em Recife", () => {
    for (const dia of ["2026-12-31", "2027-01-01", "2026-06-15", "2028-02-29"]) {
      const [a, m, d] = dia.split("-");
      assert.equal(data(vencimentoDoDia(dia)), `${d}/${m}/${a}`);
    }
  });

  it("ler a data do ISO devolve o mesmo dia", () => {
    for (const dia of ["2026-12-31", "2027-01-01", "2026-03-01"]) {
      assert.equal(diaDoVencimento(vencimentoDoDia(dia)), dia);
    }
  });

  it("o ISO começa como o servidor exige (AAAA-MM-DDTHH:MM)", () => {
    assert.match(vencimentoDoDia("2026-12-31"), /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/);
  });

  it("diaDoVencimento lê um instante qualquer no dia de Recife, não no de Greenwich", () => {
    // 01:00 UTC de 1º/01 ainda é 31/12 em Recife.
    assert.equal(diaDoVencimento("2027-01-01T01:00:00.000Z"), "2026-12-31");
    assert.equal(diaDoVencimento("2027-01-01T03:00:00.000Z"), "2027-01-01");
  });
});

describe("situacaoDoVencimento", () => {
  const agora = new Date("2026-12-02T15:00:00.000Z");

  it("sem vencimento", () => {
    const s = situacaoDoVencimento(null, agora);
    assert.equal(s.tipo, "sem");
    assert.equal(s.texto, "Sem vencimento");
    assert.equal(s.tom, "neutro");
  });

  it("em dia, longe do fim", () => {
    const s = situacaoDoVencimento(vencimentoDoDia("2027-03-10"), agora);
    assert.equal(s.tipo, "em_dia");
    assert.equal(s.texto, "Vence em 10/03/2027");
    assert.equal(s.tom, "verde");
  });

  it("vence em até 7 dias: atenção", () => {
    const s = situacaoDoVencimento(vencimentoDoDia("2026-12-08"), agora);
    assert.equal(s.tipo, "em_breve");
    assert.equal(s.tom, "ambar");
  });

  it("vence hoje ainda é em breve; amanhã de manhã já é vencida", () => {
    const hoje = vencimentoDoDia("2026-12-02");
    assert.equal(situacaoDoVencimento(hoje, agora).tipo, "em_breve");
    assert.equal(situacaoDoVencimento(hoje, new Date("2026-12-03T03:00:01.000Z")).tipo, "vencida");
  });

  it("vencida: só leitura, em vermelho", () => {
    const s = situacaoDoVencimento(vencimentoDoDia("2026-11-30"), agora);
    assert.equal(s.tipo, "vencida");
    assert.equal(s.texto, "Venceu em 30/11/2026 · só leitura");
    assert.equal(s.tom, "vermelho");
  });
});
