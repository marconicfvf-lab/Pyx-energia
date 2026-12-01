# App PYX — Fase 1A (Fundação) — Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Transformar o painel atual (uma empresa, sem perfis) em base multiempresa: migrações versionadas, empresas, usuários, vínculos, convites, auditoria e isolamento por linha no banco, com a API atual adaptada e sem mudança visível para quem usa o sistema hoje.

**Architecture:** Postgres com segurança por linha. A API assume um papel de banco sem privilégios dentro de cada transação e define empresa, membro e perfil como configurações locais da transação; as políticas leem essas configurações. O pacote `@workspace/db` deixa de exportar acesso solto e passa a oferecer três portas: usuário, sistema de uma empresa e plataforma. O Clerk só identifica a pessoa; vínculos e perfis vivem no nosso banco.

**Tech Stack:** pnpm workspaces, TypeScript 5.9, Express 5, Drizzle ORM 0.45 + drizzle-kit (só para gerar SQL), node-postgres, PostgreSQL 16+, Clerk (`@clerk/express`), Vitest, Supertest, GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-12-01-app-pyx-fase-1-design.md` (desenho) e `SPEC-app-pyx.md` (especificação do produto). Este plano cobre as seções 6.2, 6.4, 6.7, 6.8 e 6.11 a 6.12 do desenho, só no servidor. Os planos seguintes da fase 1:

- **1B — Cadastros e CRM (servidor):** distribuidoras, geradores, usinas, entidades faturadoras, clientes, unidades, funil de 6 etapas, responsável, parados, regras do vendedor, limites de clientes.
- **1C — Telas e publicação:** navegação pelo celular, telas, marca, instalação na tela inicial, dados de exemplo, roteiro, migração de contração e passo a passo de publicação.

Cada um é escrito quando o anterior terminar, porque depende das interfaces que este plano produz.

## Situação: executado

As oito tarefas foram implementadas e revisadas, seguidas de uma revisão do conjunto e de uma onda de correções. Durante a execução, as decisões abaixo **superaram o texto das tarefas**. Onde houver diferença, vale esta lista e o desenho atualizado.

| Tarefa | O plano dizia | O que foi feito, e por quê |
|---|---|---|
| 3 | Administrador grava em `membros` | A aplicação só altera `perfil` e `ativo`. Vínculo nasce só pela plataforma, no aceite de convite. Incluir direto permitia ler usuários de outra empresa. |
| 3 | Segurança por linha em 13 tabelas | Também em `usuarios` e `planos`. |
| 3 | Telefone pode repetir entre empresas | Só depois da contração (1C); até lá os índices únicos antigos impedem. |
| 3, 5 | Auditoria só inclui, da própria empresa | Também confere autoria: usuário, membro e perfil do contexto (nova chave `app.usuario_id`). |
| 5 | Lista de bloqueio `CAMPOS_PESSOAIS` | Lista de permissão `CAMPOS_COM_VALOR`: só campos listados têm valor gravado. |
| 6 | Super administrador vinculado à empresa de slug `pyx` | À empresa de `EMPRESA_PADRAO_SLUG`; sem a variável, à única empresa existente. |
| 6 | Convite substituído ou aceito cria ou atualiza vínculo | Convite só cria vínculo novo; não convida quem já é membro (`JaEMembro`); nunca reativa nem muda perfil. |
| 6 | Super administrador definido no primeiro acesso | A lista vale continuamente; quem sai dela é rebaixado. E-mail guardado só muda com e-mail verificado. |
| 7 | 401 com `erro: "nao_autenticado"` | 401 continua `{"error":"Autenticação necessária"}`; os demais erros levam `erro` e `error`. |
| 7 | Guarda usa `migracoesAplicadas()` | Usa `esquemaAplicado()`, que também exige poder assumir os papéis; banco fora responde 503. |
| 7 | O disparo percorre as empresas ativas | Só a empresa do canal envia WhatsApp e dispara campanhas até a fase 4. |
| 7 | Conferir no navegador | Trocado por fumaça na API; sem chaves do Clerk no ambiente. Telas conferidas só por tipos e build. |
| 7 | (não previsto) | Webhook com token válido responde sempre 200, como antes. |
| 8 | Empresa nova com configurações vazias | Com `CONFIGURACOES_PADRAO` e `marcaPadrao(nome)`; criação recusada sem `EMPRESA_PADRAO_SLUG`. |
| 8 | (não previsto) | Reativar membro respeita o limite do plano; desativar revoga os convites que ele criou; `GET /eu` só dá `configuracoes` ao administrador. |
| 1 | Testes como superusuário | Banco de teste pertence a um dono sem superusuário; banco de teste remoto é recusado; migrador exige o dono das tabelas. |

Arquivos criados além dos previstos: `artifacts/api-server/src/services/equipe.ts`, `services/empresa.ts`, `services/plataforma.ts`, `src/lib/corpo.ts`, `src/dev.ts`, `lib/db/src/esquema.ts`.

O que ficou para a 1B e a 1C está na seção 10 do desenho.

## Global Constraints

- Nunca colocar chaves, senhas ou tokens no código ou no repositório. Variáveis de ambiente e um `.env.example` sem valores.
- Nenhum dado pessoal do dono (e-mail, telefone) em arquivo versionado. E-mails de teste usam o domínio `exemplo.test`.
- Toda tabela de dados de negócio tem `empresa_id`. Nada da PYX fixo no código das partes novas: nome, cores, estados e listas são dados.
- O banco de produção não é tocado por nenhuma tarefa deste plano. Nenhuma tarefa roda migração contra um banco que não seja o de teste local ou o do GitHub Actions.
- Migrações deste plano são de expansão: o código que está hoje no `main` tem de continuar funcionando sobre o banco migrado. Por isso: colunas novas com valor padrão, índices únicos antigos mantidos, segurança por linha ligada mas não forçada. A contração fica para o plano 1C.
- PostgreSQL 16 ou superior.
- Não desligar nem contornar `minimumReleaseAge` do `pnpm-workspace.yaml`.
- Mensagens de erro e textos voltados ao usuário em português do Brasil.
- Integrações externas (Clerk incluído) entram por dependência injetada, para serem trocadas e testadas sem rede.
- Nomes: tabelas e colunas novas em português, como na seção 6 da especificação. Tabelas que já existem não são renomeadas.

## Review Focus

Condições que o desenho implica, que nenhum teste "do caminho feliz" cobre e que mais provavelmente pegam alguém de verdade. Cada uma tem teste na tarefa indicada.

1. **Cabeçalho de empresa de onde a pessoa não é membro** (ou malformado, ex. `abc`): 403 `sem_acesso` ou 400 `empresa_invalida`; nunca cair em outra empresa da pessoa. → Tarefa 7.
2. **Erro no meio de uma transação não vaza contexto:** depois de um `run` que lança erro, a mesma conexão do pool não enxerga papel nem empresa da requisição anterior. → Tarefa 4.
3. **Primeiro acesso simultâneo do mesmo usuário** (duas abas): um só usuário e um só vínculo, sem erro 500. → Tarefa 6.
4. **Convite com e-mail em caixa diferente ou e-mail não verificado no Clerk:** casa sem diferenciar maiúsculas; e-mail não verificado não aceita convite nem vira super administrador. → Tarefa 6.
5. **Mensagem de WhatsApp chegando para empresa suspensa:** a mensagem é gravada (suspensão bloqueia pessoas, não perde dados do canal) e o robô não responde. → Tarefa 7.

---

## Estrutura de arquivos

| Arquivo | Responsabilidade |
|---|---|
| `lib/db/migrations/*.sql` | Migrações versionadas, em ordem de nome. `0000_base.sql` é o esquema atual de produção. |
| `lib/db/src/migrar.ts` | Executor de migrações (tabela `migracoes_aplicadas`), com `--ate` e `--marcar-base`. |
| `lib/db/src/conexao.ts` | Pool único, criado no primeiro uso a partir de `DATABASE_URL`. Não exportado pelo pacote. |
| `lib/db/src/acesso.ts` | As três portas: `acessoUsuario`, `acessoSistema`, `plataforma`. |
| `lib/db/src/auditoria.ts` | `registrarAuditoria` e a regra de dados pessoais. |
| `lib/db/src/schema/empresas.ts` | `planos`, `empresas`, formatos de `marca` e `configuracoes`. |
| `lib/db/src/schema/identidade.ts` | `usuarios`, `membros`, `convites`. |
| `lib/db/src/schema/auditoria.ts` | `auditoria`. |
| `lib/db/scripts/pg-teste.sh` | Sobe e derruba um Postgres temporário local na porta 54329. |
| `lib/db/test/banco.ts` | Cria um banco descartável por arquivo de teste e aplica as migrações. |
| `artifacts/api-server/src/app.ts` | Passa a exportar `criarApp(deps)`; o padrão usa o Clerk real. |
| `artifacts/api-server/src/dependencias.ts` | Tipo `Dependencias` e a implementação real com Clerk. |
| `artifacts/api-server/src/middlewares/contexto.ts` | `exigirAcesso`, `exigirPerfil`, `exigirSuperAdmin`, guarda de versão do esquema. Substitui `requireAuth.ts`. |
| `artifacts/api-server/src/services/identidade.ts` | Resolver usuário, primeiro acesso, convites, montar contexto. |
| `artifacts/api-server/src/services/empresaDoCanal.ts` | De qual empresa é uma requisição sem usuário. |
| `artifacts/api-server/src/routes/identidade.ts` | `/eu`, `/membros`, `/convites`. |
| `artifacts/api-server/src/routes/plataforma.ts` | `/plataforma/empresas`, `/plataforma/planos`. |
| `artifacts/api-server/test/*.test.ts` | Testes de API com Supertest. |
| `.github/workflows/testes.yml` | Tipos e testes a cada envio. |

---

### Task 1: Testes com Postgres de verdade, migrações versionadas e base do esquema atual

**Files:**
- Create: `lib/db/migrations/0000_base.sql`, `lib/db/migrations/meta/*` (gerados), `lib/db/src/migrar.ts`, `lib/db/src/conexao.ts`, `lib/db/scripts/pg-teste.sh`, `lib/db/test/banco.ts`, `lib/db/test/migrar.test.ts`, `lib/db/vitest.config.ts`, `.github/workflows/testes.yml`, `.env.example`
- Modify: `lib/db/package.json`, `lib/db/drizzle.config.ts`, `lib/db/src/index.ts`, `scripts/post-merge.sh`, `DEPLOY.md`, `package.json` (script `test`)

**Interfaces:**
- Produces:
  - `aplicarMigracoes(url: string, opcoes?: { ate?: string }): Promise<string[]>` — aplica, em ordem de nome, cada `migrations/NNNN_*.sql` ainda não registrada em `public.migracoes_aplicadas(tag text primary key, aplicada_em timestamptz)`, cada arquivo em uma transação; devolve as tags aplicadas. `ate` é a última tag a aplicar (inclusive). A tag é o nome do arquivo sem `.sql`.
  - `marcarBase(url: string): Promise<void>` — registra `0000_base` como aplicada sem executá-la. Falha se a tabela `leads` não existir ou se já houver alguma migração registrada.
  - `migracoesAplicadas(url?: string): Promise<string[]>`.
  - CLI: `pnpm --filter @workspace/db run migrar [-- --ate <tag>] [-- --marcar-base]`. Lê `DATABASE_URL`.
  - `criarBancoDeTeste(opcoes?: { ate?: string }): Promise<{ url: string; sql: pg.Client; destruir(): Promise<void> }>` em `lib/db/test/banco.ts`: cria um banco de nome único a partir de `DATABASE_URL_TESTE` (padrão `postgres://postgres@127.0.0.1:54329/postgres`), aplica as migrações e devolve um cliente conectado como dono.
  - `pnpm --filter @workspace/db run pg-teste -- iniciar|parar`.
  - `pnpm test` na raiz roda os testes de todos os pacotes.
- Consumes: nada.

- [ ] **Step 1: Subir o Postgres de teste.** `pg-teste.sh iniciar` cria o cluster em `${PG_TESTE_DIR:-/var/lib/postgresql/pyx-teste}` com `initdb -A trust -U postgres` e sobe em `127.0.0.1:54329`; se o usuário atual for root, executa os binários como o usuário `postgres` do sistema. Procura os binários em `PG_BIN` ou em `/usr/lib/postgresql/*/bin`. `parar` derruba. É idempotente.

Run: `pnpm --filter @workspace/db run pg-teste -- iniciar && psql postgres://postgres@127.0.0.1:54329/postgres -Atc 'select 1'`
Expected: `1`

