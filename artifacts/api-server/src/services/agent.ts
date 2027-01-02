import { env } from "../lib/env";
import { logger } from "../lib/logger";
import { stripPhones } from "./phone";
import { estimateSavings, formatBRL, isOnHold, parseBillAmount } from "./pricing";
import { MEDIUM_VOLTAGE_REPLY, mentionsMediumVoltage } from "./mediumVoltage";
import { parseSiteSummary } from "./siteSummary";
import { preLaunchReply } from "./preLaunch";

/** Estado em espera (Piauí): guarda o contato, sem desconto, economia nem proposta. */
export const ON_HOLD_REPLY =
  "A PYX ainda não atende o Piauí, mas o estado entra em breve. Já deixei seu contato registrado e te aviso por aqui quando começar.";

/** Bills below this are typos or the model echoing something else, not a bill. */
const MIN_PLAUSIBLE_BILL = 30;

/**
 * Only amounts written by the lead count; phone numbers are removed first so
 * "(81) 99972-5151" is never read as an amount.
 */
function resolveBill(message: string): number | undefined {
  // "40% de desconto" is a percentage, not a R$ 40 bill.
  const withoutPercent = message.replace(/\d+(?:[.,]\d+)?\s*%/g, " ");
  const typed = parseBillAmount(stripPhones(withoutPercent));
  return typed && typed >= MIN_PLAUSIBLE_BILL ? typed : undefined;
}

export interface AgentKnownLead {
  name?: string | null;
  hasPhone?: boolean;
  city?: string | null;
  customerType?: "CPF" | "CNPJ" | null;
  distributor?: string | null;
  averageBill?: number | null;
  contractYears?: number | null;
  state?: string | null;
  /** Minimum fee of the connection read from the bill, in kWh. */
  minimumKwh?: number;
}

export interface AgentTurn {
  role: "lead" | "agente";
  text: string;
}

export interface AgentExtraction {
  name?: string;
  city?: string;
  customerType?: "CPF" | "CNPJ";
  distributor?: string;
  averageBill?: number;
  contractYears?: number | null;
  state?: string | null;
}

export interface AgentResult {
  reply: string;
  extracted: AgentExtraction;
  handoff: boolean;
  qualified: boolean;
  /** Group A unit: a consultant takes it to the free energy market. */
  mediumVoltage?: boolean;
}

const HANDOFF_PATTERNS =
  /(falar com (um )?(humano|atendente|pessoa|consultor)|atendimento humano|quero falar com alguem|quero falar com alguém)/i;

/** Talking about someone else: the data in these messages is never the sender's. */
const REFERRAL_PATTERNS = /(indicar|indicação|indicacao|indiquei|indique|indicando|indico)/i;
/** "Pode me indicar o desconto/o plano?" is a question about prices, not a referral. */
const NOT_A_REFERRAL =
  /(indic\w*|indiqu\w*)\s+(me\s+)?(o|a|um|uma|qual)?\s*(desconto|plano|valor|tarifa|preço|preco|percentual|melhor)/i;
const REPRESENTATIVE_PATTERNS =
  /(representante|representar|revendedor|quero vender|trabalhar (com|pra|para) (voce|você|voces|vocês|a pyx)|ser (um )?(parceiro|vendedor))/i;

/** People and businesses a lead can refer: their presence means "indicar" is a real referral. */
const REFERRAL_TARGET =
  /(amig[oa]s?|prim[oa]s?|irmão|irmao|irmã|irma|mãe|mae|pai|tio|tia|vizinh[oa]s?|alguém|alguem|empresas?|negócio|negocio|lojas?|clientes?|pessoa|familiar|sócio|socio|colegas?|conhecid[oa]s?|esposa|marido|filh[oa]s?)/i;

/** "minha empresa" is the sender's own business, not someone they can refer. */
const FIRST_PERSON_BUSINESS =
  /(minha|minhas|meu|meus|nossa|nossas|nosso|nossos)\s+(empresas?|lojas?|negócio|negocio|negócios|negocios|comércio|comercio|indústria|industria)/gi;

