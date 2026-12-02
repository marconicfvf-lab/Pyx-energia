# App PYX — Fase 1D (Homologação e publicação) — Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Pôr o App PYX da fase 1 no ar sem risco para os dados reais: primeiro numa prévia com banco de teste, para o dono conferir no celular; depois em produção, com cópia de segurança, ensaio sobre uma cópia dos dados reais e o aval do dono em cada passo.

**Architecture:** Três etapas com portão entre elas. (1) Homologação: o banco de teste do Supabase (`betpyx`) recebe as migrações e os dados de exemplo, e a prévia da Vercel deste branch passa a usar esse banco por variáveis próprias do branch. (2) Preparação: um fluxo manual do GitHub (`banco.yml`) passa a ser o único caminho para operar o banco de produção — conferir, ensaiar, copiar e migrar —, com a cadeia de conexão guardada como segredo do GitHub. (3) Publicação: conferir → ensaiar → copiar → migrar → variáveis → mesclar o PR 57 → conferir no ar. A contração do banco fica para o plano seguinte (1E), depois de o código novo estar no ar.

**Tech Stack:** o que já existe (executor `migrar`, comando `semear`, Postgres de teste local, Vitest contra Postgres real), mais: conector do Supabase (só para o `betpyx`), conector da Vercel (variáveis do branch e conferência da prévia), GitHub Actions com `workflow_dispatch`, `pg_dump`/`psql` 17 no executor do GitHub.

**Spec:** `docs/superpowers/specs/2026-12-01-app-pyx-fase-1-design.md` — seções 6.11 (migração do que está no ar), 8 (o que o dono precisa fazer) e 10 ("Fica para a 1D", "Contração do banco", "Conexão e ambiente"); `DEPLOY.md`, seção "Antes de publicar a fase 1"; `SPEC-app-pyx.md` §1 e §8.

## O que se sabe do ambiente (levantado em 02/12/2026, só leitura)

- **Vercel, projeto `pyx-energia`:** as variáveis `DATABASE_URL` de produção e de prévia existem e são ilegíveis (tipo sensível). Existe um Supabase criado pela integração da Vercel (plano gratuito, **sem cópia de segurança automática**), com as variáveis `POSTGRES_*` e `SUPABASE_*`. É quase certo que seja o banco de produção; a prova entra na Tarefa 8. Esse projeto não aparece no conector do Supabase desta sessão.
- **Login (Clerk):** a chave pública em todos os ambientes, inclusive produção, é de instância de desenvolvimento (`pk_test_`). Funciona nos endereços `*.vercel.app`, então a prévia pode usar o login de verdade. A instância é a mesma para prévia e produção.
- **WhatsApp:** `WHATSAPP_PROVIDER` vale `log` em todos os ambientes: nada é enviado de verdade hoje.
- **Faltam na Vercel:** `SUPER_ADMIN_EMAILS`, `EMPRESA_PADRAO_SLUG`, `APP_URL`.
- **Banco de teste:** projeto `betpyx` do Supabase (PostgreSQL 17, vazio desde 02/12/2026), alcançável pelo conector.
- **O repositório no GitHub é público**: código, documentos e os registros de execução do GitHub Actions são legíveis por qualquer pessoa.
- **Daqui não há conexão direta a banco remoto** (a saída de rede é só HTTPS): por isso a homologação usa o conector e a produção usa o fluxo do GitHub.

## Decisões deste plano

O dono pode rever qualquer uma.

