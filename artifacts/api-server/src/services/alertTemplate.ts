/**
 * Avisos internos da PYX (para o número de avisos) pela API oficial.
 *
 * A Meta só entrega texto livre dentro da janela de 24 horas que o próprio
 * destinatário abre ao escrever para a PYX. Fora dela, só um modelo aprovado
 * passa. O texto livre continua sendo a primeira tentativa (é o que funciona
 * hoje); o modelo só entra quando o provedor diz que a janela está fechada e
 * PYX_ALERT_TEMPLATE está preenchido. Sem modelo, nada muda.
 *
 * Modelo esperado na Meta (categoria Utilidade, idioma pt_BR), com 3 variáveis:
 *   "Aviso da PYX: {{1}} de {{2}}, telefone {{3}}. Abra o painel da PYX para ver os detalhes."
 */

export interface AlertSendResult {
  ok: boolean;
  providerMessageId?: string;
  error?: string;
}

export interface AlertFacts {
  /** Texto completo, enviado quando a janela está aberta (igual ao de hoje). */
  text: string;
  /** O que aconteceu, em poucas palavras: vira a variável {{1}} do modelo. */
  kind: string;
  name: string;
  phone: string;
}

export interface AlertTemplateConfig {
  name: string;
  language: string;
}

export interface AlertSenders {
  sendText: (text: string) => Promise<AlertSendResult>;
  sendTemplate: (template: Record<string, unknown>) => Promise<AlertSendResult>;
}

// Zapster devolve waba_conversation_window_closed; a Meta direto devolve 131047
// ("Re-engagement message"). Qualquer um quer dizer: só modelo passa.
const WINDOW_CLOSED = /waba_conversation_window_closed|131047|re-?engagement/i;

export function isWindowClosedError(error: string | undefined): boolean {
  return !!error && WINDOW_CLOSED.test(error);
}

/** A Meta recusa variável vazia, com quebra de linha, tab ou 4+ espaços seguidos. */
export function templateParam(value: string, fallback: string): string {
  const clean = value.replace(/[\r\n\t]+/g, " ").replace(/ {2,}/g, " ").trim();
  return (clean || fallback).slice(0, 200);
}

export function buildAlertTemplate(facts: AlertFacts, config: AlertTemplateConfig): Record<string, unknown> {
  return {
    name: config.name,
    language: config.language,
    components: [
      {
        type: "body",
        parameters: [
          { type: "text", text: templateParam(facts.kind, "novidade") },
          { type: "text", text: templateParam(facts.name, "cliente sem nome") },
          { type: "text", text: templateParam(facts.phone, "sem telefone") },
        ],
      },
    ],
  };
}

export interface AlertOutcome extends AlertSendResult {
  /** "text" quando foi como hoje; "template" quando precisou do modelo. */
  via?: "text" | "template";
}

export async function sendAlertWith(
  senders: AlertSenders,
  facts: AlertFacts,
  config: AlertTemplateConfig | null,
): Promise<AlertOutcome> {
  const first = await senders.sendText(facts.text);
  if (first.ok) return { ...first, via: "text" };
  if (!config || !isWindowClosedError(first.error)) return first;
  const second = await senders.sendTemplate(buildAlertTemplate(facts, config));
  if (second.ok) return { ...second, via: "template" };
  return { ok: false, error: `texto: ${first.error}; modelo: ${second.error}` };
}