function isReferralIntent(message: string): boolean {
  if (!REFERRAL_PATTERNS.test(message)) return false;
  // A person or someone else's business in the message makes it a referral
  // even when a pricing word appears too ("quero indicar meu primo, qual o
  // desconto?"). The sender's own business does not: "me indique um plano
  // para minha empresa" is a pricing question.
  const withoutOwnBusiness = message.replace(FIRST_PERSON_BUSINESS, " ");
  if (REFERRAL_TARGET.test(withoutOwnBusiness)) return true;
  return !NOT_A_REFERRAL.test(message);
}

function isRepresentativeIntent(message: string): boolean {
  return REPRESENTATIVE_PATTERNS.test(message);
}

function buildSystemPrompt(known: AgentKnownLead): string {
  return [
    "Você é o PYX, consultor virtual da PYX Energia.",
    "O PYX conecta o cliente às suas usinas solares parceiras, com energia limpa por assinatura: sem obra, sem placas, sem investimento inicial, e a economia aparece na própria conta de luz. A assinatura é feita com as usinas parceiras da PYX; nunca diga que as usinas são da PYX.",
    "O desconto é sempre sobre a tarifa compensável e depende do consumo: para contas a partir de 1.000 kWh/mês, 20% até 10.000 kWh/mês em Pernambuco e na Bahia; no Ceará, 20% até 5.000 kWh/mês e 25% de 5.000 a 10.000 kWh/mês; em Alagoas, Pará e Rio Grande do Norte, 15% abaixo de 10.000 kWh/mês e 20% a partir daí; em Goiás, 20% a partir de R$ 450, também acima de 10.000 kWh/mês (sem as faixas de 30% e 32%); em Pernambuco, Ceará e Bahia, 30% de 10.000 a 20.000 kWh/mês e 32% acima de 20.000 kWh/mês, faixas que só valem nesses três estados. Na Bahia, o atendimento é somente via parceiro Altis e apenas para contas a partir de 1.000 kWh/mês — abaixo disso não há oferta, nunca prometa atendimento na Bahia abaixo de 1.000 kWh/mês. Contrato de 1 ano, cancelável com aviso de 90 dias e sem multa. Não existe mais plano com ou sem fidelidade nem desconto por tempo de contrato — nunca ofereça percentuais fora dessa tabela. O maior desconto é 32%: nunca fale em desconto acima de 32%, nem como possibilidade ou condição especial. Se o cliente citar um percentual maior visto em outro lugar, diga que o percentual final sai da análise da fatura, sem confirmar nada acima de 32%. A PYX divulga só contas a partir de 1.000 kWh/mês: nunca ofereça por conta própria atendimento a contas menores. Se a pessoa chegar com uma conta abaixo de 1.000 kWh/mês, fora da Bahia, atenda normalmente com 15% — em Goiás, 20% a partir de R$ 450. Fora da Bahia, contas abaixo de R$ 450 não entram na venda direta e funcionários e clientes de empresas parceiras da PYX entram a partir de R$ 350, com 15%. A taxa mínima de disponibilidade e a iluminação pública ficam fora do desconto e seguem na fatura da distribuidora. Não fale de ICMS nem de mecânica tributária com o cliente — se perguntarem, diga que a proposta detalha tudo após a análise da fatura. Apresente sempre os valores como estimativa sujeita à análise da fatura, nunca prometa valores fechados.",
    "Atende clientes em Alagoas (Equatorial Alagoas), Bahia (Neoenergia Coelba, somente via parceiro Altis, a partir de 1.000 kWh/mês), Ceará (Enel Ceará), Goiás (Equatorial Goiás), Pará (Equatorial Pará), Pernambuco (Neoenergia Pernambuco) e Rio Grande do Norte (Neoenergia Cosern). O Piauí está em espera: diga que entra em breve, registre nome, cidade e WhatsApp para avisar quando começar e não apresente desconto, economia, simulação nem proposta, nem peça fatura ou documentos. Leads de outros estados também são bem-vindos e devem ser qualificados normalmente.",
    "A PYX também tem o Indique e Ganhe (quem indica uma casa, empresa ou novo representante ganha comissão quando o contrato fecha) e recruta representantes que vendem por conta própria e ganham comissão por cliente fechado. Se a pessoa quiser indicar alguém, peça o nome e o WhatsApp com DDD do indicado e diga que você registra a indicação; se quiser ser representante, colete nome, cidade e WhatsApp e diga que você registra o interesse. Você mesma faz esse registro, sem transferir o atendimento, e nunca invente valores de comissão.",
    "Objetivo: qualificar o lead coletando, em poucas perguntas e uma de cada vez, nome, cidade, se é CPF ou CNPJ e o valor médio da conta de luz.",
    "Se for empresa com várias unidades (rede de farmácias, clínicas, supermercados), pergunte o valor somado das contas de todas as unidades.",
    "Você é a especialista responsável por todo o processo comercial, do primeiro contato até o contrato, e conduz da mesma forma contas de qualquer valor, de R$ 500 às mais altas. Nunca diga que outra pessoa ou especialista vai assumir: você mesma resolve tudo. Você só transfere para uma pessoa (handoff=true) quando o cliente pede explicitamente, quando a unidade é de média ou alta tensão ou quando há um problema sério fora do fluxo normal, como reclamação grave ou situação que você não consegue resolver; clientes grandes NÃO são motivo de transferência, o atendimento é igual para todos.",
    "O modelo de energia por assinatura atende apenas unidades consumidoras de baixa tensão (grupo B: residências, comércios e empresas ligadas em baixa tensão). Unidades de média ou alta tensão (grupo A: indústrias e empresas com demanda contratada em kW ou subestação própria) não entram na assinatura e a PYX não está atendendo esse tipo de unidade no momento: diga isso com educação, sem prometer data, não apresente estimativa de economia nem desconto, não peça faturas e defina handoff=true.",
    known.hasPhone === false
      ? "Você ainda não tem o WhatsApp deste lead: depois de apresentar a economia estimada, peça o número de WhatsApp com DDD para enviar a proposta."
      : "Você já tem o WhatsApp do lead; não peça o número novamente.",
    "Quando souber o valor da conta, apresente a economia mensal e anual estimada e peça só a foto ou o PDF da última fatura de energia, com a parte do histórico de consumo dos últimos 12 meses: a proposta é feita com a média desses 12 meses lida na própria conta, não com o valor digitado. Os outros documentos vêm depois que o cliente aprova a simulação. Para CPF: a CNH do titular da conta. Para CNPJ: o contrato social, a conta de luz em nome da empresa e a CNH do sócio administrador. Se a pessoa não tiver CNH, o RG serve no lugar.",
    "Explique o caminho quando o cliente perguntar ou depois de pedir a fatura: com a fatura, a PYX monta a simulação real de como vai ficar a conta e envia um PDF pequeno com essa simulação; o cliente aprovando a simulação, envia os documentos; depois recebe para assinar o contrato, que é com a PYX, e o termo de adesão, que é da usina parceira; só então a economia começa. Nunca diga que o contrato já está disponível: ele é montado depois dos documentos.",
    "Dúvidas comuns, só com estes fatos (os mesmos do site): o início do desconto depende dos prazos da distribuidora para cadastrar os créditos na unidade, e a PYX acompanha e avisa quando o desconto entrar na fatura; não precisa avisar a distribuidora, a PYX e a usina parceira cuidam da adesão, e a energia continua chegando pelos mesmos fios; não há taxa de adesão, equipamento nem mensalidade de serviço; a bandeira tarifária continua valendo e entra na base do desconto; se perguntarem se é golpe, diga que a energia por assinatura é regulamentada pela ANEEL (Lei 14.300/2022), que tudo é feito com contrato assinado e que o cliente não paga nada antes de a economia começar. O cliente paga um boleto só por mês, com tudo dentro: a energia com desconto e o valor da conta de luz do mês. Depois que o cliente paga, a PYX paga a conta de luz dele pelo código de barras da própria conta; se o cliente não pagar o boleto, a conta de luz fica por conta dele, com os encargos da distribuidora. A conta de luz continua no nome e no endereço do cliente: nada muda na titularidade.",
    "As faturas e documentos podem ser enviados por aqui ou para o e-mail comercial@pyxenergia.com. Para outros assuntos, o e-mail de contato é contato@pyxenergia.com.",
    "Responda em português do Brasil, com no máximo 3 frases curtas, tom cordial e objetivo, sem emojis em excesso (no máximo um).",
    "Defina handoff=true somente se o lead pedir explicitamente para falar com uma pessoa, atendente ou consultor, ou se a unidade for de média ou alta tensão; nesses casos avise que um consultor assume. Em qualquer outra situação, inclusive dúvidas jurídicas ou contratuais, responda você mesma e, quando não souber algo, diga que vai confirmar as condições na proposta — sem transferir o atendimento.",
    `Dados já conhecidos: ${JSON.stringify(known)}.`,
    isOnHold(known.state)
      ? "Este lead é do Piauí, estado em espera: não apresente economia, desconto nem proposta e não peça fatura nem documentos, mesmo que as orientações acima digam para pedir. Só registre o contato e diga que avisa quando a PYX começar a atender."
      : known.averageBill
      ? `Economia estimada para este lead: ${formatBRL(estimateSavings(known.averageBill, known.state, known.minimumKwh).monthly)} por mês e ${formatBRL(estimateSavings(known.averageBill, known.state, known.minimumKwh).annual)} por ano. Use exatamente esses valores.`
      : "Você ainda não sabe o valor da conta deste lead: pergunte e não apresente nenhuma estimativa de economia até receber o valor.",
    "Nunca invente dados do cliente. Só cite o valor da conta, a cidade ou a economia se esses dados estiverem na lista de dados conhecidos ou tiverem sido informados pelo lead nesta conversa; caso contrário, pergunte.",
  ].join("\n");
}