1. **Homologação antes de tudo.** O dono abre o app no próprio celular, com login de verdade e dados de exemplo, antes de qualquer passo em produção.
2. **Homologação sem o dono colar senha nenhuma.** As migrações e os dados de exemplo entram no `betpyx` pelo conector. A prévia conecta com um usuário de banco próprio (`pyx_api`), criado só no `betpyx`, com senha gerada na hora e gravada só na Vercel (variável sensível do branch). A senha não vai para o repositório nem para a conversa escrita; passa pelas chamadas de ferramenta desta sessão — aceitável para um banco só com dados fictícios, não para produção.
3. **Produção só pelo fluxo `banco.yml`,** disparado à mão, com a cadeia de conexão como segredo do ambiente `producao` do GitHub (colada pelo dono no GitHub, nunca na conversa). Como o repositório é público, o fluxo nunca imprime linha de dado nem endereço; só contagens e nomes de tabelas e colunas. Nenhum arquivo de cópia vira artefato do GitHub.
4. **Cópia de segurança em dois níveis.** (a) Ensaio: o executor do GitHub baixa uma cópia dos dados reais para um Postgres descartável dentro dele, roda as migrações e confere; a cópia some com o executor. (b) Antes de migrar: cópia das tabelas atuais para um esquema `copia_AAAAMMDD` no próprio banco. O plano gratuito do Supabase não tem cópia automática.
5. **A API em produção continua conectando com o dono das tabelas na publicação,** como o `DEPLOY.md` descreve hoje. O usuário próprio da API em produção é da 1E; a homologação já roda com ele (decisão 2), o que serve de ensaio.
6. **Login:** publica-se com a instância atual do Clerk. A troca para a instância de produção do Clerk (`pk_live_`) muda o identificador de todos os usuários, então é feita na 1E, **antes de convidar a equipe**; até lá, só o dono entra.
7. **Fora deste plano, anotado no desenho:** recusa no servidor de envio a contato de exemplo (o provedor é `log` em todo ambiente), filtro `leadId` nas conversas, limite de taxa nas rotas públicas, índice de unidades, e os demais itens de "Fica para a 1D ou depois". Entram na 1E ou na preparação da fase 2.
8. **Contração do banco, remoção de `stage`, usuário próprio da API em produção e segunda empresa de verdade:** plano 1E, escrito depois de o código novo estar no ar por alguns dias.

## Portões (o que só anda com o "pode" do dono)

| Portão | Libera | O que o dono faz |
|---|---|---|
| A | Etapa 1 inteira (nada de produção) | Diz "pode"; decide quem grava o e-mail dele em `SUPER_ADMIN_EMAILS` da prévia |
| B | Mesclar em `main` o PR só com `banco.yml`; rodar `conferir` e `ensaiar` (só leitura em produção) | Cola o segredo no GitHub; cria um lead de teste pelo site |
| C | `copiar` e `migrar` em produção | Escolhe o horário; dispara ou autoriza o disparo |
| D | Mesclar o PR 57 (código novo no ar) | Variáveis de produção, Clerk restrito, "pode" final |

## Global Constraints

- Nunca tocar o banco de produção sem o "pode" do dono para aquele passo (portões B, C e D). Cada passo de produção é uma execução separada do fluxo.
- "Nunca coloque chaves, senhas ou tokens no código ou no repositório. Use variáveis de ambiente e um `.env.example` sem valores." Nenhuma cadeia de conexão em arquivo, registro, mensagem de commit ou conversa.
- O e-mail do dono é dado privado: não entra no repositório; só é gravado na Vercel se ele autorizar.
- "Dados pessoais e documentos de clientes: siga a seção 8. Na dúvida, restrinja o acesso." O repositório é público: nenhum passo imprime dado de lead, cliente ou usuário.
- "Toda regra de negócio precisa de teste automatizado." Os scripts de banco novos têm teste contra o Postgres de teste local, escrito antes do código.
- `semear` nunca roda em produção: o fluxo recusa a operação fora do ambiente `homologacao`, além das recusas do próprio comando.
- Prévia com dados de exemplo só com `WHATSAPP_PROVIDER` vazio ou `log`.
- Migrar antes de publicar; migrações só de expansão (`0001` a `0008`); conexão direta ou de sessão, nunca pooler de transação; mesmo papel que é dono das tabelas.
- Nenhuma migração nova neste plano, a não ser que a Tarefa 8 ache diferença entre a produção e `0000_base`.
- Interface em pt-BR; nada de uma empresa fixo no código.

## Review Focus

1. **O segredo errado.** O dono cola a cadeia de outro banco (por exemplo a do Supabase da integração, se o `DATABASE_URL` do app apontar para outro lugar). Esperado: `conferir` prova que é o banco que o site usa (acha o lead de teste criado pelo site) antes de qualquer escrita; sem essa prova, `copiar` e `migrar` recusam.
2. **Produção diferente de `0000_base`.** Coluna, índice ou tipo a mais ou a menos. Esperado: `conferir` lista as diferenças por nome e para; nada é marcado como base.
3. **Dado real que a migração não esperava** (etapa ou origem fora da lista, telefone repetido, texto vazio). Esperado: o ensaio falha no executor descartável, com a contagem do que não converteu, e a produção não é tocada.
4. **Vazamento pelo registro público do GitHub.** Esperado: os scripts só escrevem contagens e nomes; um teste confere que a saída de `conferir` e do ensaio não contém nenhum valor das tabelas de teste.
5. **A API com usuário que não é dono das tabelas** (homologação). Esperado: tudo o que as telas usam funciona; o que falhar é corrigido ou a homologação volta a usar o dono (com o dono colando a cadeia na Vercel).