- [ ] **Step 2: Gerar a base.** Com o esquema TypeScript exatamente como está no `main`, apontar `drizzle.config.ts` para `out: "./migrations"` e rodar `drizzle-kit generate --name base`. Renomear o arquivo gerado para `0000_base.sql` se preciso. Não editar o SQL gerado.

- [ ] **Step 3: Escrever os testes do executor (falhando).** Em `lib/db/test/migrar.test.ts`:

```ts
it("aplica a base em um banco vazio e registra a tag", async () => {
  const b = await criarBancoDeTeste({ ate: "0000_base" });
  const t = await b.sql.query("select tag from migracoes_aplicadas order by tag");
  expect(t.rows.map((r) => r.tag)).toEqual(["0000_base"]);
  const tabelas = await b.sql.query(
    "select table_name from information_schema.tables where table_schema='public' order by 1");
  expect(tabelas.rows.map((r) => r.table_name)).toEqual(expect.arrayContaining([
    "activities", "campaigns", "contacts", "conversations", "follow_up_tasks",
    "lead_documents", "leads", "messages", "opt_outs"]));
});
it("não reaplica o que já foi aplicado", async () => { /* segunda chamada devolve [] */ });
it("para na tag pedida em --ate", async () => { /* com duas migrações de exemplo em pasta temporária */ });
it("desfaz o arquivo inteiro quando uma instrução falha", async () => { /* nada registrado, nada criado */ });
it("marcarBase registra 0000_base sem executar quando leads já existe", async () => {});
it("marcarBase recusa banco sem a tabela leads", async () => {});
it("marcarBase recusa banco que já tem migrações registradas", async () => {});
```

