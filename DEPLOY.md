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
| `WHATSAPP_PROVIDER` | não | `evolution`, `cloud` ou `log` (padrão) |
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

O esquema do banco é versionado em `lib/db/migrations/*.sql` (gerado com
`drizzle-kit generate`; nunca editar um arquivo já aplicado). O executor próprio
registra o que foi aplicado em `public.migracoes_aplicadas`.

```bash
# aplica tudo o que falta
DATABASE_URL=... pnpm --filter @workspace/db run migrar

# aplica até uma tag (inclusive), por exemplo 0001_exemplo
DATABASE_URL=... pnpm --filter @workspace/db run migrar -- --ate 0001_exemplo

# banco que já tem o esquema atual (criado com o antigo `push`): registra
# 0000_base como aplicada sem executá-la
DATABASE_URL=... pnpm --filter @workspace/db run migrar -- --marcar-base
```

Cada arquivo roda em uma transação: se uma instrução falha, nada daquele arquivo
fica no banco. `--marcar-base` falha se a tabela `leads` não existir ou se já
houver migração registrada.

Migrações em produção são manuais e só com autorização do dono do projeto. O
deploy e o `post-merge` não rodam migração.

## Testes com Postgres local

```bash
pnpm --filter @workspace/db run pg-teste -- iniciar   # sobe o Postgres de teste em 127.0.0.1:54329
pnpm test
pnpm --filter @workspace/db run pg-teste -- parar
```

`DATABASE_URL_TESTE` (padrão `postgres://postgres@127.0.0.1:54329/postgres`)
aponta para o servidor onde cada teste cria um banco descartável.