## File Structure

- Create: `lib/db/scripts/conferir-banco.ts` — relatório só de leitura (versão, dono das tabelas, papéis, diferenças contra `0000_base`, contagens, valores distintos de etapa e origem, prova do lead de teste).
- Create: `lib/db/scripts/copiar-banco.ts` — copia as tabelas de `public` para `copia_AAAAMMDD`, confere contagens, recusa se o esquema já existir.
- Create: `lib/db/scripts/usuario-da-api.sql` — cria o papel de login da API (sem herança, só assume `app_pyx` e `plataforma_pyx`, lê `migracoes_aplicadas`, limites de tempo); a senha entra por parâmetro, nunca no arquivo.
- Create: `lib/db/test/conferir-banco.test.ts`, `lib/db/test/copiar-banco.test.ts`, `artifacts/api-server/test/usuario-da-api.test.ts`.
- Modify: `lib/db/src/migrar.ts` — opção `--imprimir <tag>`: escreve o SQL exato que o executor aplicaria para aquela migração (transação, limite de trava, registro em `migracoes_aplicadas`), para aplicar pelo conector.
- Modify: `lib/db/package.json` — comandos `conferir-banco`, `copiar-banco`.
- Create: `.github/workflows/banco.yml` — fluxo manual.
- Modify: `artifacts/api-server/src/services/documento.ts`, `routes/crm.ts` (máscara do documento do lead), telas e roteiro dos acertos da Tarefa 1.
- Modify: `DEPLOY.md`, `docs/roteiros/fase-1.md`, desenho (seções 7 e 10).

---

## Etapa 1 — Homologação (portão A)

### Task 1: Acertos que ficaram da 1C

**Files:** `artifacts/api-server/src/services/documento.ts`, `artifacts/api-server/src/routes/crm.ts`, `artifacts/api-server/test/` (teste novo junto dos de leads), `artifacts/pyx-energia/src/app/telas/lead/Dados.tsx` e sua lógica, `telas/auditoria/Auditoria.tsx`, `telas/leads/Leads.tsx` e `filtros.ts`, `telas/campanhas/campanhas.ts`, `e2e/conferencia-final.mjs`, `lib/api-spec/openapi.yaml`.

**Interfaces:**
- Consumes: `documentoParaQuemLe(documento, perfil)` de `services/documento.ts`.
- Produces: `GET /leads` e `GET /leads/{id}` devolvem `cpfCnpj` mascarado a quem não é administrador; `PATCH /leads/{id}` ignora `cpfCnpj` quando o valor recebido é a própria máscara.

- [ ] Teste (API, antes do código): vendedor lê lista e ficha do próprio lead com `cpfCnpj` mascarado e sem os dígitos escondidos em lugar nenhum da resposta; administrador lê inteiro; vendedor grava a ficha devolvendo o valor mascarado e o documento guardado não muda; vendedor grava um documento novo e ele é guardado.
- [ ] Implementar no servidor; OpenAPI e cliente gerado atualizados.
- [ ] Tela: o formulário de dados do lead não devolve a máscara como valor novo (teste de lógica).
- [ ] Auditoria: a primeira página busca de novo ao abrir a tela. Leads no celular: a lista da aba é sempre filtrada pela etapa da aba (teste em `filtros.test.ts`). Campanhas: a frase "fora disso, nada sai e o motivo aparece aqui" sai da confirmação de ativar e de retomar (teste). `conferencia-final.mjs`: a linha "folha-mais" conta erro de página e resposta 5xx.
- [ ] Se o dono responder que os envios automáticos param com a assinatura vencida: `runCampaignPass` e as respostas do robô passam a pular empresa com assinatura vencida, com teste; e a frase da plataforma volta a dizer que nada é enviado. Se responder que continuam, nada muda.
- [ ] `pnpm run typecheck && pnpm test`, build e `conferir-pacote` passam. Commit.

### Task 2: Banco de homologação

**Files:** `lib/db/src/migrar.ts`, `lib/db/test/migrar.test.ts` (ou o arquivo de testes do executor).

**Interfaces:**
- Produces: `pnpm --filter @workspace/db run migrar -- --imprimir <tag>` escreve em stdout o SQL de uma migração como o executor a aplicaria; não conecta em banco nenhum.

