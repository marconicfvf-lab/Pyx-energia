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
  contractYears: number | null;
  /** Nome do empreendimento gerador (consórcio/cooperativa dono da usina). Campo variável — o modelo de contratação pode mudar no futuro. */
  generatorName?: string | null;
}

function brl(v: number): string {
  return "R$ " + Math.round(v).toLocaleString("pt-BR");
}

export function planLabel(_contractYears?: number | null, _state?: string | null): string {
  return "Contrato de " + DEFAULT_CONTRACT_YEARS + " anos";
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

/** Todo contrato é de 2 anos (regra do Marconi, 04/12/2026). */
function contractYearsFor(_data: ContractData): number {
  return DEFAULT_CONTRACT_YEARS;
}

export async function buildContractPdf(data: ContractData): Promise<Buffer> {
  const d = new PDFDocument({ size: "A4", margins: { top: 56, bottom: 56, left: 56, right: 56 } });
  const ref = simulationReference(data.leadId);
  head(d, "CONTRATO DE ADESÃO À GERAÇÃO COMPARTILHADA DE ENERGIA", ref);
  const years = contractYearsFor(data);
  const pct = partnerNominalDiscount(data.generatorName ?? null, data.averageBill);
  const pctTxt = String(pct).replace(".", ",");
  const plano = planLabel(years, data.state);
  const prazo = years < 1
    ? "4.1. O presente contrato vigora por prazo indeterminado, sem fidelidade, podendo ser rescindido por qualquer das partes com aviso prévio de 60 (sessenta) dias, respeitados os ciclos de faturamento em curso."
    : "4.1. O presente contrato vigora pelo prazo indicado na CLÁUSULA 3, contado da primeira compensação efetiva de créditos na fatura do ADERENTE, renovando-se automaticamente por iguais e sucessivos períodos, salvo manifestação contrária e expressa de qualquer das partes com antecedência mínima de 90 (noventa) dias do término da vigência.\n\n4.2. Encerrado o primeiro ciclo de vigência, qualquer das partes poderá rescindir o contrato a qualquer tempo e sem multa, mediante aviso prévio por escrito com antecedência mínima de 90 (noventa) dias.\n\n4.3. A resolução antes do término do primeiro ciclo de vigência, por desistência do ADERENTE ou por inadimplemento de qualquer das partes não sanado em 5 (cinco) dias contados da notificação, sujeita a parte que lhe der causa a multa compensatória, em parcela única, equivalente ao valor médio pago nos últimos 12 (doze) meses multiplicado pelo número de meses restantes.\n\n4.4. Não há multa quando a resolução decorrer de impossibilidade regulatória ou técnica de manter a compensação de créditos, ou de caso fortuito ou força maior que impeça a execução do contrato por mais de 90 (noventa) dias.";
  const clauses: [string, string][] = [
    ["1. DAS PARTES", partyLines(data) + "\\n\\nCONTRATADA: " + generatorName(data) + ", consórcio ou cooperativa detentora de usina de geração distribuída compartilhada, na forma da Lei nº 14.300/2022 e da Resolução Normativa ANEEL nº 1.059/2023, doravante GERADOR.\\n\\nINTERMEDIADORA: PYX ENERGIA, que promove a aproximação das partes e a adesão do ADERENTE ao GERADOR, sem assumir obrigações de fornecimento de energia."],
    ["2. DO OBJETO", "2.1. O GERADOR alocará ao ADERENTE quota-parte de créditos de energia elétrica gerada pelo EMPREENDIMENTO, compensada na fatura da unidade consumidora do ADERENTE pela distribuidora local, no sistema de compensação de energia elétrica.\n\n2.2. Em contrapartida, o ADERENTE pagará mensalmente ao GERADOR o valor da energia compensada com o desconto contratado na CLÁUSULA 3, conforme apuração da fatura da distribuidora."],
    ["3. DO DESCONTO E DO PLANO", "3.1. Plano contratado: " + plano + ", com desconto de " + pctTxt + "% sobre a energia compensada (parcela do consumo excedente à taxa mínima de disponibilidade).\n\n3.2. Ficam fora do desconto a taxa mínima de disponibilidade da distribuidora e a contribuição de iluminação pública, que seguem faturadas integralmente pela distribuidora.\n\n3.3. Nos estados em que o empreendimento supera 1 MW de potência, os tributos incidentes sobre a energia compensada não são objeto de isenção e permanecem devidos à distribuidora, e aparecem separados na fatura da distribuidora, fora do desconto contratado.\n\n3.4. A economia estimada na simulação tem caráter informativo, calculada sobre a conta média de " + brl(data.averageBill) + " informada pelo ADERENTE, podendo variar conforme consumo efetivo, tarifa da distribuidora e geração do EMPREENDIMENTO."],
    ["4. DO PRAZO E DA FIDELIDADE", prazo],
    ["5. DO PAGAMENTO", "5.1. O ADERENTE continuará recebendo a fatura da distribuidora, com os créditos compensados, e pagará mensalmente ao GERADOR o valor da energia compensada com o desconto contratado, por boleto, PIX ou meio eletrônico indicado.\n\n5.2. O atraso sujeita-se a multa de 2%, juros de 1% ao mês e atualização pela variação positiva do IPCA, podendo o GERADOR suspender a alocação de créditos após 15 (quinze) dias de inadimplemento, sem prejuízo da cobrança."],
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
  const ref = simulationReference(data.leadId);
  head(d, "TERMO DE ADESÃO E RESUMO DO PLANO", ref);
  const years = contractYearsFor(data);
  const pct = partnerNominalDiscount(data.generatorName ?? null, data.averageBill);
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
  d.fontSize(9).fillColor("#444444").text("Declaro que li e aceito o Contrato de Adesão à Geração Compartilhada de Energia de referência " + ref + ", ciente de que a taxa mínima de disponibilidade e a contribuição de iluminação pública seguem faturadas pela distribuidora, e autorizo a PYX Energia a promover minha adesão ao empreendimento de geração compartilhada junto à distribuidora local.", { align: "justify", lineGap: 2 });
  d.moveDown(1.4);
  d.fontSize(9).fillColor("#222222").text("Aceite eletrônico registrado em ____/____/______  ·  Assinatura: ______________________________________");
  return finalize(d);
}
