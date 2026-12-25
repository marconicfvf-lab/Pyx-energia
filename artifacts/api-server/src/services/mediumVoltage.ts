import { extractText, getDocumentProxy } from "unpdf";

/**
 * Group A (medium/high voltage) customers do not fit the solar subscription,
 * but PYX takes them to the free energy market ("mercado livre"). A consultant
 * handles it: the bot only collects the bills and never estimates savings.
 */
export const MEDIUM_VOLTAGE_REPLY =
  "Obrigado por me contar! Para unidades de média ou alta tensão, o caminho com a PYX é o mercado livre de energia, e um consultor nosso vai analisar o seu caso. Para adiantar, me manda por aqui as 12 últimas faturas em PDF, o nome do responsável e até quando vai o contrato com a distribuidora.";

export const MEDIUM_VOLTAGE_BILL_REPLY =
  "Fatura recebida, obrigado! Vi que a sua unidade é de média ou alta tensão. Nesse caso, o caminho com a PYX é o mercado livre de energia, e um consultor nosso vai analisar o seu caso. Para adiantar, me manda por aqui as outras faturas dos últimos 12 meses em PDF, o nome do responsável e até quando vai o contrato com a distribuidora.";

/** What a lead writes about their own unit. Negated mentions do not count. */
export function mentionsMediumVoltage(message: string): boolean {
  const re =
    /(alta|m[ée]dia)\s*tens[ãa]o|grupo\s*a4?\b(?!\s+\p{L})|demanda contratada|subesta[çc][ãa]o|hor[oa]-?\s?s+azonal|tarifa\s+(horo\w*\s+)?(verde|azul)\b|mercado livre de energia|migra\w*\s+(para\s+|pro\s+|ao\s+)?(o\s+)?mercado livre/giu;
  let match: RegExpExecArray | null;
  while ((match = re.exec(message)) !== null) {
    const before = message.slice(Math.max(0, match.index - 30), match.index);
    if (!/(^|[^\p{L}])(n[ãa]o|sem|nunca|jamais|nem)(?!\p{L})[^.,;!?]{0,22}$/iu.test(before)) return true;
  }
  return false;
}

/** Signs that only show up on the bill of a unit billed by demand (group A). */
export function isMediumVoltageBill(text: string): boolean {
  if (/hor[oa]-?\s?s+azonal/i.test(text)) return true;
  if (/classifica[çc][ãa]o[^\n]{0,60}\bA\s?(1|2|3a?|4|S)\b/i.test(text)) return true;
  if (/demanda\s+(ativa|faturada|medida)[^\n]{0,30}\bkW\b(?!h)/i.test(text)) return true;
  const contracted = /demanda\s+contratada[^\d\n]{0,30}(\d[\d.]*)/i.exec(text);
  return contracted !== null && Number(contracted[1].replace(/\./g, "")) > 0;
}

/** Text of a PDF, or "" for photos, scans, protected or broken files. */
export async function readPdfText(content: Buffer, mimeType: string): Promise<string> {
  if (!/^application\/pdf/i.test(mimeType)) return "";
  try {
    const pdf = await getDocumentProxy(new Uint8Array(content));
    const { text } = await extractText(pdf, { mergePages: false });
    return text.join("\n");
  } catch {
    return "";
  }
}
