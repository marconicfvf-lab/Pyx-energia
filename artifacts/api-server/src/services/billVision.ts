/**
 * Lê a conta de luz (foto ou PDF) com o Gemini, só para achar o total, o mês, o
 * consumo e o histórico dos últimos meses. O modelo pode errar um número, então
 * a leitura passa por parseBillReading e o cliente confirma a média antes da
 * proposta (billHistory.ts). Sem chave do Gemini, nada é lido.
 */
import { env } from "../lib/env";
import { logger } from "../lib/logger";
import { parseBillReading, type BillReading } from "./billHistory";

const READABLE = /^(image\/(jpeg|png|webp|heic|heif)|application\/pdf)/i;

const INSTRUCTION = [
  "Você lê contas de luz brasileiras. Copie só o que está escrito na imagem; o que não estiver escrito fica de fora. Nunca calcule nem estime.",
  "total: o TOTAL A PAGAR do mês desta conta, em reais.",
  "mes: o mês de referência desta conta, no formato MM/AAAA.",
  "consumoKwh: o consumo do mês desta conta, em kWh.",
  "historico: cada mês que aparece no histórico de consumo (kWh) ou na lista de faturas (valor em reais), com mes no formato MM/AAAA e kwh ou reais.",
  "grupoA: true só se a conta mostra demanda contratada em kW, grupo A, subgrupo A4/A3 ou média/alta tensão.",
].join("\n");

export async function readBillWithModel(content: Buffer, mimeType: string): Promise<BillReading | undefined> {
  if (!env.geminiApiKey || !READABLE.test(mimeType)) return undefined;
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${env.geminiModel}:generateContent`;
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": env.geminiApiKey },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: INSTRUCTION }] },
        contents: [
          {
            role: "user",
            parts: [
              { inline_data: { mime_type: mimeType.split(";")[0], data: content.toString("base64") } },
              { text: "Leia esta conta de luz." },
            ],
          },
        ],
        generationConfig: {
          temperature: 0,
          responseMimeType: "application/json",
          responseSchema: {
            type: "object",
            properties: {
              total: { type: "number" },
              mes: { type: "string" },
              consumoKwh: { type: "number" },
              historico: {
                type: "array",
                items: {
                  type: "object",
                  properties: { mes: { type: "string" }, kwh: { type: "number" }, reais: { type: "number" } },
                  required: ["mes"],
                },
              },
              grupoA: { type: "boolean" },
            },
          },
        },
      }),
    });
    if (!response.ok) {
      logger.warn({ status: response.status }, "Gemini não leu a conta");
      return undefined;
    }
    const payload = (await response.json()) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
    const text = payload.candidates?.[0]?.content?.parts?.[0]?.text;
    return text ? parseBillReading(text) : undefined;
  } catch (error) {
    logger.warn({ err: error }, "Falha ao ler a conta com o Gemini");
    return undefined;
  }
}
