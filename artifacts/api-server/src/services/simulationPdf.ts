import PDFDocument from "pdfkit";
import { estimateSavings } from "./pricing";

export interface SimulationData {
  leadId: number;
  name: string;
  city: string | null;
  averageBill: number;
  customerType: string | null;
  contractYears?: number | null;
  state?: string | null;
}

export function simulationReference(leadId: number): string {
  return "PYX-" + String(leadId).padStart(5, "0");
}

function formatBRL(value: number): string {
  return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

/** Small one-page PDF with the client's savings simulation. The reference
 * number is later cited in the contract so every contract traces back to the
 * simulation the client approved. */
export function buildSimulationPdf(data: SimulationData): Promise<Buffer> {
  const years = data.contractYears ?? 1;
  const savings = estimateSavings(data.averageBill, years, data.state);
  const reference = simulationReference(data.leadId);
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 56 });
    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    doc.fontSize(20).fillColor("#0b5c37").text("PYX Energia", { continued: false });
    doc.fontSize(13).fillColor("#333333").text("Simulação de economia na conta de luz");
    doc.moveDown(0.4);
    doc.fontSize(9).fillColor("#777777").text("Referência: " + reference + "  ·  Emitida em " + new Date().toLocaleDateString("pt-BR"));
    doc.moveDown(1.2);

    doc.fontSize(11).fillColor("#333333").text("Cliente: " + data.name);
    if (data.city) doc.text("Cidade: " + data.city);
    doc.text("Conta média informada: " + formatBRL(data.averageBill) + " por mês");
    doc.text("Tempo de contrato escolhido: " + (years >= 4 ? "mais de 3 anos" : years + (years === 1 ? " ano" : " anos")));
    doc.moveDown(1);

    doc.fontSize(12).fillColor("#0b5c37").text("Sua economia estimada");
    doc.moveDown(0.4);
    doc.fontSize(11).fillColor("#333333");
    doc.text("Desconto sobre a energia compensada: " + savings.discountPercent + "%");
    doc.fontSize(14).fillColor("#0b5c37").text("Economia de " + formatBRL(savings.monthly) + " por mês");
    doc.fontSize(12).text("Economia de " + formatBRL(savings.annual) + " por ano");
    doc.moveDown(1.2);

    doc.fontSize(9.5).fillColor("#555555");
    doc.text(
      "Como funciona: sem obra, sem placas e sem investimento. Você passa a receber energia limpa das usinas parceiras da PYX e o desconto aparece na sua própria conta de luz. A taxa mínima de disponibilidade e a iluminação pública continuam sendo cobradas pela distribuidora, sem desconto.",
      { align: "left" },
    );
    doc.moveDown(0.8);
    doc.text(
      "Valores estimados a partir da conta média informada. A simulação definitiva é confirmada pela análise da sua fatura. Esta simulação não é um contrato: após a sua aprovação, você recebe o contrato e o termo de adesão para assinatura.",
      { align: "left" },
    );
    doc.moveDown(1.4);
    doc.fontSize(9).fillColor("#777777").text("PYX Energia · pyxenergia.com · comercial@pyxenergia.com");
    doc.end();
  });
}
