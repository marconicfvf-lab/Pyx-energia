import { BrazilState } from "@workspace/api-client-react";
import { estimateMonthlySavings, formatCurrency } from "./pricing";

/** Estados aceitos nos cadastros do site. O Piauí está em espera (ver ON_HOLD_STATES em pricing.ts):
 * aparece como "em breve" e só guarda o contato. A ordem segue o mapa da home. */
export const COVERED_STATES = [
  BrazilState.AL,
  BrazilState.BA,
  BrazilState.CE,
  BrazilState.GO,
  BrazilState.PA,
  BrazilState.PE,
  BrazilState.PI,
  BrazilState.RN,
] as const;

export type CoveredState = (typeof COVERED_STATES)[number];

export function isCoveredState(value: string): value is CoveredState {
  return (COVERED_STATES as readonly string[]).includes(value);
}

export const COVERAGE_SUMMARY =
  "Alagoas, Bahia (somente via parceiro Altis, a partir de 1.000 kWh/mês), Ceará, Goiás, Pará, Pernambuco e Rio Grande do Norte (Piauí em breve)";

export const COVERAGE = [
  { uf: "AL", state: "Alagoas", distributor: "Equatorial Alagoas" },
  { uf: "BA", state: "Bahia", distributor: "Neoenergia Coelba — somente via parceiro Altis, a partir de 1.000 kWh/mês" },
  { uf: "CE", state: "Ceará", distributor: "Enel Ceará" },
  { uf: "GO", state: "Goiás", distributor: "Equatorial Goiás" },
  { uf: "PA", state: "Pará", distributor: "Equatorial Pará" },
  { uf: "PE", state: "Pernambuco", distributor: "Neoenergia Pernambuco" },
  { uf: "PI", state: "Piauí", distributor: "Equatorial Piauí — em breve" },
  { uf: "RN", state: "Rio Grande do Norte", distributor: "Neoenergia Cosern" },
] as const;

export const STEPS = [
  {
    step: "01",
    title: "Assinatura digital",
    desc: "Analisamos sua conta atual (a partir de 1.000 kWh/mês; na Bahia, somente via parceiro Altis) e criamos uma proposta personalizada. Quanto maior a conta, maior o desconto. A assinatura é feita online, com as nossas usinas parceiras.",
  },
  {
    step: "02",
    title: "Injeção de créditos",
    desc: "Usinas solares parceiras geram energia limpa e injetam na rede da concessionária. A PYX intermedeia a sua adesão a essas usinas, e os créditos são alocados diretamente no CPF ou CNPJ da unidade consumidora.",
  },
  {
    step: "03",
    title: "Economia no caixa",
    desc: "Você recebe a fatura da PYX, já com o desconto, e a conta da distribuidora, só com o que não entra nele. Somando as duas, paga menos todo mês. O desconto incide sobre a energia compensada e pode chegar a até 35% em condições especiais, conforme análise da fatura.",
  },
];

/** Exemplo em reais, sempre pela conta do simulador, para o texto e o simulador nunca divergirem. */
export function savingsExample(bill: number): string {
  return `Conta de ${formatCurrency(bill)} em Pernambuco: cerca de ${formatCurrency(estimateMonthlySavings(bill, "trifasica", "PE"))} a menos por mês`;
}

export const TIERS: {
  label: string;
  percent: string;
  range: string;
  note: string;
  /** Economia estimada em reais numa conta de exemplo em Pernambuco (ver savingsExample). */
  example: string;
  highlight?: boolean;
}[] = [
  { label: "De 1.000 a 10.000 kWh/mês", percent: "15% a 25%", range: "Consumo de 1.000 a 10.000 kWh/mês. Na Bahia, somente via parceiro Altis.", note: "20% em Pernambuco, na Bahia e em Goiás. No Ceará, 20% até 5.000 e 25% até 10.000. Em Alagoas, Pará e Rio Grande do Norte, 15%.", example: savingsExample(2000) },
  { label: "10.000 a 20.000 kWh/mês", percent: "30%", range: "Consumo de 10.000 a 20.000 kWh/mês", note: "Para redes e empresas com várias unidades, em Pernambuco e Ceará; na Bahia, somente via parceiro Altis. Em Alagoas, Goiás, Pará e Rio Grande do Norte, 20%.", example: savingsExample(16000) },
  { label: "Acima de 20.000 kWh/mês", percent: "Até 35%*", range: "Consumo acima de 20.000 kWh/mês", note: "*Em condições especiais, conforme análise da fatura e condições da proposta. Faixa padrão de 32% para quem soma contas altas, em Pernambuco e Ceará; na Bahia, somente via parceiro Altis. Em Alagoas, Goiás, Pará e Rio Grande do Norte, 20%.", example: savingsExample(27000), highlight: true },
];

