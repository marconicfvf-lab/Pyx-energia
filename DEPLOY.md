# Deploy

O app é um único serviço Node: a API Express serve `/api` e, quando `STATIC_DIR`
está definido, também o site e o painel (`/painel`) a partir do build do Vite.

## Build

```bash
pnpm install
PORT=5000 BASE_PATH=/ pnpm run build
```

Saídas: `artifacts/api-server/dist/index.mjs` e `artifacts/pyx-energia/dist/public`.

## Execução

```bash
STATIC_DIR=artifacts/pyx-energia/dist/public PORT=8080 node artifacts/api-server/dist/index.mjs
```

## Variáveis de ambiente

| Variável | Obrigatória | Descrição |
| --- | --- | --- |
| `DATABASE_URL` | sim | Postgres (Neon, Supabase, RDS...) |
| `PORT` | sim | Porta HTTP |
| `STATIC_DIR` | em host único | Pasta do build do site |
| `CLERK_PUBLISHABLE_KEY` / `CLERK_SECRET_KEY` | sim | Login do painel |
| `VITE_CLERK_PUBLISHABLE_KEY` | sim (build) | Mesma publishable key. No domínio pyxenergia.com use a chave de produção (`pk_live_...`), não `pk_test_...`. As páginas públicas não carregam o Clerk; `/sign-in`, `/sign-up` e `/painel` dependem dessa chave. |
| `WHATSAPP_PROVIDER` | não | `zapster`, `evolution`, `cloud` ou `log` (padrão) |
| `ZAPSTER_API_TOKEN` / `ZAPSTER_INSTANCE_ID` | se `zapster` | Zapster API. O token fica só no servidor. |
| `GARIMPA_URL` / `GARIMPA_SEGREDO` | não | Avisa a Garimpa quando alguém responde ou pede "SAIR" no WhatsApp. O segredo é igual a `APP_PYX_SEGREDO` lá. Só o telefone e o tipo do aviso são enviados. |
| `EVOLUTION_API_URL` / `EVOLUTION_API_KEY` / `EVOLUTION_INSTANCE` | se `evolution` | Evolution API |
| `WHATSAPP_PHONE_NUMBER_ID` / `WHATSAPP_ACCESS_TOKEN` | se `cloud` | Meta Cloud API |
| `WHATSAPP_WEBHOOK_TOKEN` | recomendada | Valida `/api/webhooks/whatsapp` |
| `GEMINI_API_KEY` / `GEMINI_MODEL` | não | Sem chave o robô usa o fluxo determinístico |
| `PYX_SALES_WHATSAPP` | não | Número comercial mostrado no fallback |
| `CRON_SECRET` | em serverless | Habilita `GET`/`POST /api/cron/campaigns` |

## Ligar o WhatsApp ao painel

O painel (`/painel` → Conversas) mostra a conversa inteira: o que o cliente
manda, o que o robô responde, o que se envia pelo painel e também o que se
digita no celular ou no WhatsApp Web. Quando alguém da PYX responde fora do
painel, o robô sai da conversa sozinho.

**Zapster API** (lê QR code ou conecta o número oficial)

1. Conecte o número em <https://app.zapsterapi.com/instances> e copie o id da
   instância.
2. Na Vercel: `WHATSAPP_PROVIDER=zapster`, `ZAPSTER_API_TOKEN`,
   `ZAPSTER_INSTANCE_ID` e `WHATSAPP_WEBHOOK_TOKEN` (qualquer senha longa).
   Faça um novo deploy.
3. Cadastre o webhook pela API, com as mesmas variáveis no `.env` da raiz:

   ```bash
   pnpm --filter @workspace/scripts run zapster webhook "https://pyxenergia.com/api/webhooks/whatsapp?token=SEU_TOKEN"
   ```

   O comando usa sempre o nome `app-pyx`: se o webhook já existe, ele troca o
   endereço em vez de criar outro. Não mexa no webhook `integracao-agente-ia`:
   ele é da mesma conta e atende também a Fogo Zero. Assina `message.received` e
   `message.sent`; o segundo mostra no painel o que se digita no celular. No
   número oficial isso depende da Coexistência da Meta estar ativa.
