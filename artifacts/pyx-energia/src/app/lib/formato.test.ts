import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  capacidadeKwp,
  data,
  dataHora,
  dinheiro,
  energiaKwhMes,
  haQuantoTempo,
  horaDoDia,
  percentual,
  telefone,
} from "./formato.ts";

// O Intl separa "R$" do número com espaço não separável (não quebra a linha entre os dois).
const comEspaco = (texto: string) => texto.replace(/ /g, " ");

describe("dinheiro", () => {
  it("R$ 1.234,50", () => {
    assert.equal(comEspaco(dinheiro(1234.5)), "R$ 1.234,50");
  });

  it("zero e negativos", () => {
    assert.equal(comEspaco(dinheiro(0)), "R$ 0,00");
    assert.equal(comEspaco(dinheiro(-12.3)), "-R$ 12,30");
  });

  it("R$ e número nunca se separam na quebra de linha", () => {
    assert.ok(dinheiro(10).includes(" "));
  });
});

describe("percentual", () => {
  it("vírgula decimal", () => {
    assert.equal(percentual(10.5), "10,5%");
    assert.equal(percentual(10), "10%");
    assert.equal(percentual(33.333), "33,3%");
  });

  it("com duas casas, quando o valor as tem (margem e piso são guardados com centésimos)", () => {
    assert.equal(percentual(12.25, 2), "12,25%");
    assert.equal(percentual(30.5, 2), "30,5%");
    assert.equal(percentual(30, 2), "30%");
  });
});

describe("capacidadeKwp e energiaKwhMes", () => {
  it("milhar com ponto, decimal com vírgula e a unidade", () => {
    assert.equal(capacidadeKwp(1250.5), "1.250,5 kWp");
    assert.equal(capacidadeKwp(2500), "2.500 kWp");
    assert.equal(capacidadeKwp(0.01), "0,01 kWp");
    assert.equal(energiaKwhMes(18000), "18.000 kWh/mês");
    assert.equal(energiaKwhMes(380000.25), "380.000,25 kWh/mês");
    assert.equal(energiaKwhMes(0), "0 kWh/mês");
  });
});

describe("data e dataHora no fuso de Recife", () => {
  it("03:00 UTC ainda é 02/12 em Recife", () => {
    assert.equal(data("2026-12-02T03:00:00Z"), "02/12/2026");
  });

  it("02:59 UTC é 01/12 em Recife", () => {
    assert.equal(data("2026-12-02T02:59:00Z"), "01/12/2026");
  });

  it("aceita Date", () => {
    assert.equal(data(new Date("2026-12-02T15:00:00Z")), "02/12/2026");
  });

  it("dataHora com hora local", () => {
    assert.equal(dataHora("2026-12-02T17:30:00Z"), "02/12/2026 14:30");
  });

  it("horaDoDia só com a hora, no fuso de Recife", () => {
    assert.equal(horaDoDia("2026-12-02T17:30:00Z"), "14:30");
    assert.equal(horaDoDia("nada"), "—");
  });

  it("data inválida vira travessão, não 'Invalid Date'", () => {
    assert.equal(data("não é data"), "—");
    assert.equal(dataHora(""), "—");
  });
});

describe("telefone", () => {
  it("celular com DDI", () => {
    assert.equal(telefone("+5581999990001"), "(81) 99999-0001");
  });

  it("fixo, sem DDI e com máscara já aplicada", () => {
    assert.equal(telefone("8133334444"), "(81) 3333-4444");
    assert.equal(telefone("81 99999-0001"), "(81) 99999-0001");
  });

  it("o que não reconhece devolve como veio", () => {
    assert.equal(telefone("+1 555 0100"), "+1 555 0100");
  });
});

describe("haQuantoTempo", () => {
  const agora = new Date("2026-12-02T12:00:00Z");
  const antes = (ms: number) => new Date(agora.getTime() - ms);
  const MIN = 60_000;
  const HORA = 60 * MIN;
  const DIA = 24 * HORA;

  it("há 5 dias", () => {
    assert.equal(haQuantoTempo(antes(5 * DIA), agora), "há 5 dias");
  });

  it("singular e plural", () => {
    assert.equal(haQuantoTempo(antes(1 * DIA), agora), "há 1 dia");
    assert.equal(haQuantoTempo(antes(1 * HORA), agora), "há 1 hora");
    assert.equal(haQuantoTempo(antes(3 * HORA), agora), "há 3 horas");
    assert.equal(haQuantoTempo(antes(1 * MIN), agora), "há 1 minuto");
    assert.equal(haQuantoTempo(antes(45 * MIN), agora), "há 45 minutos");
  });

  it("agora há pouco, meses e anos", () => {
    assert.equal(haQuantoTempo(antes(20_000), agora), "agora há pouco");
    assert.equal(haQuantoTempo(antes(65 * DIA), agora), "há 2 meses");
    assert.equal(haQuantoTempo(antes(400 * DIA), agora), "há 1 ano");
  });

  it("aceita texto ISO e data futura não fica negativa", () => {
    assert.equal(haQuantoTempo("2026-11-27T12:00:00Z", agora), "há 5 dias");
    assert.equal(haQuantoTempo(new Date(agora.getTime() + DIA), agora), "agora há pouco");
  });
});
