import PDFDocument from "pdfkit";
import {
  compensatedEnergyValue,
  DEFAULT_MINIMUM_KWH,
  estimateSavings,
  retainedIcms,
  tariffForState,
} from "./pricing";
import { PYX_LOGO_PNG } from "./pyxLogo";

export interface SimulationData {
  leadId: number;
  name: string;
  city: string | null;
  averageBill: number;
  customerType: string | null;
  contractYears?: number | null;
  /** Minimum fee of the connection read from the bill, in kWh. */
  minimumKwh?: number;
  /** Number of this proposal; the customer can receive more than one. */
  reference?: string;
  state?: string | null;
}

/** Customer number and, when given, the number of the proposal: PYX-00011-2. */
export function simulationReference(leadId: number, proposal?: number): string {
  return "PYX-" + String(leadId).padStart(5, "0") + (proposal ? "-" + proposal : "");
}

function formatBRL(value: number): string {
  return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function formatDate(date: Date): string {
  return date.toLocaleDateString("pt-BR", { timeZone: "America/Recife" });
}

const VALID_DAYS = 30;
const LEFT = 51;
const WIDTH = 493;
const RIGHT = LEFT + WIDTH;
/** Background of the official logo. */
const PAGE = "#0f2a1f";
const BAND = "#0a1c15";
const PANEL = "#17392b";
const INK = "#f4f7f2";
const MUTED = "#a9bdb2";
const CARD = "#1e6e3a";
const GREEN = "#7fd39a";
const GOLD = "#e8bd55";

const STEPS: Array<[string, string]> = [
  ["Você aprova a simulação", "Responda no WhatsApp e envie os documentos. Depois você recebe o contrato e o termo de adesão para assinar."],
  ["Injeção de créditos", "As usinas solares parceiras da PYX injetam a energia na rede e os créditos caem na sua unidade."],
  ["Economia todo mês", "Você paga menos pela mesma energia. Nada muda na sua instalação."],
];

const conditions = (keepsIcms: boolean) => [
  "Sem investimento inicial, sem obra e sem placas no imóvel.",
  "A distribuidora continua a mesma: muda a origem da energia e o preço.",
  "Contrato de 1 ano, cancelável com aviso de 90 dias e sem multa.",
  keepsIcms
    ? "ICMS da energia compensada, taxa mínima e iluminação pública seguem na conta da distribuidora, sem desconto."
    : "Taxa mínima e iluminação pública seguem na conta da distribuidora, sem desconto.",
  "Regulamentado pela ANEEL, Lei nº 14.300/2022.",
];

/** One-page PDF in PYX's proposal layout with the client's savings simulation.
 * The reference number is later cited in the contract so every contract traces
 * back to the simulation the client approved. */
export function buildSimulationPdf(data: SimulationData): Promise<Buffer> {
  const savings = estimateSavings(data.averageBill, data.state, data.minimumKwh);
  const compensated = compensatedEnergyValue(data.averageBill, data.state, data.minimumKwh);
  const icms = retainedIcms(data.averageBill, data.state, data.minimumKwh);
  const discounted = compensated - icms;
  const minimumFee = Math.min(
    data.averageBill - compensated,
    (data.minimumKwh ?? DEFAULT_MINIMUM_KWH) * tariffForState(data.state),
  );
  const others = data.averageBill - compensated - minimumFee;
  const issuedAt = new Date();
  const validUntil = new Date(issuedAt.getTime() + VALID_DAYS * 24 * 60 * 60 * 1000);

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 0 });
    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const text = (
      value: string,
      x: number,
      y: number,
      size: number,
      color: string,
      options: { bold?: boolean; align?: "left" | "right"; width?: number; oneLine?: boolean } = {},
    ) => {
      doc
        .font(options.bold ? "Helvetica-Bold" : "Helvetica")
        .fontSize(size)
        .fillColor(color)
        .text(value, x, y, {
          width: options.width ?? RIGHT - x,
          align: options.align ?? "left",
          ...(options.oneLine ? { height: size * 1.1, ellipsis: true } : {}),
        });
    };
    const heading = (value: string, y: number) => {
      doc.rect(LEFT, y + 3, 12, 5).fill(GOLD);
      text(value, LEFT + 19, y, 11, INK, { bold: true });
    };

    doc.rect(0, 0, doc.page.width, doc.page.height).fill(PAGE);

    // Header
    doc.rect(0, 0, doc.page.width, 114).fill(BAND);
    doc.image(PYX_LOGO_PNG, LEFT, 20, { height: 74 });
    text("SIMULAÇÃO DE ECONOMIA", LEFT, 30, 10, GOLD, { bold: true, align: "right" });
    text("Assinatura de energia renovável", LEFT, 44, 8.5, MUTED, { align: "right" });
    text(data.reference ?? simulationReference(data.leadId), LEFT, 62, 9, "#f3dfa8", { bold: true, align: "right" });
    text(formatDate(issuedAt), LEFT, 75, 8.5, MUTED, { align: "right" });

    // Client
    const name = data.name === "Contato sem nome" ? "Sua simulação" : data.name;
    text(name, LEFT, 134, 18, INK, { bold: true, oneLine: true });
    const place = [data.city, data.state].filter(Boolean).join("/");
    text([place, "Conta de " + formatBRL(data.averageBill) + " por mês"].filter(Boolean).join("  ·  "), LEFT, 158, 9.5, MUTED);

    // Savings
    doc.roundedRect(LEFT, 184, WIDTH, 98, 9).fill(CARD);
    text("ECONOMIA ESTIMADA", LEFT + 20, 198, 8.5, "#cfe5d6");
    text(formatBRL(savings.monthly), LEFT + 20, 211, 27, "#ffffff", { bold: true });
    text("por mês", LEFT + 20, 241, 8.5, "#cfe5d6");
    text(formatBRL(savings.annual) + " em 12 meses", LEFT + 20, 256, 10, "#ffffff", { bold: true });
    const box = { align: "right" as const, width: WIDTH - 40 };
    text(savings.discountPercent + "%", LEFT + 20, 206, 27, GOLD, { bold: true, ...box });
    text("de desconto na energia compensável", LEFT + 20, 236, 8.5, "#cfe5d6", box);
    text("Nova conta: cerca de " + formatBRL(data.averageBill - savings.monthly), LEFT + 20, 256, 10, "#ffffff", { bold: true, ...box });

    // Where the savings come from
    heading("DE ONDE VEM A SUA ECONOMIA", 304);
    doc.rect(LEFT, 324, WIDTH, 19).fill(PANEL);
    text("PARTE DA CONTA (ESTIMATIVA)", LEFT + 9, 330, 7.5, MUTED, { bold: true });
    text("VALOR", LEFT, 330, 7.5, MUTED, { bold: true, align: "right", width: 400 });
    text("DESCONTO", LEFT + 425, 330, 7.5, MUTED, { bold: true });
    const rows: Array<[string, number, boolean]> = [
      ["Energia compensável", discounted, true],
      ...(icms > 0 ? [["ICMS da energia compensada", icms, false] as [string, number, boolean]] : []),
      ["Taxa mínima da distribuidora", minimumFee, false],
      ["Iluminação pública e outros itens", others, false],
    ];
    let y = 350;
    for (const [label, value, included] of rows) {
      text(label, LEFT + 9, y, 9, included ? INK : MUTED);
      text(formatBRL(value), LEFT, y, 9, included ? INK : MUTED, { bold: included, align: "right", width: 400 });
      if (included) doc.circle(LEFT + 429, y + 4, 2.6).fill(GREEN);
      else doc.circle(LEFT + 429, y + 4, 2.2).lineWidth(1).stroke(MUTED);
      text(included ? savings.discountPercent + "%" : "fora", LEFT + 437, y, 8.5, included ? GREEN : MUTED, { bold: included });
      y += 17;
    }
    doc.rect(LEFT, y + 1, WIDTH, 24).fill(PANEL);
    text("Total da conta", LEFT + 9, y + 8, 10, GOLD, { bold: true });
    text(formatBRL(data.averageBill), LEFT, y + 8, 10, GOLD, { bold: true, align: "right", width: 400 });

    y += 47;
    heading("COMO FUNCIONA", y);
    y += 22;
    STEPS.forEach(([title, body], index) => {
      doc.roundedRect(LEFT, y, 24, 24, 5).fill(PANEL);
      text("0" + (index + 1), LEFT, y + 8, 9, GOLD, { bold: true, align: "right", width: 17 });
      text(title, LEFT + 34, y, 10, INK, { bold: true });
      text(body, LEFT + 34, y + 13, 8.5, MUTED);
      y += 37;
    });

    y += 13;
    heading("CONDIÇÕES", y);
    y += 21;
    for (const condition of conditions(icms > 0)) {
      doc.circle(LEFT + 4, y + 4, 2.6).fill(GOLD);
      text(condition, LEFT + 14, y, 9, INK);
      y += 15;
    }
    text(
      "Valores estimados a partir da conta média informada; o valor definitivo é confirmado na análise da sua fatura. Esta simulação não é um contrato.",
      LEFT, y + 6, 8, MUTED,
    );
    text("Simulação válida até " + formatDate(validUntil) + " (" + VALID_DAYS + " dias).", LEFT, y + 34, 9, INK, { bold: true });

    // Footer
    const footer = doc.page.height - 52;
    doc.rect(0, footer, doc.page.width, 52).fill(BAND);
    text("PYX Energia", LEFT, footer + 14, 9.5, GOLD, { bold: true });
    text("Energia renovável por assinatura", LEFT, footer + 27, 8, MUTED);
    text("WhatsApp (81) 99408-0326", LEFT, footer + 14, 9.5, "#f3dfa8", { bold: true, align: "right" });
    text("pyxenergia.com", LEFT, footer + 27, 8, MUTED, { align: "right" });
    doc.end();
  });
}
