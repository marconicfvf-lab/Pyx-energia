import assert from "node:assert/strict";
import test from "node:test";
import {
  annualAverage,
  averageAnswer,
  averageQuestion,
  mergeReadings,
  parseBillReading,
  parseMonth,
  pendingAverage,
} from "./billHistory.ts";

const m = (month: number, year: number) => year * 12 + month;

test("lê o mês nos dois formatos e recusa o resto", () => {
  assert.equal(parseMonth("10/2026"), m(10, 2026));
  assert.equal(parseMonth("3/26"), m(3, 2026));
  assert.equal(parseMonth("13/2026"), undefined);
  assert.equal(parseMonth("outubro"), undefined);
});

test("só fica o que o modelo leu como número e mês de verdade", () => {
  const reading = parseBillReading(JSON.stringify({
    total: 8546.32,
    mes: "09/2026",
    consumoKwh: 7419,
    historico: [{ mes: "08/2026", kwh: 7100 }, { mes: "xx", kwh: 10 }, { mes: "07/2026" }, { mes: "06/2026", kwh: -5 }],
    grupoA: false,
  }));
  assert.deepEqual(reading, { total: 8546.32, month: m(9, 2026), currentKwh: 7419, history: [{ month: m(8, 2026), kwh: 7100 }] });
  assert.equal(parseBillReading("não é json"), undefined);
});

test("lista de faturas em reais (tela do app): média direta dos meses", () => {
  const history = [3331.46, 3580.14, 3570.88, 2805.11, 3000, 3100].map((reais, i) => ({ month: m(10 - i, 2026), reais }));
  assert.deepEqual(annualAverage({ history }), { value: 3231, months: 6 });
});

test("histórico em kWh: média de kWh pelo preço do kWh da conta do mês", () => {
  const kwh = [7419, 7100, 6900, 7300, 7000, 6800, 7200, 7500, 7600, 7700, 7400, 7300];
  const history = kwh.map((value, i) => ({ month: m(9 - i <= 0 ? 9 - i + 12 : 9 - i, 9 - i <= 0 ? 2025 : 2026), kwh: value }));
  const average = annualAverage({ total: 8546.32, month: m(9, 2026), currentKwh: 7419, history });
  assert.equal(average?.months, 12);
  // média de 7.268 kWh a R$ 1,1519 por kWh
  assert.equal(average?.value, Math.round((kwh.reduce((a, b) => a + b) / 12) * (8546.32 / 7419)));
});

test("usa só os 12 meses mais recentes", () => {
  const history = Array.from({ length: 18 }, (_, i) => ({ month: m(1, 2026) - i, reais: i < 12 ? 1000 : 9000 }));
  assert.deepEqual(annualAverage({ history }), { value: 1000, months: 12 });
});

test("sem histórico suficiente não inventa média", () => {
  assert.equal(annualAverage({ total: 8546, month: m(9, 2026), currentKwh: 7419, history: [] }), undefined);
  const five = Array.from({ length: 4 }, (_, i) => ({ month: m(8, 2026) - i, kwh: 7000 }));
  assert.equal(annualAverage({ total: 8546, month: m(9, 2026), currentKwh: 7419, history: five }), undefined);
  // kWh sem o total e o consumo do mês não vira reais
  const kwhOnly = Array.from({ length: 12 }, (_, i) => ({ month: m(8, 2026) - i, kwh: 7000 }));
  assert.equal(annualAverage({ history: kwhOnly }), undefined);
});

test("junta a frente da conta com a foto do histórico", () => {
  const front = { total: 8546.32, month: m(9, 2026), currentKwh: 7419, history: [] };
  const back = { history: Array.from({ length: 12 }, (_, i) => ({ month: m(9, 2026) - i, kwh: 7419 })) };
  const merged = mergeReadings([front, back]);
  assert.equal(merged.total, 8546.32);
  assert.equal(merged.history.length, 12);
  assert.deepEqual(annualAverage(merged), { value: 8546, months: 12 });
  assert.equal(mergeReadings([front, { history: [], groupA: true }]).groupA, true);
});

test("pergunta a média, guarda a marca e entende a resposta", () => {
  const q = averageQuestion({ value: 6120, months: 12 });
  assert.match(q.sent, /12 meses/);
  assert.match(q.sent, /6\.120/);
  assert.deepEqual(pendingAverage([{ role: "agente", text: q.stored }]), { value: 6120, months: 12 });
  assert.equal(pendingAverage([{ role: "agente", text: q.stored }, { role: "lead", text: "?" }, { role: "agente", text: "1 ano." }]), undefined);
  for (const yes of ["sim", "Pode", "pode sim", "ok", "isso", "Tá certo", "confirmo"]) assert.equal(averageAnswer(yes), "yes", yes);
  for (const no of ["não", "Nao, é mais", "não confere"]) assert.equal(averageAnswer(no), "no", no);
  for (const other of ["qual o prazo?", "simples", "acho que é 7 mil", "pode ser menos?"]) assert.equal(averageAnswer(other), undefined, other);
});
