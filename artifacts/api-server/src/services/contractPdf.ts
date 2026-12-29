import PDFDocument from "pdfkit";
import { DEFAULT_CONTRACT_YEARS, partnerNominalDiscount } from "./pricing";
import { simulationReference } from "./simulationPdf";

export interface ContractData {
  leadId: number;
  name: string | null;
  cpfCnpj: string | null;
  customerType: string | null;
  city: string | null;
  state: string | null;
  averageBill: number;
  /** Number of the proposal the customer approved. */
  reference?: string;
  contractYears: number | null;
  /** Nome do empreendimento gerador (consórcio/cooperativa dono da usina). Campo variável — o modelo de contratação pode mudar no futuro. */
  generatorName?: string | null;
}

function brl(v: number): string {
  return "R$ " + Math.round(v).toLocaleString("pt-BR");
}

export function planLabel(_contractYears?: number | null, _state?: string | null): string {
  return "Contrato de " + DEFAULT_CONTRACT_YEARS + (DEFAULT_CONTRACT_YEARS === 1 ? " ano" : " anos");
}

function finalize(d: PDFKit.PDFDocument): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    d.on("data", (c: Buffer) => chunks.push(c));
    d.on("end", () => resolve(Buffer.concat(chunks)));
    d.on("error", reject);
    d.end();
  });
}

function head(d: PDFKit.PDFDocument, title: string, ref: string) {
  d.fontSize(15).fillColor("#0a2540").text("PYX ENERGIA", { align: "left" });
  d.fontSize(9).fillColor("#666").text("Energia solar por assinatura · pyxenergia.com");
  d.moveDown(0.6);
  d.fontSize(12).fillColor("#0a2540").text(title);
  d.fontSize(9).fillColor("#666").text("Referência: " + ref + " · Emitido em " + new Date().toLocaleDateString("pt-BR"));
  d.moveDown(1);
}

function generatorName(data: ContractData): string {
  return data.generatorName ?? "(gerador parceiro a ser designado na adesão)";
}

function partyLines(data: ContractData): string {
  const tipo = data.customerType?.toLowerCase() === "cnpj" ? "pessoa jurídica" : "pessoa física";
  const docNum = data.cpfCnpj ?? "(a informar)";
  const cidade = [data.city, data.state].filter(Boolean).join("/") || "(a informar)";
  return "ADERENTE: " + (data.name ?? "(a informar)") + ", " + tipo + ", " + (data.customerType?.toLowerCase() === "cnpj" ? "CNPJ" : "CPF") + " nº " + docNum + ", domiciliado em " + cidade + ", titular da unidade consumidora de baixa tensão informada na fatura anexada.";
}

/** Todo contrato é de 1 ano, cancelável com aviso de 90 dias e sem multa (regra do Marconi, 15/12/2026). */
function contractYearsFor(_data: ContractData): number {
  return DEFAULT_CONTRACT_YEARS;
}