- [ ] Teste (antes do código): num banco de teste vazio, aplicar com `psql` a saída de `--imprimir` de `0000` a `0008`, na ordem, deixa `pg_dump --schema-only` idêntico ao de um banco migrado pelo executor, e `migracoes_aplicadas` com as mesmas nove linhas.
- [ ] Implementar `--imprimir`.
- [ ] Aplicar no `betpyx`, pelo conector, uma migração por chamada, conferindo `migracoes_aplicadas` depois de cada uma. Parar no primeiro erro.
- [ ] Dados de exemplo: rodar `semear` no banco local, exportar só os dados (`pg_dump --data-only --column-inserts`) e aplicar no `betpyx` pelo conector; conferir que as contagens por tabela são iguais às do banco local e que `semear` rodado de novo no local continua idempotente. Se o conector recusar algum passo, a alternativa é a operação `semear` do fluxo do GitHub no ambiente `homologacao` (o dono cola a cadeia do `betpyx` como segredo desse ambiente).
- [ ] Fechar a API de dados do Supabase para o esquema `public` do `betpyx` (retirar os privilégios de `anon` e `authenticated`) e conferir com os avisos de segurança do conector.

### Task 3: Prévia ligada à homologação

**Files:** `lib/db/scripts/usuario-da-api.sql`, `artifacts/api-server/test/usuario-da-api.test.ts`, `DEPLOY.md`.

**Interfaces:**
- Produces: papel `pyx_api` (login, sem herança, membro de `app_pyx` e `plataforma_pyx`, `SELECT` em `migracoes_aplicadas`, `statement_timeout`, `lock_timeout` e `idle_in_transaction_session_timeout` definidos).

- [ ] Teste (antes): com a API conectada como um papel criado pelo script (e não como dono das tabelas), passam a conferência de esquema, `GET /eu`, uma leitura e uma gravação por porta (`acessoUsuario`, `acessoSistema`, `plataforma`), o formulário público e o manifesto; e o papel não lê nem grava tabela nenhuma sem assumir um dos dois papéis.
- [ ] Criar o script; corrigir o que o teste mostrar que hoje depende de ser dono.
- [ ] No `betpyx`: criar `pyx_api` com senha gerada na hora. Na Vercel, só para a prévia do branch `claude/awesome-hopper-jhg20r`: `DATABASE_URL` (sensível; pooler do Supabase, usuário `pyx_api`), `WHATSAPP_PROVIDER=log`, `EMPRESA_PADRAO_SLUG=pyx`, `APP_URL` com o endereço da prévia e `SUPER_ADMIN_EMAILS` (pelo dono, ou por mim se ele autorizar).
- [ ] Nova prévia; conferir: `/api/healthz` responde 200, `/api/manifesto?empresa=pyx` devolve a marca, `/painel/entrar` mostra o login, e a página inicial do site continua igual.
- [ ] `DEPLOY.md`: como a homologação é montada e como desmontar (apagar as variáveis do branch e o papel).

### Task 4: O dono confere no celular

- [ ] Entregar ao dono o endereço da prévia e o roteiro `docs/roteiros/fase-1.md` (partes 1 a 5), com o que muda por ser login de verdade: ele entra com o próprio e-mail e cai como administrador da PYX de exemplo; para ver como vendedor, convida um segundo e-mail dele.
- [ ] No Clerk (passo do dono, com instrução tela a tela): cadastro restrito a convidados e e-mail verificado obrigatório.
- [ ] Recolher o que ele anotar; uma rodada de acertos com teste e revisão; nova prévia.

**Portão:** a Etapa 2 começa quando o dono disser que a homologação está boa.

## Etapa 2 — Preparar a publicação (não toca produção)

### Task 5: Ferramentas do banco

**Files:** `lib/db/scripts/conferir-banco.ts`, `lib/db/scripts/copiar-banco.ts`, testes correspondentes, `lib/db/package.json`.

**Interfaces:**
- Produces: `conferir-banco` (só leitura; código de saída 0 só se: PostgreSQL ≥ 16, o usuário da conexão é dono de `leads` e tem `CREATEROLE`, `app_pyx` e `plataforma_pyx` não existem com privilégios, a estrutura é igual à de `0000_base`, e — quando recebe `--lead-de-teste <nome>` — existe um lead com aquele nome criado nas últimas 24 horas). `copiar-banco` (cria `copia_AAAAMMDD` com uma tabela por tabela de `public`, confere contagens, recusa se o esquema já existir ou se `conferir-banco` não passou naquela execução).