Para os testes com migrações de exemplo, `aplicarMigracoes` aceita `opcoes.pasta` (padrão: `lib/db/migrations`).

- [ ] **Step 4: Rodar e ver falhar.** Run: `pnpm --filter @workspace/db run test`. Expected: FAIL (`aplicarMigracoes` não existe).

- [ ] **Step 5: Implementar `migrar.ts`, `conexao.ts` e `banco.ts`.** O executor remove os marcadores `--> statement-breakpoint` e envia o arquivo inteiro em uma transação. `conexao.ts` cria o `Pool` no primeiro uso (hoje o `index.ts` lança erro na importação quando falta `DATABASE_URL`; passa a lançar no primeiro uso). `index.ts` continua exportando `db` e `pool` por enquanto (um getter preguiçoso), para o código atual seguir compilando; a Tarefa 7 remove.

- [ ] **Step 6: Rodar e ver passar.** Run: `pnpm --filter @workspace/db run test`. Expected: PASS, 7 testes.

- [ ] **Step 7: Tirar o empurrão automático e documentar.** `scripts/post-merge.sh` fica só com `pnpm install --frozen-lockfile`. Remover os scripts `push` e `push-force` de `lib/db/package.json`. Em `DEPLOY.md`, trocar a seção "Migrações" por: como rodar `migrar`, o uso de `--ate` e `--marcar-base`, e a frase "migrações em produção são manuais e só com autorização do dono do projeto". `.env.example` lista todas as variáveis do `DEPLOY.md` mais `DATABASE_URL_TESTE` e `SUPER_ADMIN_EMAILS`, todas sem valor.

- [ ] **Step 8: Verificação automática no GitHub.** `.github/workflows/testes.yml`: em `push` e `pull_request`; serviço `postgres:16` com `POSTGRES_HOST_AUTH_METHOD: trust`; passos: checkout, pnpm, Node 24, `pnpm install --frozen-lockfile`, `pnpm run typecheck`, `pnpm test` com `DATABASE_URL_TESTE=postgres://postgres@localhost:5432/postgres`. Sem segredos.

- [ ] **Step 9: Conferir tudo.** Run: `pnpm run typecheck && pnpm test`. Expected: tipos sem erro; testes de `@workspace/db`, `@workspace/pyx-energia` e `@workspace/api-server` passando.

- [ ] **Step 10: Commit.** `git commit -m "Migrações versionadas, Postgres de teste e verificação automática"`

---

### Task 2: Fixar em testes o comportamento atual da API e do robô

Hoje não há teste de servidor além do cálculo de desconto. Antes de mexer no acesso a dados, o que existe fica preso em testes. Esta tarefa não muda comportamento.

**Files:**
- Create: `artifacts/api-server/vitest.config.ts`, `artifacts/api-server/test/apoio.ts`, `artifacts/api-server/test/leads.test.ts`, `artifacts/api-server/test/robo.test.ts`, `artifacts/api-server/test/campanhas.test.ts`, `artifacts/api-server/src/dependencias.ts`
- Modify: `artifacts/api-server/src/app.ts`, `artifacts/api-server/src/index.ts`, `artifacts/api-server/src/serverless.ts`, `artifacts/api-server/src/middlewares/requireAuth.ts`, `artifacts/api-server/package.json` (script `test` passa a `vitest run`; o teste de `pricing` migra para Vitest sem mudar as asserções)

**Interfaces:**
- Produces:
  - `export interface UsuarioClerk { email: string; emailVerificado: boolean; nome: string | null }`
  - `export interface Dependencias { autenticar(req: Request): string | null; clerk: { buscarUsuario(clerkUserId: string): Promise<UsuarioClerk>; convidar(email: string, urlDeRetorno: string): Promise<{ url: string | null }> } }`
  - `export function dependenciasReais(): Dependencias` (usa `getAuth` e `clerkClient`).
  - `export function criarApp(deps?: Partial<Dependencias>): Express`; `app.ts` mantém `export default criarApp()`.
  - `test/apoio.ts`: `iniciarApp(opcoes?: { clerkUserId?: string | null }): Promise<{ agente: supertest.Agent; banco: BancoDeTeste; encerrar(): Promise<void> }>` — cria banco de teste, define `DATABASE_URL`, `WHATSAPP_PROVIDER=log`, `GEMINI_API_KEY=""`, `WHATSAPP_WEBHOOK_TOKEN="teste"`, `CRON_SECRET="teste"` antes de importar o app, e injeta `autenticar` falso.
- Consumes: `criarBancoDeTeste` (Tarefa 1).

- [ ] **Step 1: `criarApp` e injeção de autenticação.** `requireAuth` passa a ler o usuário de `deps.autenticar(req)`. O `clerkMiddleware` só é montado quando as dependências são as reais. Nenhuma outra mudança.

- [ ] **Step 2: Escrever os testes de caracterização.** Cada teste descreve o que o código faz hoje; os valores esperados são lidos do comportamento atual, não inventados. Cenários obrigatórios:

`leads.test.ts`
- `POST /api/leads` com corpo válido cria o lead com telefone normalizado em E.164, `consentAt` preenchido e o texto de consentimento recebido.
- `POST /api/leads` com o mesmo telefone não cria um segundo lead.
- `POST /api/leads` com telefone inválido responde 400.
- `GET /api/leads` sem login responde 401; com login devolve os leads; filtro por etapa e por busca.
- `PATCH /api/leads/:id` muda a etapa e grava uma atividade `mudanca_etapa`.
- Notas, tarefas (`POST`/`GET`/`PATCH`), documentos (lista e download) e `GET /api/dashboard/kpis`.

`robo.test.ts` (modo determinístico)
- `POST /api/chat/messages` cria conversa e lead, extrai progressivamente nome, cidade, CPF ou CNPJ e valor da conta, e calcula a economia mensal e anual.
- Webhook no formato Evolution e no formato Meta: grava a mensagem recebida, a resposta do robô (id `log-*`) e vincula ao lead pelo telefone. O webhook responde antes de processar: o teste espera o estado no banco.
- Webhook sem token ou com token errado: 401, nada gravado.
- Mídia com legenda de fatura: documento do tipo `fatura`, etapa do lead avança para `fatura`, atividade registrada.
- `SAIR`: cria o descadastro, fecha a conversa, desliga o robô; mensagem seguinte não recebe resposta.
- Mensagem enviada pelo painel (`POST /api/conversations/:id/messages`) aparece na conversa e tira o robô dela.