export async function buildContractPdf(data: ContractData): Promise<Buffer> {
  const d = new PDFDocument({ size: "A4", margins: { top: 56, bottom: 56, left: 56, right: 56 } });
  const ref = data.reference ?? simulationReference(data.leadId);
  head(d, "CONTRATO DE ADESÃO À GERAÇÃO COMPARTILHADA DE ENERGIA", ref);
  const years = contractYearsFor(data);
  const pct = partnerNominalDiscount(data.generatorName ?? null, data.averageBill, data.state);
  const pctTxt = String(pct).replace(".", ",");
  const plano = planLabel(years, data.state);
  const prazo = "4.1. O presente contrato vigora pelo prazo de 1 (um) ano, contado do início da compensação de créditos.\n\n4.2. O ADERENTE pode cancelar o contrato com aviso prévio de 90 (noventa) dias, sem multa, respeitados os ciclos de faturamento em curso.";
  const clauses: [string, string][] = [
    ["1. DAS PARTES", partyLines(data) + "\\n\\nCONTRATADA: " + generatorName(data) + ", consórcio ou cooperativa detentora de usina de geração distribuída compartilhada, na forma da Lei nº 14.300/2022 e da Resolução Normativa ANEEL nº 1.059/2023, doravante GERADOR.\\n\\nINTERMEDIADORA: PYX ENERGIA, que promove a aproximação das partes e a adesão do ADERENTE ao GERADOR, sem assumir obrigações de fornecimento de energia."],
    ["2. DO OBJETO", "2.1. O GERADOR alocará ao ADERENTE quota-parte de créditos de energia elétrica gerada pelo EMPREENDIMENTO, compensada na fatura da unidade consumidora do ADERENTE pela distribuidora local, no sistema de compensação de energia elétrica.\n\n2.2. Em contrapartida, o ADERENTE pagará mensalmente o valor da energia compensada com o desconto contratado na CLÁUSULA 3, conforme apuração da fatura da distribuidora, no boleto único da CLÁUSULA 5."],
    ["3. DO DESCONTO E DO PLANO", "3.1. Plano contratado: " + plano + ", com desconto de " + pctTxt + "% sobre a energia compensada (parcela do consumo excedente à taxa mínima de disponibilidade).\n\n3.2. Ficam fora do desconto a taxa mínima de disponibilidade da distribuidora e a contribuição de iluminação pública. Esses valores seguem faturados pela distribuidora e entram no boleto único da CLÁUSULA 5, pelo valor da fatura da distribuidora.\n\n3.3. Nos estados em que o empreendimento supera 1 MW de potência, os tributos incidentes sobre a energia compensada não são objeto de isenção e permanecem devidos à distribuidora, e aparecem separados na fatura da distribuidora, fora do desconto contratado, entrando no boleto único da CLÁUSULA 5.\n\n3.4. A economia estimada na simulação tem caráter informativo, calculada sobre a conta média de " + brl(data.averageBill) + " informada pelo ADERENTE, podendo variar conforme consumo efetivo, tarifa da distribuidora e geração do EMPREENDIMENTO."],
    ["4. DO PRAZO E DO CANCELAMENTO", prazo],
    ["5. DO PAGAMENTO", "5.1. O ADERENTE pagará mensalmente um boleto único, emitido pela INTERMEDIADORA ou por instituição de pagamento por ela indicada, que reúne o valor da energia compensada com o desconto contratado e o valor da fatura da distribuidora do mesmo mês. A fatura da distribuidora continua no nome e no endereço do ADERENTE, sem mudança de titularidade.\n\n5.2. O ADERENTE autoriza a INTERMEDIADORA a receber o boleto único e, depois de confirmado o pagamento, a pagar em nome dele a fatura da distribuidora, pelo código de barras da própria fatura. A parcela da energia é repassada ao GERADOR.\n\n5.3. Enquanto o boleto único não for pago, a INTERMEDIADORA não paga a fatura da distribuidora, e o ADERENTE responde diretamente por ela e pelas multas, juros e demais encargos cobrados pela distribuidora.\n\n5.4. O atraso no pagamento do boleto único sujeita-se a multa de 2%, juros de 1% ao mês e correção monetária, podendo o GERADOR suspender a alocação de créditos após 15 (quinze) dias de inadimplemento, sem prejuízo da cobrança."],
    ["6. DAS OBRIGAÇÕES DO ADERENTE", "6.1. Manter a unidade consumidora ativa e em baixa tensão, informando qualquer alteração de titularidade, endereço ou enquadramento tarifário.\n\n6.2. Fornecer e manter atualizados os documentos necessários à adesão: fatura de energia e documento de identidade com foto (pessoa física) ou fatura de energia, contrato social, cartão CNPJ e documento de identidade do sócio administrador (pessoa jurídica).\n\n6.3. Não transferir ou ceder os créditos a terceiros."],
    ["7. DAS OBRIGAÇÕES DA CONTRATADA", "7.1. Promover a adesão do ADERENTE ao EMPREENDIMENTO e a alocação de créditos junto à distribuidora, conforme os procedimentos e prazos operacionais da própria distribuidora, sobre os quais a CONTRATADA não tem controle.\n\n7.2. Prestar informações claras sobre a compensação e acompanhar a correta aplicação dos créditos."],
    ["8. DA PROTEÇÃO DE DADOS", "8.1. Os dados pessoais do ADERENTE serão tratados conforme a Lei nº 13.709/2018 (LGPD), exclusivamente para a execução deste contrato e a adesão ao EMPREENDIMENTO, podendo ser compartilhados com o consórcio ou cooperativa e a distribuidora para essas finalidades."],
    ["9. DISPOSIÇÕES GERAIS", "9.1. A adesão ao GERADOR será formalizada por termo próprio do consórcio ou cooperativa, que integra este contrato.\n\n9.2. Este instrumento pode ser aceito eletronicamente, inclusive em aplicativo de mensagens, nos termos da Lei nº 14.063/2020.\n\n9.3. Fica eleito o foro da comarca do domicílio do ADERENTE para dirimir controvérsias oriundas deste contrato."],
  ];
  for (const [title, body] of clauses) {
    d.moveDown(0.7);
    d.fontSize(10).fillColor("#0a2540").text(title);
    d.fontSize(9).fillColor("#222222").text(body.replace(/\\n/g, "\n"), { align: "justify", lineGap: 2 });
  }
  d.moveDown(1.4);
  d.fontSize(9).fillColor("#444444").text("Este contrato refere-se à simulação de referência " + ref + ". A aceitação eletrônica do ADERENTE, registrada com data, meio e identificação, equipara-se à assinatura para todos os efeitos legais.");
  return finalize(d);
}

