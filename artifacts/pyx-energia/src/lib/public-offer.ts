import { BrazilState } from "@workspace/api-client-react";

/** Estados em que o site diz que a PYX atende. A ordem segue o mapa da home. */
export const COVERED_STATES = [
  BrazilState.AL,
  BrazilState.BA,
  BrazilState.CE,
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
  "Alagoas, Bahia, Ceará, Pará, Pernambuco, Piauí e Rio Grande do Norte";

export const COVERAGE = [
  { uf: "AL", state: "Alagoas", distributor: "Equatorial Alagoas" },
  { uf: "BA", state: "Bahia", distributor: "Neoenergia Coelba" },
  { uf: "CE", state: "Ceará", distributor: "Enel Ceará" },
  { uf: "PA", state: "Pará", distributor: "Equatorial Pará" },
  { uf: "PE", state: "Pernambuco", distributor: "Neoenergia Pernambuco" },
  { uf: "PI", state: "Piauí", distributor: "Equatorial Piauí" },
  { uf: "RN", state: "Rio Grande do Norte", distributor: "Neoenergia Cosern" },
] as const;

export const STEPS = [
  {
    step: "01",
    title: "Assinatura digital",
    desc: "Analisamos sua conta atual (a partir de R$ 450) e criamos uma proposta personalizada. Quanto maior a conta, maior o desconto. A assinatura é feita online, com as nossas usinas parceiras.",
  },
  {
    step: "02",
    title: "Injeção de créditos",
    desc: "Usinas solares parceiras geram energia limpa e injetam na rede da concessionária. A PYX intermedeia a sua adesão a essas usinas, e os créditos são alocados diretamente no CPF ou CNPJ da unidade consumidora.",
  },
  {
    step: "03",
    title: "Economia no caixa",
    desc: "Você passa a receber duas faturas unificadas na mesma plataforma, e o desconto vai de 20% a 32%, conforme o valor da conta, e incide sobre a energia compensada.",
  },
];

export const TIERS: {
  label: string;
  percent: string;
  range: string;
  note: string;
  highlight?: boolean;
}[] = [
  { label: "R$ 450 até 10.000 kWh/mês", percent: "20%", range: "Conta a partir de R$ 450, até 10.000 kWh/mês", note: "Para casas, lojas, comércios e clínicas, em todos os estados." },
  { label: "10.000 a 20.000 kWh/mês", percent: "30%", range: "Consumo de 10.000 a 20.000 kWh/mês", note: "Para redes e empresas com várias unidades, em Pernambuco, Ceará e Bahia." },
  { label: "Acima de 20.000 kWh/mês", percent: "32%", range: "Consumo acima de 20.000 kWh/mês", note: "A maior economia, para quem soma contas altas, em Pernambuco, Ceará e Bahia.", highlight: true },
];

/** Texto já publicado na home e no simulador, reunido para as páginas locais. */
export const DISCOUNT_RULES =
  "O desconto depende do valor da conta: 20% para contas a partir de R$ 450 e até 10.000 kWh/mês, em todos os estados; em Pernambuco, Ceará e Bahia, 30% de 10.000 a 20.000 kWh/mês e 32% acima de 20.000 kWh/mês (na Bahia, só contas a partir de 1.000 kWh/mês), com contrato de 2 anos. Funcionários e clientes de empresas parceiras da PYX entram a partir de R$ 350, com 15%. Incide sobre a energia compensada — ficam de fora da base apenas a taxa mínima de disponibilidade e a iluminação pública; os impostos entram na base. O percentual final é confirmado após a análise da fatura.";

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
    a: "Nosso foco é o Nordeste: Alagoas, Bahia, Ceará, Pernambuco, Piauí e Rio Grande do Norte. Também atendemos o Pará, na área da Equatorial Pará.",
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
    a: "Você continuará conectado à sua distribuidora. A diferença é que a fatura da distribuidora virá zerada do consumo de energia (cobrando apenas taxas obrigatórias como iluminação pública), e a PYX faturará a energia consumida com o desconto aplicado. No total, a soma será menor que sua conta original.",
  },
  {
    q: "Em quanto tempo o desconto começa?",
    a: "O início depende dos prazos da distribuidora para cadastrar os créditos na sua unidade consumidora. A PYX acompanha todo o processo e avisa você assim que o desconto entrar na fatura.",
  },
  {
    q: "Posso cancelar quando quiser?",
    a: "O contrato é de 24 meses, contados do primeiro crédito na sua conta. Depois desse prazo, você pode sair a qualquer momento, sem multa, avisando com 90 dias de antecedência. A saída antes dos 24 meses tem multa, prevista no contrato.",
  },
  {
    q: "Qual desconto eu recebo?",
    a: "O desconto depende do valor da conta: 20% para contas a partir de R$ 450 e até 10.000 kWh/mês, em todos os estados; em Pernambuco, Ceará e Bahia, 30% de 10.000 a 20.000 kWh/mês e 32% acima de 20.000 kWh/mês (na Bahia, só contas a partir de 1.000 kWh/mês), com contrato de 2 anos. Funcionários e clientes de empresas parceiras da PYX entram a partir de R$ 350, com 15%. Incide sobre a energia compensada — ficam de fora da base apenas a taxa mínima de disponibilidade e a iluminação pública; os impostos entram na base. O percentual final é confirmado após a análise da fatura.",
  },
  {
    q: "Minha conta é menor que R$ 500. Posso participar?",
    a: "Nossa equipe analisa cada unidade consumidora para confirmar a elegibilidade e o benefício. Envie sua conta para comercial@pyxenergia.com ou pelo WhatsApp para receber uma avaliação sem compromisso.",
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