`campanhas.test.ts`
- Criar campanha, importar contatos, disparo dentro da janela envia um contato e respeita limite diário e intervalo.
- Duas chamadas simultâneas a `/api/cron/campaigns` resultam em exatamente um envio.
- Contato descadastrado depois da importação não recebe e libera a vez do próximo.
- `/api/cron/campaigns` sem segredo: 401; com `CRON_SECRET` vazio: 404.

- [ ] **Step 3: Rodar.** Run: `pnpm --filter @workspace/api-server run test`. Expected: PASS. Se algum teste revelar um defeito do código atual, o teste fixa o comportamento atual e o defeito é anotado no relatório da tarefa, sem correção aqui.

- [ ] **Step 4: Provar que os testes pegam regressão.** Para um teste de cada arquivo, alterar temporariamente a linha de produção que ele cobre, ver o teste falhar, desfazer.

- [ ] **Step 5: Commit.** `git commit -m "Fixa em testes o comportamento atual da API, do robô e das campanhas"`

---

### Task 3: Migração de empresas, identidade, auditoria e isolamento

**Files:**
- Create: `lib/db/src/schema/empresas.ts`, `lib/db/src/schema/identidade.ts`, `lib/db/src/schema/auditoria.ts`, `lib/db/migrations/0001_*.sql` em diante (quantos arquivos forem precisos), `lib/db/test/isolamento.test.ts`, `lib/db/test/migracao-dados-atuais.test.ts`
- Modify: `lib/db/src/schema/index.ts`, `leads.ts`, `activities.ts`, `follow-up-tasks.ts`, `documents.ts`, `conversations.ts`, `outbound.ts` (acrescentam `empresaId`)

**Interfaces:**
- Produces (estado final do banco):
  - Enums: `empresa_situacao ('ativa','suspensa')`, `perfil_membro ('administrador','vendedor','gerador','cliente')`.
  - `planos(id, nome unique, limite_usuarios int null, limite_clientes int null, limite_mensagens_mes int null, criado_em)`.
  - `empresas(id, nome, slug unique, situacao default 'ativa', plano_id fk, assinatura_vence_em timestamptz null, dominio text unique null, marca jsonb, configuracoes jsonb, criado_em, atualizado_em)`.
  - `usuarios(id, clerk_user_id unique, email (minúsculo), nome null, super_admin boolean default false, criado_em)`.
  - `membros(id, empresa_id fk, usuario_id fk, perfil perfil_membro, ativo boolean default true, criado_em, unique(empresa_id, usuario_id))`.
  - `convites(id, empresa_id fk, email (minúsculo), perfil perfil_membro, token unique, criado_por_membro_id fk null, expira_em, aceito_em null, revogado_em null, criado_em)`.
  - `auditoria(id bigserial, empresa_id null, usuario_id null, membro_id null, perfil text, acao text, entidade text, entidade_id text null, antes jsonb null, depois jsonb null, criado_em)`.
  - `empresa_id integer not null` com chave estrangeira para `empresas` em: `leads`, `activities`, `follow_up_tasks`, `lead_documents`, `conversations`, `messages`, `campaigns`, `contacts`, `opt_outs`. Valor padrão transitório: `coalesce(app.empresa_id(), app.empresa_padrao())`.
  - Índices únicos novos, mantendo os antigos: `leads(empresa_id, phone)`, `conversations(empresa_id, channel, contact_key)`, `opt_outs(empresa_id, phone)`.
  - Uma linha filha não pode ter `empresa_id` diferente do pai (`activities`, `follow_up_tasks`, `lead_documents` → `leads`; `messages` → `conversations`; `contacts` → `campaigns`).
  - Esquema `app` com funções estáveis: `app.empresa_id() returns integer`, `app.membro_id() returns integer`, `app.perfil() returns text`, `app.pode_gravar() returns boolean`, `app.empresa_padrao() returns integer` (id da única empresa de slug `pyx`; transitória), `app.uso_da_empresa(integer) returns table(usuarios integer, leads integer)` (definidor de segurança, executável só por `plataforma_pyx`).
  - Configurações lidas pelas funções: `app.empresa_id`, `app.membro_id`, `app.perfil` (`administrador|vendedor|gerador|cliente|sistema`), `app.somente_leitura` (`1` ou `0`). Ausentes ou vazias valem nulo; `app.pode_gravar()` é falso só quando `app.somente_leitura = '1'`.
  - Papéis sem login: `app_pyx` e `plataforma_pyx`, concedidos ao usuário que roda a migração (`GRANT ... TO CURRENT_USER WITH SET TRUE`).
  - Segurança por linha **ligada** (não forçada) em todas as tabelas acima e em `empresas`, `membros`, `convites`, `auditoria`.
  - Dados iniciais: plano `Interno` (sem limites); empresa `PYX Energia`, slug `pyx`, plano Interno, `marca = {"nomeExibicao":"PYX Energia","corPrimaria":"#0E2A22","corFundo":"#F6F4EC","corDestaque":"#F2A93B","feitoComPyx":false}`, `configuracoes = {"estadosAtendidos":["PE","CE","BA","RN","AL","PI","PA","GO"],"diasLeadParado":3,"origensLead":["anúncio","site","vendedor","indicação","WhatsApp","campanha"],"motivosPerda":["Sem resposta","Preço","Fechou com outra empresa","Fora da área atendida","Conta abaixo do mínimo","Outro"],"validadeConviteDias":7}`. Todas as linhas existentes recebem a empresa PYX.
  - `export const ESQUEMA_REQUERIDO: string` em `lib/db/src/index.ts` = tag da última migração desta tarefa.
  - Tipos e validadores Zod: `MarcaEmpresa`, `ConfiguracoesEmpresa` (em `schema/empresas.ts`).
- Regras de acesso (papel `app_pyx`):