export async function buildTermoPdf(data: ContractData): Promise<Buffer> {
  const d = new PDFDocument({ size: "A4", margins: { top: 56, bottom: 56, left: 56, right: 56 } });
  const ref = data.reference ?? simulationReference(data.leadId);
  head(d, "TERMO DE ADESÃO E RESUMO DO PLANO", ref);
  const years = contractYearsFor(data);
  const pct = partnerNominalDiscount(data.generatorName ?? null, data.averageBill, data.state);
  const rows: [string, string][] = [
    ["Aderente", data.name ?? "(a informar)"],
    [data.customerType?.toLowerCase() === "cnpj" ? "CNPJ" : "CPF", data.cpfCnpj ?? "(a informar)"],
    ["Cidade/UF", [data.city, data.state].filter(Boolean).join("/") || "(a informar)"],
    ["Conta média informada", brl(data.averageBill)],
    ["Plano", planLabel(years, data.state)],
    ["Desconto sobre a energia compensada", String(pct).replace(".", ",") + "%"],
    ["Referência da simulação", ref],
  ];
  for (const [k, v] of rows) {
    d.moveDown(0.45);
    d.fontSize(10).fillColor("#222222").font("Helvetica-Bold").text(k + ": ", { continued: true });
    d.font("Helvetica").text(v);
  }
  d.moveDown(1.2);
  d.fontSize(9).fillColor("#444444").text("Declaro que li e aceito o Contrato de Adesão à Geração Compartilhada de Energia de referência " + ref + ", ciente de que a taxa mínima de disponibilidade e a contribuição de iluminação pública seguem faturadas pela distribuidora e entram no boleto único do contrato, e autorizo a PYX Energia a promover minha adesão ao empreendimento de geração compartilhada junto à distribuidora local.", { align: "justify", lineGap: 2 });
  d.moveDown(1.4);
  d.fontSize(9).fillColor("#222222").text("Aceite eletrônico registrado em ____/____/______  ·  Assinatura: ______________________________________");
  return finalize(d);
}