/** Texto já publicado na home e no simulador, reunido para as páginas locais. */
export const DISCOUNT_RULES =
  "O desconto depende do consumo: para contas a partir de 1.000 kWh/mês, 20% até 10.000 kWh/mês em Pernambuco e na Bahia; no Ceará, 20% até 5.000 kWh/mês e 25% de 5.000 a 10.000 kWh/mês; em Alagoas, Pará e Rio Grande do Norte, 15% abaixo de 10.000 kWh/mês e 20% a partir daí; em Goiás, 20% a partir de R$ 450, também acima de 10.000 kWh/mês (sem as faixas de 30% e 32%); em Pernambuco, Ceará e Bahia, 30% de 10.000 a 20.000 kWh/mês e 32% acima de 20.000 kWh/mês. Na Bahia, o atendimento é somente via parceiro Altis e apenas para contas a partir de 1.000 kWh/mês — abaixo disso não há oferta. Contrato de 1 ano, cancelável com aviso de 90 dias e sem multa. Incide sobre a energia compensada — ficam de fora da base apenas a taxa mínima de disponibilidade e a iluminação pública; os impostos entram na base. Em condições especiais, o desconto pode chegar a até 35%, conforme análise da fatura e condições da proposta. O percentual final é confirmado após a análise da fatura.";