| Tabela | Ler | Gravar |
|---|---|---|
| As 9 tabelas de negócio atuais | `empresa_id = app.empresa_id()` e perfil `administrador` ou `sistema` | o mesmo, e `app.pode_gravar()` |
| `empresas` | só a própria linha, qualquer perfil | `marca` e `configuracoes` da própria, perfil `administrador`, `app.pode_gravar()`; nunca `situacao`, `plano_id`, `assinatura_vence_em`, `slug` |
| `membros`, `convites` | da própria empresa, perfil `administrador`; e cada membro lê o próprio vínculo | da própria empresa, perfil `administrador`, `app.pode_gravar()` |
| `usuarios` | quem é membro da própria empresa (para mostrar nome e e-mail), perfil `administrador`; e a própria linha | nada |
| `auditoria` | da própria empresa, perfil `administrador` | só incluir, da própria empresa; nunca alterar nem apagar |
| `planos` | o plano da própria empresa | nada |

  Papel `plataforma_pyx`: tudo em `planos`, `empresas`, `usuarios`, `membros`, `convites`; só incluir em `auditoria`; executar `app.uso_da_empresa`; nenhuma permissão nas 9 tabelas de negócio. Vendedor, gerador e cliente não leem nenhuma das 9 tabelas neste plano (o plano 1B abre a carteira do vendedor).
- Consumes: `criarBancoDeTeste`, `aplicarMigracoes` (Tarefa 1).

- [ ] **Step 1: Escrever os testes de isolamento em SQL puro (falhando).** `isolamento.test.ts` usa só `b.sql` (dono). Auxiliar local: `comoApp(cfg, fn)` abre transação, `SET LOCAL ROLE app_pyx`, aplica `set_config` para cada chave e desfaz no fim. Cria uma segunda empresa `Outra` e uma linha por tabela em cada empresa.

```ts
const NEGOCIO = ["leads","activities","follow_up_tasks","lead_documents",
  "conversations","messages","campaigns","contacts","opt_outs"];

it.each(NEGOCIO)("%s: administrador só enxerga a própria empresa", async (t) => {
  const n = await comoApp({ empresa: pyx, perfil: "administrador" },
    (c) => c.query(`select count(*)::int n, count(*) filter (where empresa_id <> $1)::int fora from ${t}`, [pyx]));
  expect(n.rows[0]).toEqual({ n: 1, fora: 0 });
});
it.each(NEGOCIO)("%s: sem contexto nenhuma linha aparece", ...);          // n = 0
it.each(NEGOCIO)("%s: vendedor, gerador e cliente não leem", ...);          // n = 0 para os três
it.each(NEGOCIO)("%s: não altera nem apaga linha de outra empresa", ...);   // rowCount = 0
it.each(NEGOCIO)("%s: não inclui linha com empresa_id de outra empresa", ...); // erro de política
it.each(NEGOCIO)("%s: com app.somente_leitura = 1 lê mas não grava", ...);
it("toda tabela com coluna empresa_id tem segurança por linha ligada e ao menos uma política", async () => {
  const r = await b.sql.query(`
    select c.relname from pg_class c join pg_attribute a on a.attrelid = c.oid
    where a.attname = 'empresa_id' and c.relkind = 'r' and c.relnamespace = 'public'::regnamespace
      and (not c.relrowsecurity or not exists (select 1 from pg_policy p where p.polrelid = c.oid))`);
  expect(r.rows).toEqual([]);
});
it("linha filha não aceita pai de outra empresa", ...);   // activities com lead da Outra → erro
it("inclusão sem empresa_id usa a empresa do contexto", ...);
it("empresas: cada um lê só a própria; administrador altera marca mas não situacao nem plano_id", ...);
it("auditoria: inclui, não altera, não apaga; só administrador lê", ...);
it("plataforma_pyx não lê leads nem mensagens", ...);      // erro de permissão
it("app_pyx não executa app.uso_da_empresa", ...);
it("telefone de lead pode repetir em empresas diferentes e não na mesma", ...);
```

- [ ] **Step 2: Teste da migração sobre dados atuais (falhando).** `migracao-dados-atuais.test.ts`: banco só com `0000_base`; inserir, como o código de hoje faria, 2 leads, 1 atividade, 1 tarefa, 1 documento, 1 conversa com 2 mensagens, 1 campanha com 1 contato, 1 descadastro; aplicar o restante; conferir que todas as linhas têm `empresa_id` da empresa de slug `pyx`. Depois, **sem contexto e como dono** (é assim que o código atual roda): `insert into leads(name, phone) values ('Novo','+5581999990000')` funciona e recebe a empresa PYX; `insert ... on conflict (phone) do update` continua funcionando; `select count(*) from leads` devolve todas.

- [ ] **Step 3: Rodar e ver falhar.** Run: `pnpm --filter @workspace/db run test`. Expected: FAIL (tabelas e papéis não existem).

- [ ] **Step 4: Esquema e migrações.** Atualizar os arquivos de esquema, gerar o SQL com `drizzle-kit generate` e completar com migrações escritas à mão (`drizzle-kit generate --custom`) para esquema `app`, funções, papéis, concessões, políticas, dados iniciais e preenchimento. A ordem interna e o número de arquivos são do implementador; o estado final é o da seção Interfaces. Nada de `FORCE ROW LEVEL SECURITY`, nada de remover índice ou coluna existente.

- [ ] **Step 5: Rodar e ver passar.** Run: `pnpm --filter @workspace/db run test`. Expected: PASS.

- [ ] **Step 6: Os testes da Tarefa 2 continuam passando sobre o banco migrado** (o código ainda é o antigo; é a prova de que a migração é de expansão). Run: `pnpm test`. Expected: PASS.

- [ ] **Step 7: Commit.** `git commit -m "Empresas, identidade, auditoria e isolamento por linha no banco"`

---

### Task 4: As três portas de acesso em `@workspace/db`

**Files:**
- Create: `lib/db/src/acesso.ts`, `lib/db/test/acesso.test.ts`
- Modify: `lib/db/src/index.ts`

**Interfaces:**
- Produces:

```ts
export type Perfil = "administrador" | "vendedor" | "gerador" | "cliente";
export type PerfilDeContexto = Perfil | "sistema";
export interface ContextoUsuario {
  empresaId: number; usuarioId: number; membroId: number; perfil: Perfil; somenteLeitura: boolean;
}
export type Tx = /* transação do Drizzle com o esquema completo */;
export interface Acesso {
  readonly empresaId: number;
  readonly perfil: PerfilDeContexto;
  readonly usuarioId: number | null;
  readonly membroId: number | null;
  run<T>(fn: (tx: Tx) => Promise<T>): Promise<T>;
}
export function acessoUsuario(ctx: ContextoUsuario): Acesso;
export function acessoSistema(empresaId: number): Acesso;      // perfil "sistema", grava sempre
export function plataforma<T>(fn: (tx: Tx) => Promise<T>): Promise<T>;
export function encerrarConexoes(): Promise<void>;
```

  Cada `run` e cada `plataforma` é uma transação: `SET LOCAL ROLE`, depois `set_config(chave, valor, true)` para as quatro chaves, depois `fn`. Serviços que chamam rede no meio (robô) usam vários `run` curtos, nunca um `run` aberto durante uma chamada externa.
- Consumes: estado do banco da Tarefa 3.

- [ ] **Step 1: Testes (falhando).** `acesso.test.ts`:

