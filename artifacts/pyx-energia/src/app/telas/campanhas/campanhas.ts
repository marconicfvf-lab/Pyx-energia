// O que a tela de campanhas mostra e decide, a partir da API. Arquivo puro (sem React):
// testado com `node --test`. As regras de verdade (horário, limite diário, opt-out, modelo)
// ficam no servidor; aqui só se conta, se rotula e se escreve em português.
import type {
  Campaign,
  CampaignStatus,
  Contact,
  ContactImportResult,
  ContactStatus,
  DispatchResult,
} from "@workspace/api-client-react";
import type { Tom } from "../../componentes/Etiqueta.tsx";

export interface ModeloPronto {
  nome: string;
  mensagem: string;
}
export interface ContagemDeSituacao {
  situacao: ContactStatus;
  rotulo: string;
  tom: Tom;
  total: number;
}
export interface Progresso {
  total: number;
  /** Contatos que já saíram da fila (enviado, respondeu, inválido, opt-out, falhou). */
  trabalhados: number;
  /** Contatos na fila (situação "novo"): os que ainda vão receber a mensagem. */
  naFila: number;
  percentual: number;
}
export type TipoDeAcao = "ativar" | "pausar" | "retomar" | "reativar";
export interface AcaoDeStatus {
  tipo: TipoDeAcao;
  rotulo: string;
  novoStatus: CampaignStatus;
}
export interface Confirmacao {
  titulo: string;
  texto: string;
  rotuloConfirmar: string;
}

function plural(n: number, singular: string, varios: string): string {
  return `${n} ${n === 1 ? singular : varios}`;
}

/** A mensagem que já vem preenchida ao criar uma campanha (o nome da empresa vem da marca). */
export function modeloPadrao(empresa: string): string {
  return `Oi {{nome}}, aqui é a Sofia da ${empresa}. Em {{cidade}} já reduzimos a conta de luz de vários clientes sem obra e sem investimento. Quer que eu simule quanto {{negocio}} economizaria?`;
}

/** Os modelos por segmento (mesmo texto do painel antigo, com o nome da empresa da marca). */
export function modelosProntos(empresa: string): ModeloPronto[] {
  return [
    {
      nome: "Farmácias",
      mensagem: `Oi {{nome}}, tudo bem? Aqui é da ${empresa}. Redes de farmácia em {{cidade}} estão reduzindo até 40% da conta de luz com energia solar por assinatura, sem obra e sem investimento. Posso fazer uma simulação para {{negocio}}? Responda SIM.`,
    },
    {
      nome: "Clínicas",
      mensagem: `Oi {{nome}}, tudo bem? Aqui é da ${empresa}. Clínicas em {{cidade}} estão reduzindo até 40% da conta de luz com energia solar por assinatura, sem obra e sem investimento. Posso fazer uma simulação para {{negocio}}? Responda SIM.`,
    },
    {
      nome: "Mercadinhos",
      mensagem: `Oi {{nome}}, tudo bem? Aqui é da ${empresa}. Supermercados e mercadinhos em {{cidade}} estão reduzindo até 40% da conta de luz — freezer e câmara fria ligados 24h pesam muito. Sem obra e sem investimento. Posso simular para {{negocio}}? Responda SIM.`,
    },
  ];
}

const SITUACOES: Record<ContactStatus, { rotulo: string; tom: Tom }> = {
  novo: { rotulo: "Na fila", tom: "neutro" },
  enviado: { rotulo: "Enviados", tom: "verde" },
  respondeu: { rotulo: "Responderam", tom: "verde" },
  falhou: { rotulo: "Falharam", tom: "vermelho" },
  invalido: { rotulo: "Inválidos", tom: "vermelho" },
  optout: { rotulo: "Saíram da lista (opt-out)", tom: "ambar" },
};
const ORDEM_DAS_SITUACOES = Object.keys(SITUACOES) as ContactStatus[];

/** Quantos contatos há em cada situação (só as que existem), na ordem do fluxo da campanha. */
export function contagemPorSituacao(contatos: Pick<Contact, "status">[]): ContagemDeSituacao[] {
  const totais = new Map<ContactStatus, number>();
  for (const c of contatos) totais.set(c.status, (totais.get(c.status) ?? 0) + 1);
  return ORDEM_DAS_SITUACOES.filter((s) => totais.has(s)).map((situacao) => ({
    situacao,
    ...SITUACOES[situacao],
    total: totais.get(situacao) ?? 0,
  }));
}

export function progressoDaCampanha(contatos: Pick<Contact, "status">[]): Progresso {
  const total = contatos.length;
  const naFila = contatos.filter((c) => c.status === "novo").length;
  const trabalhados = total - naFila;
  return { total, trabalhados, naFila, percentual: total === 0 ? 0 : Math.floor((trabalhados / total) * 100) };
}