- [ ] Testes (antes): cada condição de `conferir-banco` falhando sozinha, com a mensagem dizendo o quê; diferença de estrutura listada por tabela e coluna; a saída inteira não contém nenhum telefone, nome, e-mail ou documento das linhas de teste; `copiar-banco` deixa contagens iguais e não altera `public`; segunda execução no mesmo dia é recusada.
- [ ] Implementar.
- [ ] Ensaio local completo: banco no formato de `0000_base` com dados representativos (o teste de migração de dados atuais já tem esse conjunto) → `conferir-banco` → `copiar-banco` → `migrar` → suíte da API. Commit.

### Task 6: Fluxo manual `banco.yml`

**Files:** `.github/workflows/banco.yml`, `DEPLOY.md`.

- [ ] `workflow_dispatch` com entradas `ambiente` (`homologacao` | `producao`), `operacao` (`conferir` | `ensaiar` | `copiar` | `migrar` | `semear`), `ref` e `lead_de_teste`. O trabalho usa o ambiente do GitHub de mesmo nome e lê o segredo `DATABASE_URL_DONO` dele. `semear` é recusado fora de `homologacao`. `copiar` e `migrar` rodam `conferir` antes, na mesma execução. `ensaiar`: `pg_dump` da origem para o disco do executor → restaura no Postgres 17 do próprio executor → `migrar` → contagens antes e depois por tabela, valores de etapa convertidos, linhas que não converteram → apaga o arquivo. Nenhum `upload-artifact`. `concurrency` de um por ambiente.
- [ ] `DEPLOY.md`: passo a passo do dono para criar os ambientes e colar o segredo (onde copiar a cadeia de conexão direta na Vercel, onde colar no GitHub), e a ordem das operações.
- [ ] PR separado, só com `banco.yml` e o trecho do `DEPLOY.md`, para `main` (o GitHub só mostra o botão de disparo de fluxos que estão no ramo principal). Mesclar depende do portão B.

## Etapa 3 — Publicar (portões B, C e D)

### Task 7: Conferir e ensaiar (portão B — só leitura em produção)

- [ ] Dono: cola o segredo no ambiente `producao`; diz se o projeto antigo no Replit ainda existe e está ligado ao banco (se estiver, é desligado antes de seguir); cria pelo formulário do site um lead com o nome combinado.
- [ ] `conferir` com `lead_de_teste`. Se o lead não aparecer, o segredo é de outro banco: parar e corrigir o segredo.
- [ ] Diferenças contra `0000_base`: cada uma vira uma decisão registrada (ajustar a base, ou migração própria testada). Só segue com `conferir` verde.
- [ ] `ensaiar`. Só segue com zero linha sem converter e contagens iguais. Relatar ao dono, em palavras simples, o que o ensaio mostrou.

### Task 8: Copiar e migrar (portão C)

- [ ] Horário de pouco movimento combinado com o dono. `copiar`, depois `migrar` (`0001` a `0008`), cada um numa execução.
- [ ] Conferir que o que está no ar hoje continua funcionando sobre o banco migrado: formulário do site grava lead, painel atual abre e lista. O lead de teste é apagado pelo dono no painel.
- [ ] Se `migrar` parar por tempo de trava: rodar de novo, como o `DEPLOY.md` descreve. Se parar por erro: nada daquele arquivo ficou no banco; diagnosticar no ensaio, não em produção.

### Task 9: Código novo no ar (portão D)

- [ ] Vercel, produção: `SUPER_ADMIN_EMAILS` (dono), `EMPRESA_PADRAO_SLUG=pyx`, `APP_URL=https://pyxenergia.com`. API de dados do Supabase fechada para `public` em produção (operação do fluxo ou passo do dono no painel do Supabase).
- [ ] PR 57: atualizar com `main`, verificação automática verde, sair de rascunho, mesclar.
- [ ] No ar: `/api/healthz`; o site e o formulário; o dono entra em `/painel`, vira super administrador e administrador da PYX, vê os leads reais nas seis etapas; roteiro, partes 1 e 5, com os dados reais (sem criar convites ainda — decisão 6).
- [ ] Plano de volta, se algo grave aparecer: republicar a versão anterior pela Vercel e rodar o `UPDATE` do `DEPLOY.md` ("Se for preciso voltar à versão anterior") pelo fluxo.
- [ ] Desmontar a homologação ou mantê-la, conforme o dono preferir. Atualizar o desenho (seções 7 e 10) e o `DEPLOY.md` com o que foi feito de verdade.
- [ ] Relatório ao dono e proposta do plano 1E (contração, usuário próprio da API em produção, remoção de `stage`, instância de produção do Clerk antes de convidar a equipe, itens da decisão 7).