```ts
it("acessoUsuario enxerga só a própria empresa", ...);
it("acessoSistema grava e lê na empresa informada", ...);
it("plataforma lê empresas e usuários e não lê leads", ...);          // rejeita com erro de permissão
it("somenteLeitura lê e não grava", ...);
it("erro dentro de run desfaz tudo o que run gravou", ...);
it("depois de um run com erro, a conexão volta ao pool sem papel nem empresa", async () => {
  // pool de 1 conexão (PGPOOL_MAX=1): run que lança; em seguida, pela mesma conexão,
  // select current_user, current_setting('app.empresa_id', true)
  // → current_user é o usuário de conexão e a configuração é nula ou vazia
});
it("dois run simultâneos de empresas diferentes não se misturam", ...); // 50 pares em paralelo
it("valores de contexto não são interpolados em SQL", ...);             // empresaId = NaN → erro antes de tocar o banco
```

- [ ] **Step 2: Rodar e ver falhar.** Run: `pnpm --filter @workspace/db run test -- acesso`. Expected: FAIL.

- [ ] **Step 3: Implementar `acesso.ts`.** Validar `empresaId`, `usuarioId` e `membroId` como inteiros positivos antes de abrir a transação. O tamanho do pool vem de `PGPOOL_MAX` (padrão do `pg`).

- [ ] **Step 4: Rodar e ver passar.** Expected: PASS.

- [ ] **Step 5: Commit.** `git commit -m "Portas de acesso ao banco: usuário, sistema e plataforma"`

---

### Task 5: Auditoria

**Files:**
- Create: `lib/db/src/auditoria.ts`, `lib/db/test/auditoria.test.ts`
- Modify: `lib/db/src/index.ts`

**Interfaces:**
- Produces:

```ts
export const CAMPOS_PESSOAIS: ReadonlySet<string>; // name, nome, phone, telefone, email, cpfCnpj, cpf_cnpj,
                                                   // city, cidade, endereco, address, notes, content, caption, displayName
export interface EventoDeAuditoria {
  acao: string;            // ex.: "membro.criado", "convite.revogado", "empresa.suspensa"
  entidade: string;        // nome da tabela
  entidadeId?: string | number | null;
  antes?: Record<string, unknown> | null;
  depois?: Record<string, unknown> | null;
}
export function registrarAuditoria(
  tx: Tx,
  quem: { empresaId: number | null; usuarioId: number | null; membroId: number | null; perfil: PerfilDeContexto | "super_admin" },
  evento: EventoDeAuditoria,
): Promise<void>;
export function auditar(acesso: Acesso, tx: Tx, evento: EventoDeAuditoria): Promise<void>; // atalho com os dados do Acesso
```

  Em `antes` e `depois`, cada campo de `CAMPOS_PESSOAIS` é gravado como a cadeia `"alterado"` quando mudou, `"informado"` quando só existe em um dos lados, e omitido quando não mudou. Os demais campos são gravados com valor, só os que mudaram.
- Consumes: `Tx`, `Acesso` (Tarefa 4).

- [ ] **Step 1: Testes (falhando).**

```ts
it("grava quem, o quê e quando na mesma transação", ...);
it("não grava valores de dados pessoais", async () => {
  // antes {name:"Ana", phone:"+5581...", stage:"novo"} depois {name:"Ana Lima", phone:"+5581...", stage:"proposta"}
  // → antes {name:"alterado", stage:"novo"}  depois {name:"alterado", stage:"proposta"}
});
it("se a transação é desfeita, o registro não existe", ...);
it("se a auditoria falha, a alteração não acontece", ...);     // empresa_id de outra empresa → erro e nada gravado
it("o registro não pode ser alterado nem apagado pela aplicação", ...);
```

- [ ] **Step 2–4: Ver falhar, implementar, ver passar.** Run: `pnpm --filter @workspace/db run test -- auditoria`.

- [ ] **Step 5: Commit.** `git commit -m "Trilha de auditoria sem valores de dados pessoais"`

---

### Task 6: Identidade — primeiro acesso, convites e contexto

**Files:**
- Create: `artifacts/api-server/src/services/identidade.ts`, `artifacts/api-server/test/identidade.test.ts`
- Modify: `artifacts/api-server/src/lib/env.ts` (`superAdminEmails: string[]` de `SUPER_ADMIN_EMAILS`, separados por vírgula, em minúsculas)

**Interfaces:**
- Produces:

```ts
export interface UsuarioResolvido {
  id: number; email: string; nome: string | null; superAdmin: boolean;
  vinculos: Array<{ membroId: number; empresaId: number; empresaNome: string; perfil: Perfil;
                    situacao: "ativa" | "suspensa"; assinaturaVencida: boolean }>;
}
export function resolverUsuario(clerkUserId: string, deps: Dependencias): Promise<UsuarioResolvido>;

export type ErroDeAcesso = "sem_acesso" | "empresa_invalida" | "empresa_suspensa";
export function montarContexto(usuario: UsuarioResolvido, empresaPedida: string | undefined)
  : { ok: true; contexto: ContextoUsuario } | { ok: false; erro: ErroDeAcesso };

export function criarConvite(acesso: Acesso, dados: { email: string; perfil: Perfil }, deps: Dependencias)
  : Promise<{ id: number; token: string; expiraEm: Date; link: string | null }>;
export function revogarConvite(acesso: Acesso, conviteId: number): Promise<void>;
export class LimiteDoPlano extends Error { readonly limite: "usuarios" }
```

  Regras:
  - `resolverUsuario`: procura por `clerk_user_id`; se não existe, busca no Clerk e cria. E-mail sempre em minúsculas.
  - Se o e-mail está verificado e consta em `SUPER_ADMIN_EMAILS`: marca `super_admin` e garante vínculo `administrador` ativo na empresa de slug `pyx`.
  - Se o e-mail está verificado: cada convite pendente desse e-mail (não aceito, não revogado, não vencido) vira vínculo com o perfil do convite e é marcado como aceito.
  - Tudo isso em uma transação de `plataforma`, com auditoria (`usuario.criado`, `membro.criado`, `convite.aceito`).
  - Vínculos inativos não entram em `vinculos`.
  - `montarContexto`: `empresaPedida` ausente e um só vínculo → usa esse; ausente e vários → `empresa_invalida`; presente e não inteiro positivo → `empresa_invalida`; presente e a pessoa não é membro → `sem_acesso`; sem vínculo nenhum → `sem_acesso`; empresa suspensa → `empresa_suspensa`; assinatura vencida → contexto com `somenteLeitura: true`.
  - `criarConvite`: só administrador; e-mail em minúsculas; validade = `configuracoes.validadeConviteDias`; recusa com `LimiteDoPlano` quando membros ativos + convites pendentes ≥ `limite_usuarios`; convite pendente para o mesmo e-mail é substituído; chama `deps.clerk.convidar(email, urlDeRetorno)` e devolve o link; grava auditoria `convite.criado`. Falha do Clerk não desfaz o convite: devolve `link: null`.