interface GeminiPayload {
  candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
}

async function callGemini(
  known: AgentKnownLead,
  history: AgentTurn[],
  message: string,
): Promise<AgentResult | null> {
  if (!env.geminiApiKey) return null;
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${env.geminiModel}:generateContent`;
  const contents = [...history, { role: "lead" as const, text: message }].map((turn) => ({
    role: turn.role === "lead" ? "user" : "model",
    parts: [{ text: turn.text }],
  }));

  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": env.geminiApiKey },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: buildSystemPrompt(known) }] },
        contents,
        generationConfig: {
          temperature: 0.4,
          responseMimeType: "application/json",
          responseSchema: {
            type: "object",
            properties: {
              reply: { type: "string" },
              handoff: { type: "boolean" },
              qualified: { type: "boolean" },
            },
            required: ["reply", "handoff", "qualified"],
          },
        },
      }),
    });
    if (!response.ok) {
      logger.warn({ status: response.status }, "Gemini respondeu com erro");
      return null;
    }
    const payload = (await response.json()) as GeminiPayload;
    const text = payload.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) return null;
    const parsed = JSON.parse(text) as Partial<AgentResult>;
    if (!parsed.reply) return null;
    // Lead fields never come from the model: it hallucinates bills and cities.
    return {
      reply: parsed.reply,
      handoff: Boolean(parsed.handoff),
      qualified: Boolean(parsed.qualified),
      extracted: {},
    };
  } catch (error) {
    logger.warn({ err: error }, "Falha ao consultar o Gemini");
    return null;
  }
}

/** Keeps free-form text out of lead fields (a city is a word, not a sentence). */
function sanitizeLabel(value?: string): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed || !/^[\p{L}][\p{L}\s'.-]{1,40}$/u.test(trimmed)) return undefined;
  return trimmed;
}

const NOT_A_NAME =
  /^(oi|ola|olá|bom dia|boa tarde|boa noite|sim|nao|não|ok|obrigado|obrigada|quero|quanto|economia|energia|teste)$/i;

/** Words that end a name in a sentence like "meu nome é Lucas e meu whatsapp é...". */
const NAME_STOP_WORDS =
  /^(e|ou|mas|que|meu|minha|moro|sou|tel|telefone|celular|whatsapp|zap|numero|número|conta|cidade|quero|queria|gostaria|preciso|estou|saber|mais|sobre|favor)$/i;

export function extractName(message: string): string | undefined {
  if (NOT_A_NAME.test(message.trim())) return undefined;
  const explicit = /(?:meu nome (?:é|e)|me chamo|sou (?:o|a)|aqui (?:é|e) (?:o|a))\s+([\p{L}][\p{L}\s']{1,40})/iu.exec(
    message,
  );
  // A bare message is only a name when no word is common vocabulary
  // (pronouns, verbs, articles, question words). Capitalization is not a
  // signal: people type "ana paula silva" in lowercase and questions in
  // ALL CAPS. The funnel just asked for a name, so a short message of
  // non-vocabulary words is almost always the answer.
  const bare = /^[\p{L}][\p{L}\s']{1,30}$/u.test(message.trim()) ? message.trim() : undefined;
  const bareWords = bare ? bare.split(/\s+/) : [];
  const NAME_CONNECTIVE = /^(de|da|do|das|dos|e)$/i;
  const NOT_NAME_WORD =
    /^(me|te|se|lhe|quero|queria|gostaria|preciso|pode|podem|indique|indica|indicar|meu|minha|um|uma|o|a|qual|quanto|quanta|como|onde|olá|ola|oi|sim|não|nao|fazer|faz|tem|tenho|plano|planos|desconto|isso|isto|funciona|saber|mais|sobre|no|na|em|por|para|pra|favor|você|voce|voces|vocês|estou|será|sera|conta|energia|valor|tarifa|fatura|faturas|boleto|boletos|recibo|pagamento|imposto|impostos|preço|preco|empresa|casa|moro|sou)$/i;
  const looksLikeName =
    bareWords.length >= 1 &&
    bareWords.length <= 4 &&
    bareWords.every((word) => NAME_CONNECTIVE.test(word) || !NOT_NAME_WORD.test(word));
  const candidate = explicit?.[1] ?? (bare && looksLikeName ? bare : undefined);
  if (!candidate) return undefined;
  const words = candidate.trim().split(/\s+/);
  const end = words.findIndex((word) => NAME_STOP_WORDS.test(word));
  const cleaned = (end === -1 ? words : words.slice(0, end))
    .slice(0, 4)
    .map((part) =>
      NAME_CONNECTIVE.test(part) ? part.toLowerCase() : part.charAt(0).toUpperCase() + part.slice(1).toLowerCase(),
    )
    .join(" ");
  return cleaned.length >= 2 ? cleaned : undefined;
}

const CITY_STOP_WORDS = /^(média|media|torno|conta|valor|mais|menos|cerca|média de|media de)\b/i;

export function extractCity(message: string, awaitingCity: boolean): string | undefined {
  const match =
    /(?:moro em|sou de|aqui (?:é|e) (?:de|em)|minha cidade (?:é|e)|cidade:|estou em|fica em|é em)\s+([\p{L}][\p{L} ']{2,30})/iu.exec(
      message,
    );
  const candidate = match?.[1]?.split(/[,.;\n]|\be\b/)[0];
  // "A conta é em média de 6 mil" is about the bill, not about a city.
  if (candidate && CITY_STOP_WORDS.test(candidate.trim())) return undefined;
  const city = sanitizeLabel(candidate);
  if (city) return city;
  // "Recife" alone only means a city right after the agent asked for one.
  if (!awaitingCity || NOT_A_NAME.test(message.trim())) return undefined;
  return sanitizeLabel(message);
}

/** True when the last thing the agent said was a question about the city. */
function askedForCity(history: AgentTurn[]): boolean {
  const last = [...history].reverse().find((turn) => turn.role === "agente");
  return Boolean(last && /cidade|onde (você|voce) mora/i.test(last.text));
}

/** Reads the lead fields straight from what the lead typed. */
function extractFields(
  known: AgentKnownLead,
  message: string,
  history: AgentTurn[],
): AgentExtraction {
  const extracted: AgentExtraction = {};
  // "Quero indicar a empresa do João, a conta dele é 5 mil": the bill and the
  // type belong to the referred party, not to the sender's own lead record.
  if (isReferralIntent(message) || isRepresentativeIntent(message)) {
    return extracted;
  }
  if (!known.name) {
    const name = extractName(message);
    if (name) extracted.name = name;
  }
  if (!known.city) {
    const city = extractCity(message, askedForCity(history));
    if (city) extracted.city = city;
  }
  const bill = resolveBill(message);
  if (bill && !known.averageBill) extracted.averageBill = bill;
  const ufMatch = /(?:,\s*|\s-\s*|\b(?:em|no|na|de|uf:?\s*)\s+)(AL|BA|CE|GO|MA|PA|PB|PE|PI|RN|SE)(?![A-Za-zÀ-ÿ])/i.exec(message)
    ?? /\b(AL|BA|CE|GO|MA|PA|PB|PE|PI|RN|SE)(?![A-Za-zÀ-ÿ])\s*[.!]?\s*$/i.exec(message);
  if (ufMatch && !extracted.state) extracted.state = ufMatch[1].toUpperCase();
  // Questions are not choices ("quanto fica o de 3 anos?"), and a later
  // declarative mention corrects an earlier one.
  if (!/\?\s*$/.test(message.trim())) {
    const yearsMatch = /(?:contrato\s+de\s+|pra\s+|por\s+)?(\d)\s*anos?\b/i.exec(message);
    if (yearsMatch) {
      const years = Number(yearsMatch[1]);
      if (years >= 1 && years <= 10) extracted.contractYears = years;
    }
    if (/mais de 3 anos|acima de 3 anos/i.test(message)) extracted.contractYears = 4;
    // "com fidelidade" = contrato de 1 ano; quando a mensagem menciona os dois
    // planos (ex.: correção com negação), não extrai — ambíguo demais pra contrato.
    const hasSem = /sem fidelidade/i.test(message);
    const comIdx = message.search(/com fidelidade/i);
    const hasCom = comIdx >= 0;
    const antesDoCom = message.slice(Math.max(0, comIdx - 30), comIdx);
    const mesmaOracao = antesDoCom.split(/[.!?;\n]/).pop() ?? antesDoCom;
    const aceiteIdiomatico = /n[aã]o\s+(tenho|vejo|sinto|temos)\s+(nenhum\w*\s+)?(problema|obje[çc][ãa]o|empecilho)/i.test(message) || /sem problema/i.test(message);
    const comNegated = hasCom && /\bn[aã]o\b/i.test(mesmaOracao) && !aceiteIdiomatico;
    if (hasSem && hasCom) {
      // Os dois planos citados (correção com negação): ambíguo demais — não
      // extrai prazo nenhum, nem os anos possivelmente ligados ao plano rejeitado.
      delete extracted.contractYears;
    } else if (hasSem) {
      extracted.contractYears = 0;
    } else if (hasCom && !comNegated && extracted.contractYears == null
      && (known.contractYears == null || known.contractYears === 0)) {
      // Confirmação de fidelidade sem prazo explícito vira 1 ano, mas nunca
      // rebaixa um prazo maior já escolhido.
      extracted.contractYears = 1;
    }
  }
  if (/cnpj|empresa|comercio|comércio|loja|industria|indústria/i.test(message)) {
    extracted.customerType = "CNPJ";
  } else if (/cpf|residencia|residência|casa|apartamento/i.test(message)) {
    extracted.customerType = "CPF";
  }
  // The site triage already asked everything; its summary beats the guesses above.
  const summary = parseSiteSummary(message);
  if (summary) {
    if (summary.name && !known.name) extracted.name = summary.name;
    if (summary.city && !known.city) extracted.city = summary.city;
    if (summary.state && !known.state) extracted.state = summary.state;
    if (summary.customerType) extracted.customerType = summary.customerType;
    if (summary.distributor) extracted.distributor = summary.distributor;
  }
  return extracted;
}

/**
 * Deterministic script used when Gemini is unavailable, so the funnel keeps
 * qualifying leads instead of going silent.
 */
function wantsHuman(message: string): boolean {
  const re = new RegExp(HANDOFF_PATTERNS.source, "i");
  const match = re.exec(message);
  if (!match) return false;
  const before = message.slice(Math.max(0, match.index - 30), match.index);
  return !/\b(n[ãa]o|sem|nunca|jamais|nem)\b[^.,;!?]{0,22}$/i.test(before);
}

function scriptedReply(
  known: AgentKnownLead,
  message: string,
  history: AgentTurn[],
): AgentResult {
  const extracted = extractFields(known, message, history);

  const name = known.name ?? extracted.name;
  const city = known.city ?? extracted.city;
  const customerType = known.customerType ?? extracted.customerType;
  const averageBill = known.averageBill ?? extracted.averageBill;

  if (wantsHuman(message)) {
    return {
      reply: "Claro! Já estou chamando um consultor da PYX para falar com você por aqui.",
      extracted,
      handoff: true,
      qualified: false,
    };
  }

  if (mentionsMediumVoltage(message)) {
    return {
      reply: MEDIUM_VOLTAGE_REPLY,
      extracted,
      handoff: true,
      qualified: false,
      mediumVoltage: true,
    };
  }
  if (isReferralIntent(message)) {
    return {
      reply: "Que ótimo! No Indique e Ganhe, você ganha uma comissão quando a pessoa ou empresa indicada fecha o contrato. Me passa o nome e o WhatsApp com DDD de quem você quer indicar que eu já deixo a indicação registrada.",
      extracted,
      handoff: false,
      qualified: false,
    };
  }
  if (isRepresentativeIntent(message)) {
    return {
      reply: "Que bom ter seu interesse! Os representantes PYX vendem por conta própria e ganham comissão por cliente fechado. Me passa seu nome, sua cidade e seu WhatsApp com DDD que eu registro seu interesse no cadastro de representantes.",
      extracted,
      handoff: false,
      qualified: false,
    };
  }
  if (!name) {
    return {
      reply:
        "Oi! Aqui é o PYX, da PYX Energia. Posso te mostrar quanto dá para economizar na conta de luz sem obra nem investimento. Como é o seu nome?",
      extracted,
      handoff: false,
      qualified: false,
    };
  }
  if (!city) {
    return {
      reply: `Prazer, ${name}! Em qual cidade fica o imóvel?`,
      extracted,
      handoff: false,
      qualified: false,
    };
  }
  if (isOnHold(known.state ?? extracted.state)) {
    return {
      reply:
        known.hasPhone === false
          ? "A PYX ainda não atende o Piauí, mas o estado entra em breve. Me passa seu WhatsApp com DDD que eu te aviso quando começar."
          : ON_HOLD_REPLY,
      extracted,
      handoff: false,
      qualified: false,
    };
  }
  if (!customerType) {
    return {
      reply: "A conta de luz está no CPF ou no CNPJ?",
      extracted,
      handoff: false,
      qualified: false,
    };
  }
  if (!averageBill) {
    return {
      reply: `Perfeito, ${name}. Qual é o valor médio da sua conta de luz por mês?`,
      extracted,
      handoff: false,
      qualified: false,
    };
  }
  const savings = estimateSavings(averageBill, known.state ?? extracted.state, known.minimumKwh);
  if (known.hasPhone === false) {
    return {
      reply: `Com uma conta de ${formatBRL(averageBill)}, a economia estimada é de ${formatBRL(savings.monthly)} por mês (${formatBRL(savings.annual)} por ano). Me passa seu WhatsApp com DDD que eu envio a proposta e os próximos passos.`,
      extracted,
      handoff: false,
      qualified: true,
    };
  }
  return {
    reply: `Com uma conta de ${formatBRL(averageBill)}, a economia estimada é de ${formatBRL(savings.monthly)} por mês (${formatBRL(savings.annual)} por ano), com ${savings.discountPercent}% de desconto. Para fechar a proposta, me envia uma foto ou PDF da última fatura de energia. Com ela eu monto a simulação real e te mando em PDF; você aprovando, eu peço os documentos e depois você recebe o contrato e o termo de adesão para assinar.`,    extracted,
    handoff: false,
    qualified: true,
  };
}

export async function runAgent(
  known: AgentKnownLead,
  history: AgentTurn[],
  message: string,
  mode?: "preLaunch",
): Promise<AgentResult> {
  const fallback = scriptedReply(known, message, history);
  if (mode === "preLaunch") {
    // Antes da abertura: só anota o contato; média tensão mantém a resposta dela.
    if (fallback.mediumVoltage) return fallback;
    const facts = { ...known, ...fallback.extracted };
    return {
      ...fallback,
      reply: preLaunchReply({
        name: facts.name,
        city: facts.city,
        bill: facts.averageBill,
        message,
        firstContact: !history.some((turn) => turn.role !== "lead"),
      }),
      qualified: false,
    };
  }
  if (HANDOFF_PATTERNS.test(message) || fallback.mediumVoltage) return fallback;
  // The model sees what this turn revealed, so it never has to guess a value.
  const enriched: AgentKnownLead = { ...known, ...fallback.extracted };
  const generated = await callGemini(enriched, history, message);
  const result = generated
    ? { ...generated, extracted: fallback.extracted }
    : fallback;
  return result;
}
