// O que as telas de conversa mostram, calculado a partir da API. Arquivo puro (sem React):
// testado com `node --test`.
import type { Conversation, Message, Perfil } from "@workspace/api-client-react";
import type { Tom } from "../../componentes/Etiqueta.tsx";
import { ehCanalNaoConfigurado } from "../../lib/canal.ts";
import { mensagemDoErro, statusDoErro } from "../../lib/erros.ts";
import { haQuantoTempo, telefone } from "../../lib/formato.ts";
import { pode } from "../../lib/permissoes.ts";

export interface Situacao {
  rotulo: string;
  tom: Tom;
}
export interface LinhaDaConversa {
  titulo: string;
  detalhe: string;
  situacao: Situacao;
  aguardando: boolean;
}
export interface AutorDaMensagem {
  autor: "cliente" | "robo" | "equipe";
  lado: "esquerda" | "direita";
  rotulo: string;
}
export interface DiaDeMensagens<M> {
  chave: string;
  rotulo: string;
  mensagens: M[];
}

const FUSO = "America/Recife";
const VAZIO = "—";
// en-CA dá AAAA-MM-DD, que serve de chave do dia (e ordena como texto).
const chaveDoDia = new Intl.DateTimeFormat("en-CA", { timeZone: FUSO, year: "numeric", month: "2-digit", day: "2-digit" });
const diaPorExtenso = new Intl.DateTimeFormat("pt-BR", { timeZone: FUSO, day: "2-digit", month: "2-digit", year: "numeric" });
const UM_DIA_MS = 24 * 60 * 60 * 1000;

export function canalDaConversa(c: Pick<Conversation, "channel">): string {
  return c.channel === "whatsapp" ? "WhatsApp" : "Chat do site";
}

/** O nome do contato; sem nome, o telefone (WhatsApp) ou "Visitante do site" (a chave do site não é telefone). */
export function tituloDaConversa(c: Pick<Conversation, "displayName" | "contactKey" | "channel">): string {
  const nome = c.displayName?.trim();
  if (nome) return nome;
  return c.channel === "whatsapp" ? telefone(c.contactKey) : "Visitante do site";
}

export function situacaoDaConversa(status: Conversation["status"]): Situacao {
  if (status === "humano") return { rotulo: "Atendente", tom: "ambar" };
  if (status === "encerrada") return { rotulo: "Encerrada", tom: "neutro" };
  return { rotulo: "Robô", tom: "verde" };
}

/** A última palavra foi do cliente e ainda não respondemos (a API não traz "não lida"; isto é o que dá para saber). */
export function aguardandoResposta(c: Pick<Conversation, "status" | "lastInboundAt" | "lastOutboundAt">): boolean {
  if (c.status === "encerrada" || !c.lastInboundAt) return false;
  const entrada = new Date(c.lastInboundAt).getTime();
  if (Number.isNaN(entrada)) return false;
  if (!c.lastOutboundAt) return true;
  const saida = new Date(c.lastOutboundAt).getTime();
  return Number.isNaN(saida) || entrada > saida;
}

export function linhaDaConversa(c: Conversation, agora: Date = new Date()): LinhaDaConversa {
  const canal = canalDaConversa(c);
  return {
    titulo: tituloDaConversa(c),
    detalhe: c.lastInboundAt ? `${canal} · ${haQuantoTempo(c.lastInboundAt, agora)}` : canal,
    situacao: situacaoDaConversa(c.status),
    aguardando: aguardandoResposta(c),
  };
}

/** Quem escreveu e de que lado a bolha fica: o cliente à esquerda, robô e equipe à direita. */
export function autorDaMensagem(m: Pick<Message, "direction" | "fromAgent">): AutorDaMensagem {
  if (m.direction === "entrada") return { autor: "cliente", lado: "esquerda", rotulo: "Cliente" };
  return m.fromAgent
    ? { autor: "robo", lado: "direita", rotulo: "Robô" }
    : { autor: "equipe", lado: "direita", rotulo: "Equipe" };
}

/** Agrupa pela data (fuso de Recife) mantendo a ordem de chegada: "Hoje", "Ontem" ou `02/12/2026`. */
export function agruparPorDia<M extends Pick<Message, "createdAt">>(
  mensagens: M[],
  agora: Date = new Date(),
): DiaDeMensagens<M>[] {
  const hoje = chaveDoDia.format(agora);
  const ontem = chaveDoDia.format(new Date(agora.getTime() - UM_DIA_MS));
  const grupos: DiaDeMensagens<M>[] = [];
  for (const mensagem of mensagens) {
    const data = new Date(mensagem.createdAt);
    const valida = !Number.isNaN(data.getTime());
    const chave = valida ? chaveDoDia.format(data) : "invalida";
    const ultimo = grupos[grupos.length - 1];
    if (ultimo && ultimo.chave === chave) {
      ultimo.mensagens.push(mensagem);
      continue;
    }
    const rotulo = !valida ? VAZIO : chave === hoje ? "Hoje" : chave === ontem ? "Ontem" : diaPorExtenso.format(data);
    grupos.push({ chave, rotulo, mensagens: [mensagem] });
  }
  return grupos;
}

/**
 * O que a pessoa vê na conversa. Quem não pode enviar (vendedor) não recebe o campo nem a alternância:
 * ausentes, não desabilitados. Em somente leitura (assinatura vencida) o administrador vê, apagados.
 */
export function controlesDaConversa(
  perfil: Perfil,
  somenteLeitura: boolean,
): { mostrarCampo: boolean; mostrarAlternar: boolean; desabilitar: boolean } {
  const podeEnviar = pode(perfil, "conversa.enviar");
  return { mostrarCampo: podeEnviar, mostrarAlternar: podeEnviar, desabilitar: somenteLeitura };
}

/** A troca robô ↔ atendente: o que o botão diz e o corpo do PATCH (mesma regra do painel antigo). */
export function alternancia(c: Pick<Conversation, "botEnabled">): {
  rotulo: string;
  corpo: { botEnabled: boolean; status: "bot" | "humano" };
} {
  return c.botEnabled
    ? { rotulo: "Assumir conversa", corpo: { botEnabled: false, status: "humano" } }
    : { rotulo: "Devolver ao robô", corpo: { botEnabled: true, status: "bot" } };
}

/** O texto a enviar (sem espaços nas pontas), ou null quando não há o que enviar. */
export function textoParaEnviar(rascunho: string): string | null {
  const texto = rascunho.trim();
  return texto === "" ? null : texto;
}

/** A recusa do envio em português, para mostrar junto do campo (o texto digitado não se perde). */
export function mensagemDoEnvio(erro: unknown): string {
  // O aviso do topo já explica o canal por extenso; junto do campo basta dizer que nada saiu.
  if (ehCanalNaoConfigurado(erro)) return "Mensagem não enviada: a empresa não tem número de WhatsApp configurado. O texto continua no campo.";
  if (statusDoErro(erro) === 502) {
    return "O WhatsApp não aceitou a mensagem agora. O texto continua no campo; tente de novo em instantes.";
  }
  return mensagemDoErro(erro);
}

/**
 * O texto da lista vazia. O vendedor só vê as conversas dos leads da carteira dele, e o lead que
 * chega pelo site ou pelo WhatsApp nasce sem responsável: a ele não se promete o que não vem.
 */
export function textoDaListaVazia(perfil: Perfil): string {
  if (perfil === "administrador") return "Elas aparecem assim que alguém falar no site ou no WhatsApp.";
  return "Aqui aparecem as conversas dos leads da sua carteira. Quem chega pelo site ou pelo WhatsApp fica com o administrador até ele passar o lead para alguém.";
}