- Consumes: `plataforma`, `Acesso`, `auditar`, `Dependencias`.

- [ ] **Step 1: Testes (falhando).** Clerk falso em memória.

```ts
it("primeiro acesso de e-mail em SUPER_ADMIN_EMAILS vira super administrador e administrador da PYX", ...);
it("e-mail em SUPER_ADMIN_EMAILS mas não verificado no Clerk não ganha nada", ...);
it("pessoa sem convite fica sem vínculo e montarContexto devolve sem_acesso", ...);
it("convite pendente vira vínculo com o perfil do convite", ...);
it("convite casa sem diferenciar maiúsculas", ...);            // convite "Ana@Exemplo.test", Clerk "ana@exemplo.test"
it("convite vencido, revogado ou já aceito não cria vínculo", ...);
it("e-mail não verificado não aceita convite", ...);
it("dois primeiros acessos simultâneos criam um só usuário e um só vínculo", ...); // Promise.all de 5
it("segundo acesso não repete nada nem duplica auditoria", ...);
it("montarContexto: cabeçalho ausente com um vínculo usa esse vínculo", ...);
it("montarContexto: cabeçalho ausente com dois vínculos devolve empresa_invalida", ...);
it("montarContexto: 'abc', '0', '-1', '1.5' devolvem empresa_invalida", ...);
it("montarContexto: empresa de onde não é membro devolve sem_acesso", ...);
it("montarContexto: empresa suspensa devolve empresa_suspensa", ...);
it("montarContexto: assinatura vencida devolve contexto somenteLeitura", ...);
it("vínculo desativado deixa de dar acesso", ...);
it("criarConvite respeita limite_usuarios contando membros ativos e convites pendentes", ...);
it("criarConvite por vendedor é recusado pelo banco", ...);
it("criarConvite devolve link nulo quando o Clerk falha, e o convite fica gravado", ...);
```

- [ ] **Step 2–4: Ver falhar, implementar, ver passar.** Run: `pnpm --filter @workspace/api-server run test -- identidade`.

- [ ] **Step 5: Commit.** `git commit -m "Identidade: primeiro acesso, convites e contexto de acesso"`

---

### Task 7: API atual adaptada ao acesso por empresa

**Files:**
- Create: `artifacts/api-server/src/middlewares/contexto.ts`, `artifacts/api-server/src/services/empresaDoCanal.ts`, `artifacts/api-server/test/acesso-api.test.ts`
- Delete: `artifacts/api-server/src/middlewares/requireAuth.ts`
- Modify: `artifacts/api-server/src/app.ts`, `routes/crm.ts`, `routes/conversations.ts`, `routes/campaigns.ts`, `routes/chat.ts`, `routes/whatsapp.ts`, `routes/cron.ts`, `services/conversations.ts`, `services/campaigns.ts`, `services/highValue.ts`, `lib/db/src/index.ts`, `artifacts/api-server/test/apoio.ts`, `artifacts/pyx-energia/src/auth-shell.tsx` (cabeçalho e tela "sem acesso"), `lib/api-client-react` (ponto único de requisição)

**Interfaces:**
- Produces:
  - `exigirAcesso(deps): RequestHandler` — resolve o usuário, monta o contexto a partir do cabeçalho `X-Empresa-Id` e define `req.acesso: Acesso` e `req.usuario: UsuarioResolvido`. Respostas: 401 `{"erro":"nao_autenticado"}`; 400 `{"erro":"empresa_invalida"}`; 403 `{"erro":"sem_acesso"}`; 403 `{"erro":"empresa_suspensa"}`; e, em contexto só de leitura, qualquer método diferente de `GET` responde 403 `{"erro":"assinatura_vencida"}`.
  - `exigirPerfil(...perfis: Perfil[]): RequestHandler` → 403 `{"erro":"perfil_sem_permissao"}`.
  - `exigirSuperAdmin(deps): RequestHandler` — não usa empresa; 403 `{"erro":"sem_acesso"}`.
  - `guardaDeEsquema(): RequestHandler` — em `/api`, exceto `/api/healthz`: se `ESQUEMA_REQUERIDO` não está em `migracoesAplicadas()`, responde 503 `{"erro":"banco_desatualizado"}`. Guarda o resultado positivo em memória.
  - `empresaDoCanal(canal: "site" | "whatsapp"): Promise<number>` — id da empresa cujo slug é `EMPRESA_PADRAO_SLUG`; sem a variável, a única empresa ativa; com mais de uma ativa e sem a variável, lança erro.
  - `@workspace/db` deixa de exportar `db` e `pool`.
  - As rotas `/api/leads`, `/api/tasks`, `/api/documents`, `/api/dashboard`, `/api/conversations` e `/api/campaigns` exigem `exigirAcesso` e, neste plano, `exigirPerfil("administrador")`.
  - Front: toda requisição do painel envia `X-Empresa-Id` (a empresa escolhida, guardada no navegador; a única, quando só há uma). Resposta `sem_acesso` mostra a tela "Você ainda não tem acesso. Peça um convite ao administrador da sua empresa." com botão de sair. O link "criar conta" some das telas de entrar.
- Consumes: `Acesso`, `acessoSistema`, `plataforma`, `resolverUsuario`, `montarContexto`, `ESQUEMA_REQUERIDO`, `migracoesAplicadas`.

- [ ] **Step 1: Testes novos (falhando).** `acesso-api.test.ts`, com duas empresas e um lead em cada:

```ts
it("usuário logado sem vínculo recebe 403 sem_acesso em todas as rotas de dados", ...); // percorre a lista de rotas
it("administrador da empresa A lista só os leads de A", ...);
it("administrador de A recebe 404 ao pedir, alterar ou baixar documento de lead de B", ...);
it("membro de A e de B sem cabeçalho recebe 400 empresa_invalida", ...);
it("cabeçalho de empresa de onde não é membro recebe 403 sem_acesso", ...);
it("cabeçalho 'abc' recebe 400 empresa_invalida", ...);
it("vendedor recebe 403 perfil_sem_permissao em /api/leads", ...);
it("empresa suspensa: 403 empresa_suspensa", ...);
it("assinatura vencida: GET funciona, POST/PATCH respondem 403 assinatura_vencida", ...);
it("banco sem a migração requerida: 503 banco_desatualizado e /api/healthz continua 200", ...);
it("lead do site entra na empresa do canal", ...);
it("webhook de empresa suspensa grava a mensagem e não gera resposta do robô", ...);
it("o disparo de campanhas percorre as empresas ativas, cada uma no seu contexto", ...); // campanha em A e em B, contatos não se cruzam
```

  E um teste de compilação: `lib/db/test/exportacoes.test.ts` confere que `Object.keys(await import("@workspace/db"))` não contém `db` nem `pool`.