export const FAQS = [
  {
    q: "Vou precisar fazer alguma obra ou instalar placas solares?",
    a: "Não. Absolutamente nenhuma. A energia é gerada em usinas solares parceiras e injetada na rede da sua distribuidora. A PYX intermedeia a sua adesão a essas usinas. Você não precisa de espaço, obras ou instalações.",
  },
  {
    q: "O que é o marketplace da PYX?",
    a: "É a plataforma da PYX que reúne usinas solares parceiras em um só lugar. A PYX analisa a sua conta, conecta a sua unidade consumidora a uma usina parceira e cuida da adesão. A energia é gerada pelas usinas parceiras, não pela PYX.",
  },
  {
    q: "Em quais estados a PYX atende?",
    a: "Nosso foco é o Nordeste: Alagoas, Bahia, Ceará, Pernambuco e Rio Grande do Norte. Também atendemos o Pará, na área da Equatorial Pará, e Goiás, na área da Equatorial Goiás. O Piauí entra em breve. Na Bahia, o atendimento é somente via parceiro Altis e apenas para contas a partir de 1.000 kWh/mês.",
  },
  {
    q: "Preciso avisar a distribuidora?",
    a: "Não. A PYX e a usina parceira cuidam da adesão junto à distribuidora. A energia continua chegando pelos mesmos fios e postes, e a distribuidora segue responsável pelo fornecimento.",
  },
  {
    q: "Como funciona o Indique e Ganhe?",
    a: "Você indica uma casa, empresa ou novo representante pelo WhatsApp da PYX. A PYX cuida da análise e do atendimento e, quando o contrato é fechado, você recebe uma comissão.",
  },
  {
    q: "Como me tornar um representante PYX?",
    a: "Chame a PYX no WhatsApp pelo botão \"Quero ser representante\". Você trabalha por conta própria, com seus horários e sua carteira de clientes, e ganha comissão sobre cada contrato fechado.",
  },
  {
    q: "Qual o investimento inicial?",
    a: "Zero. Você não paga taxa de adesão, não compra equipamentos e não tem mensalidade de serviço. Você apenas assina e passa a pagar a energia com desconto.",
  },
  {
    q: "O que acontece com a minha conta da distribuidora?",
    a: "Você continua conectado à sua distribuidora, com a conta de luz no seu nome e no seu endereço. A diferença é que passa a pagar um boleto só por mês, com tudo dentro: a energia com desconto e o valor da conta de luz, que fica só com as taxas obrigatórias, como a iluminação pública. Depois que você paga o boleto, a PYX paga a sua conta de luz. No total, você paga menos que a sua conta de hoje.",
  },
  {
    q: "Como vou acompanhar minha economia?",
    a: "Estamos preparando um resumo mensal gratuito para clientes da PYX, enviado pelo WhatsApp: quanto seria a conta sem a PYX, quanto você pagou, a energia abatida e a economia do mês em reais. O serviço ainda não está disponível. Até lá, a economia aparece na proposta, com o total de hoje e o total estimado com a PYX.",
  },
  {
    q: "Em quanto tempo o desconto começa?",
    a: "O início depende dos prazos da distribuidora para cadastrar os créditos na sua unidade consumidora. A PYX acompanha todo o processo e avisa você assim que o desconto entrar na fatura.",
  },
  {
    q: "Posso cancelar quando quiser?",
    a: "Sim. O contrato é de 1 ano e pode ser cancelado com aviso de 90 dias de antecedência, sem multa.",
  },
  {
    q: "Qual desconto eu recebo?",
    a: "O desconto depende do consumo: para contas a partir de 1.000 kWh/mês, 20% até 10.000 kWh/mês em Pernambuco e na Bahia; no Ceará, 20% até 5.000 kWh/mês e 25% de 5.000 a 10.000 kWh/mês; em Alagoas, Pará e Rio Grande do Norte, 15% abaixo de 10.000 kWh/mês e 20% a partir daí; em Goiás, 20% a partir de R$ 450, também acima de 10.000 kWh/mês (sem as faixas de 30% e 32%); em Pernambuco, Ceará e Bahia, 30% de 10.000 a 20.000 kWh/mês e 32% acima de 20.000 kWh/mês. Na Bahia, o atendimento é somente via parceiro Altis e apenas para contas a partir de 1.000 kWh/mês — abaixo disso não há oferta. Contrato de 1 ano, cancelável com aviso de 90 dias e sem multa. Incide sobre a energia compensada — ficam de fora da base apenas a taxa mínima de disponibilidade e a iluminação pública; os impostos entram na base. Em condições especiais, o desconto pode chegar a até 35%, conforme análise da fatura e condições da proposta. O percentual final é confirmado após a análise da fatura.",
  },
  {
    q: "Minha conta é menor que 1.000 kWh/mês. Posso participar?",
    a: "Nosso foco são contas a partir de 1.000 kWh/mês. Fora da Bahia, também analisamos contas menores, a partir de R$ 450 por mês, com desconto de 15% sobre a parte compensável — em Goiás, 20% a partir de R$ 450. Na Bahia, o atendimento é somente via parceiro Altis e apenas a partir de 1.000 kWh/mês — abaixo disso não há oferta. Envie sua conta para comercial@pyxenergia.com ou pelo WhatsApp para receber uma avaliação sem compromisso.",
  },
];

export type Faq = { q: string; a: string };

export function faqByQuestion(question: string): Faq {
  const found = FAQS.find((item) => item.q === question);
  if (!found) throw new Error(`FAQ ausente: ${question}`);
  return found;
}

export function faqPageJsonLd(items: readonly Faq[]) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: items.map((faq) => ({
      "@type": "Question",
      name: faq.q,
      acceptedAnswer: {
        "@type": "Answer",
        text: faq.a,
      },
    })),
  };
}

export function breadcrumbJsonLd(items: readonly { name: string; path: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      item: item.path === "/" ? "https://pyxenergia.com/" : `https://pyxenergia.com${item.path}`,
    })),
  };
}
