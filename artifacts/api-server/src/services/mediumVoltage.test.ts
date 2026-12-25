import assert from "node:assert/strict";
import test from "node:test";
import PDFDocument from "pdfkit";
import { isMediumVoltageBill, mentionsMediumVoltage, readPdfText } from "./mediumVoltage.ts";

function pdfWith(lines: string[]): Promise<Buffer> {
  return new Promise((resolve) => {
    const doc = new PDFDocument();
    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    for (const line of lines) doc.text(line);
    doc.end();
  });
}

test("reconhece quem diz que é média ou alta tensão", () => {
  for (const text of [
    "Minha empresa é média tensão",
    "somos alta tensao",
    "tenho demanda contratada de 200 kW",
    "sou grupo A",
    "é A4 horosazonal verde",
    "quero migrar para o mercado livre",
    "vocês fazem mercado livre de energia?",
  ]) assert.equal(mentionsMediumVoltage(text), true, text);
});

test("não confunde com conta comum", () => {
  for (const text of [
    "não é média tensão",
    "não tenho demanda contratada",
    "minha conta é 500",
    "bandeira verde",
    "vi no mercado livre um painel",
    "grupo a que pertenço é residencial",
    "imprimi em A4",
  ]) assert.equal(mentionsMediumVoltage(text), false, text);
});

test("lê o PDF e separa média tensão de baixa tensão", async () => {
  const a4 = await pdfWith(["CLASSIFICAÇÃO: A4 Horo-sazonal Verde", "Demanda Ativa kW 200,00", "Demanda Contratada 200"]);
  const b1 = await pdfWith(["CLASSIFICAÇÃO: B1 RESIDENCIAL", "Consumo-TUSD kWh 350", "Demanda Contratada 0"]);
  assert.equal(isMediumVoltageBill(await readPdfText(a4, "application/pdf")), true);
  assert.equal(isMediumVoltageBill(await readPdfText(b1, "application/pdf")), false);
});

test("foto ou arquivo quebrado não derruba o atendimento", async () => {
  assert.equal(await readPdfText(Buffer.from("x"), "image/jpeg"), "");
  assert.equal(await readPdfText(Buffer.from("x"), "application/pdf"), "");
});