- [ ] **Step 2: Rodar e ver falhar.** Run: `pnpm --filter @workspace/api-server run test -- acesso-api`. Expected: FAIL.

- [ ] **Step 3: Adaptar rotas e serviços.** Toda consulta passa a receber um `Acesso` e usar `acesso.run(tx => ...)`. Rotas autenticadas: um `run` por requisição. `services/conversations.ts`, `campaigns.ts` e `highValue.ts`: recebem `Acesso` como primeiro parâmetro de cada função pública; cada bloco de banco é um `run` próprio; nenhuma chamada a Gemini ou ao WhatsApp dentro de um `run`. Webhook e chat: `acessoSistema(await empresaDoCanal(...))`. Cron: `plataforma` lista as empresas ativas e, para cada uma, `acessoSistema(id)`. Com empresa suspensa, o robô grava a mensagem recebida e não responde. `apoio.ts` passa a criar usuário e vínculo de administrador para o `clerkUserId` de teste, para os testes da Tarefa 2 seguirem válidos.

- [ ] **Step 4: Remover as exportações `db` e `pool` de `@workspace/db`.** Run: `pnpm run typecheck`. Expected: sem erros (qualquer uso esquecido aparece aqui).

- [ ] **Step 5: Rodar tudo.** Run: `pnpm test`. Expected: PASS, incluindo todos os testes da Tarefa 2 sem alteração de asserção. Se uma asserção da Tarefa 2 precisar mudar, parar e relatar: é mudança de comportamento não planejada.

- [ ] **Step 6: Conferir no navegador.** Subir API e site locais com o Postgres de teste, usando um ponto de entrada só de desenvolvimento (`artifacts/api-server/src/dev.ts`) que chama `criarApp` com autenticação falsa. Esse arquivo não é importado por `index.ts` nem por `serverless.ts` e não entra no pacote de produção; não existe variável de ambiente que desligue o login. Em largura de celular: o painel abre e lista leads para o administrador; um usuário sem vínculo vê a tela "sem acesso".

- [ ] **Step 7: Commit.** `git commit -m "API e robô passam a trabalhar por empresa; acesso solto ao banco removido"`

---

### Task 8: Rotas de identidade e de plataforma

**Files:**
- Create: `artifacts/api-server/src/routes/identidade.ts`, `artifacts/api-server/src/routes/plataforma.ts`, `artifacts/api-server/test/identidade-api.test.ts`, `artifacts/api-server/test/plataforma-api.test.ts`
- Modify: `lib/api-spec/openapi.yaml`, gerados de `lib/api-zod` e `lib/api-client-react` (`pnpm --filter @workspace/api-spec run codegen`), `artifacts/api-server/src/routes/index.ts`

**Interfaces:**
- Produces (todas sob `/api`):

| Rota | Quem | Faz |
|---|---|---|
| `GET /eu` | qualquer logado (não exige empresa) | `{ usuario: {id, email, nome, superAdmin}, vinculos: [...], empresaAtiva: {id, nome, marca, configuracoes, perfil, somenteLeitura} \| null }` |
| `GET /membros` | administrador | membros da empresa com nome e e-mail |
| `PATCH /membros/:id` | administrador | muda `perfil` ou `ativo`; não pode desativar nem rebaixar o último administrador ativo (409 `ultimo_administrador`) |
| `GET /convites` | administrador | convites pendentes |
| `POST /convites` | administrador | `{email, perfil}` → 201 com `link`; 409 `limite_do_plano` |
| `DELETE /convites/:id` | administrador | revoga |
| `PATCH /empresa` | administrador | altera `marca` e `configuracoes`, validadas por `MarcaEmpresa` e `ConfiguracoesEmpresa` |
| `GET /plataforma/empresas` | super administrador | lista com plano, situação e uso (`usuarios`, `leads`) |
| `POST /plataforma/empresas` | super administrador | `{nome, slug, planoId, administradorEmail}` → cria empresa com configurações padrão vazias e um convite de administrador |
| `PATCH /plataforma/empresas/:id` | super administrador | `situacao`, `planoId`, `assinaturaVenceEm` |
| `GET /plataforma/planos`, `POST /plataforma/planos`, `PATCH /plataforma/planos/:id` | super administrador | planos e limites |

  Toda alteração grava auditoria. As rotas de plataforma nunca devolvem dado de negócio de empresa (nomes de leads, telefones, mensagens): só o que a tabela acima lista.
- Consumes: `exigirAcesso`, `exigirPerfil`, `exigirSuperAdmin`, `criarConvite`, `revogarConvite`, `auditar`, `plataforma`.

- [ ] **Step 1: Especificação OpenAPI e geração.** Acrescentar as rotas e os esquemas; rodar o codegen; `pnpm run typecheck` limpo.

- [ ] **Step 2: Testes (falhando).**

```ts
// identidade-api.test.ts
it("GET /eu devolve vínculos e a empresa ativa com marca e configurações", ...);
it("GET /eu de usuário sem vínculo devolve vinculos [] e empresaAtiva null, com 200", ...);
it("administrador convida, a pessoa entra e aparece em GET /membros", ...);
it("vendedor não lista membros nem convida", ...);                       // 403 perfil_sem_permissao
it("não desativa nem rebaixa o último administrador ativo", ...);        // 409 ultimo_administrador
it("PATCH /empresa recusa cor inválida e estado que não é UF", ...);     // 400
it("PATCH /empresa não altera plano nem situação mesmo se o corpo trouxer esses campos", ...);
it("cada alteração deixa um registro de auditoria com o autor", ...);
// plataforma-api.test.ts
it("quem não é super administrador recebe 403 em todas as rotas de plataforma", ...);
it("super administrador cria empresa e o administrador convidado entra nela", ...);
it("suspender a empresa bloqueia os membros dela e não afeta as outras", ...);
it("a lista de empresas traz contagens e nenhum dado de lead", ...);
it("super administrador não lê /api/leads de empresa da qual não é membro", ...); // 403 sem_acesso
it("slug repetido: 409", ...);
```

- [ ] **Step 3–5: Ver falhar, implementar, ver passar.** Run: `pnpm test`. Expected: PASS em tudo.

- [ ] **Step 6: Commit.** `git commit -m "Rotas de identidade, convites, empresa e plataforma"`

---

## Encerramento do plano 1A

- [ ] `pnpm run typecheck && pnpm test` limpos; `PORT=5000 BASE_PATH=/ pnpm run build` limpo.
- [ ] Revisão do branch inteiro por um revisor independente.
- [ ] Relatório ao dono: o que mudou, o que ainda não aparece nas telas, e o que falta dele (seção 8 do desenho).
- [ ] Escrever o plano 1B.