4. Confira com `pnpm --filter @workspace/scripts run zapster instancia` e mande
   um texto de teste com `... run zapster enviar 5581999990000 "teste"`.

A Zapster reenvia um evento até 5 vezes quando não recebe resposta 2xx; a
mensagem repetida é descartada pelo id da mensagem. Depois de muitas horas de
falhas seguidas ela desliga o webhook e avisa por e-mail; rodar o comando do
passo 3 de novo religa.

Equipe e robô na mesma conversa: mensagem enviada pelo painel não desliga o
robô (para isso, "Assumir conversa"); mensagem digitada no celular desliga o
robô naquela conversa, até alguém clicar em "Devolver ao robô".

Quem passa pela triagem do site chega com um resumo pronto; o robô lê nome,
cidade, estado, tipo e conta e segue dali, sem perguntar de novo.

No número oficial (Meta):

- Texto livre só é entregue até 24 horas depois da última mensagem do cliente.
  Fora disso a Meta exige um modelo aprovado, que o App PYX ainda não envia.
  Vale também para o alerta de lead grande e para mensagens pelo painel.
- Campanhas ficam desligadas com `WHATSAPP_PROVIDER=zapster`: nem o agendador
  nem o painel disparam em massa. Os contatos continuam pendentes.
- Quem oculta o telefone chega só com um código da Meta. O app não responde
  esses contatos e deixa um aviso no log.
- Só um robô por número: antes de ligar, confira com `... run zapster instancia`
  se não há outro webhook respondendo na mesma instância.

**Evolution API** (lê QR code, o celular continua funcionando)

1. Na Vercel: `WHATSAPP_PROVIDER=evolution`, `EVOLUTION_API_URL`,
   `EVOLUTION_API_KEY`, `EVOLUTION_INSTANCE` e `WHATSAPP_WEBHOOK_TOKEN`
   (qualquer senha longa).
2. Na instância da Evolution, webhook para
   `https://pyxenergia.com/api/webhooks/whatsapp?token=SEU_TOKEN`, com o
   evento `MESSAGES_UPSERT` ligado (ele traz as mensagens recebidas e as
   enviadas pelo celular).

**Meta Cloud API** (oficial)

1. Na Vercel: `WHATSAPP_PROVIDER=cloud`, `WHATSAPP_PHONE_NUMBER_ID`,
   `WHATSAPP_ACCESS_TOKEN` e `WHATSAPP_WEBHOOK_TOKEN`.
2. No app da Meta, URL de callback
   `https://pyxenergia.com/api/webhooks/whatsapp?token=SEU_TOKEN` e o mesmo
   valor em "Verify token". Assine `messages` e, se o número também for usado
   no app WhatsApp Business (coexistência), `smb_message_echoes`.

Faça um novo deploy depois de mudar as variáveis.

## Disparo das campanhas

Em um processo sempre ativo (VPS, Render, Railway, Fly) o scheduler interno roda
a cada 30s e nada mais é necessário.

Em hosts serverless (Vercel, Lambda) o processo morre entre requisições: defina
`CRON_SECRET` e chame periodicamente

```
GET /api/cron/campaigns
Authorization: Bearer $CRON_SECRET
```

Sem `CRON_SECRET` o endpoint responde 404.

O cron do plano Hobby da Vercel roda só uma vez por dia (um contato por
campanha por dia). Para o ritmo configurado nas campanhas, o repositório traz o
workflow gratuito `.github/workflows/campanhas-cron.yml`, que chama o endpoint a
cada 5 minutos. Configure no GitHub:

- variável `APP_URL` (Settings → Secrets and variables → Actions → Variables),
  ex.: `https://pyxenergia.com`;
- secret `CRON_SECRET` com o mesmo valor usado no host.

## Indexação

O build gera HTML pré-renderizado para `/`, `/empresas` e `/privacidade`, com title, description e canonical próprios. `www.pyxenergia.com` responde 301 para `https://pyxenergia.com`.

Depois do deploy, no Google Search Console da propriedade `https://pyxenergia.com`, envie o sitemap `https://pyxenergia.com/sitemap.xml`.

## Migrações

```bash
DATABASE_URL=... pnpm --filter @workspace/db run push
```
