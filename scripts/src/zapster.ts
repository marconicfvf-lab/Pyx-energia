// Operação da Zapster API pela linha de comando (um WhatsApp por instância).
//
//   pnpm --filter @workspace/scripts run zapster instancia
//   pnpm --filter @workspace/scripts run zapster webhook <url pública>
//   pnpm --filter @workspace/scripts run zapster enviar <número> <texto>
//
// Lê ZAPSTER_API_TOKEN e ZAPSTER_INSTANCE_ID do ambiente (ou do .env da raiz).
// O token nunca é impresso; a URL do webhook é impressa sem a parte "?token=".
// Contrato: https://developer.zapsterapi.com/pt-BR/v1/openapi/openapi.json

const API_URL = "https://api.zapsterapi.com/v1";
/**
 * Nome fixo e só do App PYX: o cadastro é atualizado, nunca duplicado. O
 * endereço de um webhook vale para a conta inteira, então nunca use aqui um
 * nome dividido com outra empresa ("integracao-agente-ia" atende a Fogo Zero).
 */
const WEBHOOK_NAME = "app-pyx";
const WEBHOOK_EVENTS = ["message.received", "message.sent"];

interface AccountWebhook {
  id: string;
  name: string;
  url: string;
  enabled: boolean;
  disabled_reason: string | null;
}

interface InstanceWebhook {
  id: string;
  name: string;
  enabled: boolean;
  events: string[];
}

interface Instance {
  id: string;
  name: string;
  status: "connected" | "disconnected" | "offline";
  connection_type: "unofficial" | "waba";
  webhooks?: InstanceWebhook[];
}

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    console.error(`Falta a variável ${name} (no ambiente ou no .env da raiz).`);
    process.exit(1);
  }
  return value;
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const response = await fetch(`${API_URL}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${required("ZAPSTER_API_TOKEN")}`,
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`${method} ${path} respondeu ${response.status}: ${text.slice(0, 500)}`);
  }
  return (text ? JSON.parse(text) : {}) as T;
}

function withoutQuery(url: string): string {
  return url.split("?")[0] ?? url;
}

async function showInstance(): Promise<void> {
  const instance = await call<Instance>("GET", `/wa/instances/${required("ZAPSTER_INSTANCE_ID")}`);
  console.log(`Instância: ${instance.name} (${instance.connection_type})`);
  console.log(`Situação: ${instance.status}`);
  for (const webhook of instance.webhooks ?? []) {
    console.log(
      `Webhook: ${webhook.name} | ${webhook.enabled ? "ligado" : "desligado"} | ${webhook.events.join(", ")}`,
    );
  }
}

async function upsertWebhook(url: string): Promise<void> {
  if (!/^https:\/\//.test(url)) {
    console.error("A URL do webhook precisa ser pública e começar com https://");
    process.exit(1);
  }
  const instanceId = required("ZAPSTER_INSTANCE_ID");
  const { webhooks } = await call<{ webhooks: AccountWebhook[] }>("GET", "/webhooks");
  const existing = webhooks.find((webhook) => webhook.name === WEBHOOK_NAME);

  if (!existing) {
    await call("POST", `/wa/instances/${instanceId}/webhooks`, {
      url,
      name: WEBHOOK_NAME,
      events: WEBHOOK_EVENTS,
    });
    console.log(`Webhook "${WEBHOOK_NAME}" criado em ${withoutQuery(url)}`);
    return;
  }

  // O endereço é da conta (vale para toda instância que usa este webhook);
  // os eventos são da ligação entre o webhook e esta instância.
  await call("PATCH", `/webhooks/${existing.id}`, { name: WEBHOOK_NAME, url, enabled: true });
  const instance = await call<Instance>("GET", `/wa/instances/${instanceId}`);
  const linked = (instance.webhooks ?? []).some((webhook) => webhook.id === existing.id);
  if (linked) {
    await call("PATCH", `/wa/instances/${instanceId}/webhooks/${existing.id}`, {
      events: WEBHOOK_EVENTS,
      enabled: true,
    });
  } else {
    await call("POST", `/wa/instances/${instanceId}/webhooks`, {
      webhook_id: existing.id,
      events: WEBHOOK_EVENTS,
    });
  }
  console.log(`Webhook "${WEBHOOK_NAME}" atualizado para ${withoutQuery(url)}`);
  if (existing.disabled_reason) {
    console.log("Ele tinha sido desligado pela Zapster por falhas seguidas e foi religado.");
  }
}

/** Um destinatário por vez, de propósito: este script não serve para disparo em massa. */
async function sendText(recipient: string, text: string): Promise<void> {
  const digits = recipient.replace(/\D/g, "");
  if (!digits || !text) {
    console.error("Uso: zapster enviar <número com DDI e DDD> <texto>");
    process.exit(1);
  }
  const sent = await call<{ message_id: string }>("POST", "/wa/messages", {
    recipient: digits,
    text,
    instance_id: required("ZAPSTER_INSTANCE_ID"),
  });
  console.log(`Mensagem aceita pela Zapster (id ${sent.message_id}).`);
}

const [command, ...args] = process.argv.slice(2);

try {
  if (command === "instancia") await showInstance();
  else if (command === "webhook" && args[0]) await upsertWebhook(args[0]);
  else if (command === "enviar" && args[0]) await sendText(args[0], args.slice(1).join(" "));
  else {
    console.error("Comandos: instancia | webhook <url> | enviar <número> <texto>");
    process.exit(1);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}

export {};