export function situacaoDaCampanha(status: CampaignStatus): { rotulo: string; tom: Tom } {
  switch (status) {
    case "ativa":
      return { rotulo: "Ativa", tom: "verde" };
    case "pausada":
      return { rotulo: "Pausada", tom: "ambar" };
    case "concluida":
      return { rotulo: "Concluída", tom: "neutro" };
    default:
      return { rotulo: "Rascunho", tom: "neutro" };
  }
}

/** A troca de situação que o botão da campanha faz (o painel antigo alternava ativa ↔ pausada). */
export function acaoDeStatus(status: CampaignStatus): AcaoDeStatus {
  switch (status) {
    case "ativa":
      return { tipo: "pausar", rotulo: "Pausar", novoStatus: "pausada" };
    case "pausada":
      return { tipo: "retomar", rotulo: "Retomar", novoStatus: "ativa" };
    case "concluida":
      return { tipo: "reativar", rotulo: "Reativar", novoStatus: "ativa" };
    default:
      return { tipo: "ativar", rotulo: "Ativar", novoStatus: "ativa" };
  }
}

export function resumoDosLimites(
  c: Pick<Campaign, "dailyLimit" | "minIntervalSeconds" | "windowStartHour" | "windowEndHour">,
): string {
  return `até ${c.dailyLimit} envios por dia · 1 a cada ${c.minIntervalSeconds} s · das ${c.windowStartHour}h às ${c.windowEndHour}h`;
}

/** Por que "Disparar" está apagado, ou null quando pode (o servidor só dispara campanha ativa com fila). */
export function motivoDeNaoDisparar(status: CampaignStatus, naFila: number): string | null {
  if (status === "pausada") return "A campanha está pausada. Retome para disparar.";
  if (status === "rascunho") return "A campanha é um rascunho. Ative para disparar.";
  if (status === "concluida") return "A campanha está concluída: todos os contatos já foram trabalhados.";
  if (naFila === 0) return "Não há contatos na fila. Importe contatos para disparar.";
  return null;
}

const CAUTELAS = "O envio respeita o horário comercial, o limite diário e quem pediu para sair.";

/** O que a folha de confirmação diz: quantos contatos vão receber a mensagem. */
export function confirmacaoDaAcao(tipo: TipoDeAcao | "disparar", campanha: string, naFila: number): Confirmacao {
  const fila = plural(naFila, "contato", "contatos");
  switch (tipo) {
    case "disparar":
      return {
        titulo: `Disparar "${campanha}"?`,
        texto: `Sai 1 mensagem agora, para o próximo contato da fila (${fila} ainda ${naFila === 1 ? "não recebeu" : "não receberam"}). ${CAUTELAS}`,
        rotuloConfirmar: "Disparar agora",
      };
    case "pausar":
      return {
        titulo: `Pausar "${campanha}"?`,
        texto: `O envio automático para. ${fila} continuam na fila. Nenhuma mensagem sai enquanto a campanha estiver pausada.`,
        rotuloConfirmar: "Pausar campanha",
      };
    default: {
      const verbo = tipo === "retomar" ? "Retomar" : tipo === "reativar" ? "Reativar" : "Ativar";
      return {
        titulo: `${verbo} "${campanha}"?`,
        texto: `O envio automático começa: uma mensagem por vez, para ${fila} na fila, sem precisar de novo clique. ${CAUTELAS}`,
        rotuloConfirmar: `${verbo} campanha`,
      };
    }
  }
}

/** O resultado do disparo em português (o servidor já manda o motivo em português). */
export function mensagemDoDisparo(r: DispatchResult): string {
  if (r.sent > 0) {
    const resto =
      r.remaining === 0
        ? "Não há mais contatos na fila."
        : r.remaining === 1
          ? "Resta 1 contato na fila."
          : `Restam ${r.remaining} contatos na fila.`;
    return `Mensagem enviada. ${resto}`;
  }
  const motivo = r.reason?.trim().replace(/\.$/, "");
  return motivo ? `Nada foi enviado: ${motivo}.` : "Nada a enviar agora.";
}

export function mensagemDaImportacao(r: ContactImportResult): string {
  return [
    plural(r.imported, "importado", "importados"),
    plural(r.duplicates, "duplicado", "duplicados"),
    plural(r.invalid, "inválido", "inválidos"),
    `${r.optedOut} em opt-out`,
  ].join(" · ") + ".";
}

/** Os mesmos mínimos do servidor (nome de 2 letras, mensagem de 10), com a mensagem junto do campo. */
export function validarCampanha(c: { nome: string; modelo: string }): { nome?: string; modelo?: string } {
  const erros: { nome?: string; modelo?: string } = {};
  if (c.nome.trim().length < 2) erros.nome = "Dê um nome à campanha (pelo menos 2 letras).";
  if (c.modelo.trim().length < 10) erros.modelo = "A mensagem precisa ter pelo menos 10 caracteres.";
  return erros;
}
