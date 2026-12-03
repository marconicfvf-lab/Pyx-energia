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
| `SUPER_ADMIN_EMAILS` | sim | E-mails (verificados no Clerk), separados por vírgula, dos super administradores da plataforma. É a fonte da verdade a cada acesso: quem sai da lista perde o papel |
| `EMPRESA_PADRAO_SLUG` | sim, com mais de uma empresa | Slug da empresa dona do site, do chat e do número de WhatsApp. Vazia, só funciona com uma única empresa cadastrada; criar a segunda empresa pela plataforma é recusado (`409 empresa_padrao_indefinida`) enquanto ela não apontar para uma empresa existente |
| `APP_URL` | sim | Endereço público do site (padrão `https://pyxenergia.com`). O convite do Clerk redireciona para `${APP_URL}/sign-up` e o alerta de lead de alto consumo aponta para `${APP_URL}/painel` |
| `PGPOOL_MAX` | não | Máximo de conexões do pool da API (padrão do `pg`: 10) |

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

# o mesmo, mas só se o banco ainda não tem histórico (é o que o fluxo `Banco` usa):
# repetir depois de uma trava continua de onde parou, sem marcar a base de novo
DATABASE_URL=... pnpm --filter @workspace/db run migrar -- --marcar-base-se-sem-historico
```

Cada arquivo roda em uma transação: se uma instrução falha, nada daquele arquivo
fica no banco. `--marcar-base` falha se a tabela `leads` não existir ou se já
houver migração registrada.

Cada migração espera no máximo `MIGRAR_LOCK_TIMEOUT` (padrão `5s`; aceita
valores como `500ms`, `10s`, `1min`) por uma trava do banco. Se o tempo estoura,
o executor para com a mensagem de qual migração não conseguiu a trava, e nada
daquele arquivo é aplicado nem registrado. É de propósito: uma migração parada
esperando trava deixaria todas as requisições do sistema no ar enfileiradas
atrás dela. Rode em horário de pouco movimento e, se estourar, rode de novo.

Migrações em produção são manuais e só com autorização do dono do projeto. O
deploy e o `post-merge` não rodam migração. O dono as roda pelo fluxo `Banco` do
GitHub (seção "Fluxo manual do banco", abaixo).

Quando o banco recusa uma migração, a linha de comando imprime só a migração, o
código do erro (SQLSTATE) e os nomes de esquema, tabela, coluna, restrição e tipo
envolvidos: a mensagem do driver pode trazer o valor de uma linha, e o log do
GitHub é público. Para depurar numa máquina local, `MIGRAR_ERRO_COMPLETO=1`
imprime a mensagem inteira (nunca defina isso no fluxo).

### Imprimir uma migração como SQL

Quando o banco só é alcançável por uma ferramenta que executa texto SQL (sem
conexão direta da máquina de quem migra), `--imprimir` escreve na saída padrão o
SQL que aplica exatamente uma migração como o executor a aplicaria: cria
`migracoes_aplicadas` se faltar e, numa transação, ajusta o `lock_timeout`, roda
as instruções do arquivo e registra a tag. Não abre conexão nem precisa de
`DATABASE_URL`; tag desconhecida é erro.

```bash
pnpm --silent --filter @workspace/db run migrar -- --imprimir 0003_empresa_nas_tabelas_de_negocio
```

O texto vale para `psql -v ON_ERROR_STOP=1 -f` e para a consulta de protocolo
simples de um driver (um único texto, sem comandos do psql). Aplique uma tag por
vez, na ordem, e confira `migracoes_aplicadas` depois de cada uma; pare no
primeiro erro. Aplicar de novo uma tag já registrada falha e não deixa nada. Um
teste garante que aplicar assim as nove migrações deixa o esquema (`pg_dump
--schema-only`) igual ao de um banco migrado pelo executor.

## Antes de publicar a fase 1

A fase 1 muda o banco (empresas, usuários, vínculos, convites, auditoria e
segurança por linha) e a API passa a exigir esse esquema. Na ordem:

1. **PostgreSQL 16 ou mais novo.** As migrações usam `GRANT ... WITH SET`.
2. **Cópia de segurança** do banco antes de qualquer migração (operação `copiar`
   do fluxo `Banco`).
3. **Conferir que o esquema de produção é igual a `0000_base`** antes de
   `--marcar-base`: a marcação não executa nada, só registra que a base já
   existe. Diferenças precisam ser resolvidas antes.
4. **Migrar com o mesmo papel que é dono das tabelas e que a API usa** (o
   usuário de `DATABASE_URL`). O executor aborta se `leads` pertencer a outro
   papel. Esse papel precisa de `CREATEROLE`: a migração cria os papéis
   `app_pyx` e `plataforma_pyx` e os concede a ele mesmo. Esses dois papéis não
   podem existir antes com privilégios (login, superusuário, `BYPASSRLS`,
   `CREATEROLE`, `CREATEDB`, replicação) nem como membros de outro papel; a
   migração recusa nesse caso.
5. **Conexão direta para migrar**, não um pooler em modo transação (como o
   PgBouncer na porta de transação do Supabase): cada arquivo roda numa
   transação e o executor usa trava consultiva de sessão.
6. **Migrar ANTES de publicar o código.** Sem a migração `0008_teto_da_margem_da_usina`
   registrada (ou sem o papel da API conseguir assumir `app_pyx` e
   `plataforma_pyx`), toda rota `/api` responde `503` (exceto `/api/healthz`); o webhook do WhatsApp
   responde `200` e não processa a mensagem.
7. **Configurar `SUPER_ADMIN_EMAILS`, `EMPRESA_PADRAO_SLUG` e `APP_URL`** (tabela
   acima).
8. **Clerk restrito a convidados**: cadastro só por convite (modo restrito),
   e-mail verificado obrigatório, e a rota `/sign-up` mantida, porque o convite
   leva a `${APP_URL}/sign-up`.
9. **Se o banco for Supabase**, desligar a API de dados (PostgREST) para estas
   tabelas ou para o esquema `public`: a segurança por linha da fase 1 é feita
   para os papéis da API, não para os papéis `anon`/`authenticated` do Supabase.
10. **Prévia de homologação (dados de exemplo):** `WHATSAPP_PROVIDER` fica sem
    valor ou `log`; nunca as chaves de produção do WhatsApp (Evolution ou Cloud)
    num ambiente com dados de exemplo. Os telefones de exemplo usam o DDD 20,
    que não existe, mas o servidor não recusa o envio por provedor real a um
    contato de exemplo: a regra é a configuração da prévia.

### As migrações da fase 1

`0001` a `0004` (empresas, identidade, auditoria, segurança por linha), `0005`
(cadastros), `0006` (funil de 6 etapas, origem, carteira do vendedor), `0007`
(acertos da revisão) e `0008` (teto da margem da usina: a margem própria da usina
nunca passa da do gerador; a migração para, listando as usinas, se já houver uma
acima do gerador) são todas de expansão: o código que está hoje no `main`
continua funcionando sobre o banco migrado. Rodam juntas, na ordem, antes de
publicar o código novo. A contração (remover a coluna antiga de etapa, os
índices únicos antigos e forçar a segurança por linha) é uma migração à parte,
feita depois de o código novo estar no ar.

### Se for preciso voltar à versão anterior

Entre a migração e a contração, voltar é republicar a versão anterior do código;
o banco migrado serve às duas. Um cuidado, se o código novo já tiver sido usado:
ele grava no histórico do lead um tipo de registro (`mudanca_responsavel`) que o
código antigo não conhece, e as telas de detalhe e de histórico desses leads
responderiam erro. Antes de republicar, como dono das tabelas:

```sql
UPDATE activities SET type = 'nota' WHERE type = 'mudanca_responsavel';
```

O texto do registro ("Responsável alterado de ... para ...") é mantido; só o
tipo passa a ser nota.

### Segunda empresa só depois da contração

Enquanto existirem os índices únicos antigos (telefone do lead, conversa por
canal e contato, descadastro por telefone), um mesmo telefone não pode estar em
duas empresas: a segunda recebe "contato em atendimento" e não consegue
cadastrar, o que também revela que o número existe em outra empresa. Não criar
uma segunda empresa de verdade antes da migração de contração.

## Fluxo manual do banco (GitHub)

O dono mexe no banco de produção só por um fluxo do GitHub chamado **Banco**. Ele
só roda quando você o dispara, e cada passo de produção é uma execução separada:
nada acontece sem o seu "pode" para aquele passo.

O repositório e o registro (log) das execuções são **públicos**. Por isso as
ferramentas imprimem só contagens e nomes de tabelas e colunas: nunca o conteúdo de
uma linha (nome, telefone, documento) nem o endereço do banco. A conexão fica
guardada num segredo do GitHub, que o GitHub esconde dos registros.

### Preparar (uma vez só)

Faça tudo no navegador do celular, pedindo a "versão para computador" do GitHub
(o aplicativo do GitHub não mostra estas telas).

**1. Criar os dois ambientes**

1. Abra o repositório no GitHub e toque em **Settings**.
2. No menu, toque em **Environments** e depois em **New environment**.
3. Nome: `producao` (sem acento). Toque em **Configure environment**.
4. Recomendado: marque **Required reviewers**, escolha o seu usuário e toque em
   **Save protection rules**. Assim o GitHub pede o seu "aprovar" antes de cada
   execução em produção.
5. Repita com o nome `homologacao`.

**2. Copiar a conexão direta do banco na Vercel**

1. Abra a Vercel, entre no projeto e toque em **Storage**.
2. Toque no banco (o Supabase) e procure as variáveis de ambiente do banco.
3. Copie o valor de **`POSTGRES_URL_NON_POOLING`** (toque em mostrar e depois em
   copiar). É a conexão direta. Ela termina em `:5432/postgres` (ou em
   `:5432/postgres?sslmode=require`).
4. **Nunca** use `POSTGRES_URL` nem `POSTGRES_PRISMA_URL`: usam a porta `6543`
   (pooler em modo transação), que não serve para migrar.

**3. Colar no GitHub (e só lá)**

1. No GitHub: **Settings**, **Environments**, toque em `producao`.
2. Em **Environment secrets**, toque em **Add environment secret**.
3. **Name:** `DATABASE_URL_DONO`. **Value:** cole o que copiou. Toque em
   **Add secret**.
4. Para a `homologacao`, repita com a conexão direta do banco de homologação.

Cole essa conexão somente nesse campo do GitHub: nunca numa conversa, num
e-mail, num comentário do GitHub nem num arquivo. Ela é a chave do banco. O
usuário dessa conexão precisa ser o dono das tabelas (o mesmo que a API usa).

### Rodar uma operação

1. No GitHub, toque em **Actions** e, na lista, em **Banco**.
2. Toque em **Run workflow** e preencha:
   - **Use workflow from:** `main`.
   - **ambiente:** `producao` (ou `homologacao`).
   - **operacao:** uma das cinco abaixo.
   - **ref:** o ramo com as migrações. Deixe vazio para usar o do próprio fluxo.
   - **lead_de_teste:** o nome de um lead que o próprio site criou nas últimas 24
     horas. Para ter um, preencha a calculadora do site com um nome inconfundível
     (por exemplo `Teste Banco 0412`) e use exatamente esse nome aqui. É a prova
     de que a conexão guardada é mesmo a do banco do site. Obrigatório para
     `copiar` e, em `producao`, para `migrar`; nos demais pode ficar vazio.
3. Toque em **Run workflow**. Se pediu aprovação, toque em **Review deployments**,
   marque `producao` e **Approve and deploy**.
4. Abra a execução. Marca verde: passou. X vermelho: abra o passo vermelho e leia a
   mensagem; ela diz o que falhou. Para repetir, rode de novo com os mesmos campos.

### A ordem, e o que cada operação muda em produção

Rode uma de cada vez, na ordem, e só passe para a seguinte quando a anterior der
verde.

| Ordem | Operação | Muda algo em produção? | O que faz |
| --- | --- | --- | --- |
| 1 | `conferir` | **Não** (só lê) | Compara o banco com o esquema esperado pelas migrações e confere o lead de teste. |
| 2 | `ensaiar` | **Não** | Faz o `conferir`, copia os dados para um Postgres temporário do próprio GitHub, aplica todas as migrações nessa cópia e mostra, por tabela, as linhas antes e depois, a conversão das etapas dos leads e quantas linhas não converteram. Aprova só se as contagens forem iguais e nenhuma linha ficar sem converter. |
| 3 | `copiar` | **Sim, só acrescenta**: cria o esquema `copia_AAAAMMDD` no banco | Cópia de segurança. Faz o `conferir` antes e recusa sem o lead de teste. Confere as contagens da cópia. |
| 4 | `migrar` | **Sim** | Faz o `conferir` antes (na mesma execução). Se o banco ainda não tem histórico, registra a base e aplica as migrações `0001` a `0008`. Todas são de expansão. |
| só na homologação | `semear` | Sim, na homologação | Carrega dados de exemplo. O fluxo **recusa** fora da `homologacao`, além das recusas do próprio comando. |

Se `migrar` parar por causa de uma trava ("uma tabela está em uso"), nada daquela
migração ficou no banco: rode `migrar` de novo, de preferência com pouco movimento.
Ele continua de onde parou. Depois de migrar, rode `conferir` outra vez para ver
que está tudo certo e **só então** publique o código novo (seção "Antes de publicar
a fase 1").

### O que você precisa saber sobre segurança e privacidade

- **Os registros são públicos.** Se aparecer neles qualquer nome, telefone,
  e-mail, documento ou parte do endereço do banco, avise na hora e apague a
  execução (**Actions**, a execução, menu `...`, **Delete workflow run**). As
  ferramentas foram feitas e testadas para não imprimir isso, mas a regra é
  conferir.
- **Nenhuma cópia dos dados vira arquivo para baixar.** O `ensaiar` copia os dados
  para o disco de um Postgres temporário do executor do GitHub, que é apagado ao
  fim da execução. O fluxo não usa `upload-artifact` nem guarda dados em cache.
- **O banco de referência fica no executor.** A conferência monta o esquema
  esperado num Postgres 17 temporário, vazio a cada execução, que existe só
  enquanto a execução roda. Nada é montado em produção.
- **`sslmode=require` na conexão** é tratado como o `psql` trata: a conexão é
  criptografada, mas a cadeia de certificados não é verificada (é o que o
  Supabase exige aqui). Isso protege contra quem escuta a rede, não contra quem
  se faz passar pelo servidor.
- **O código que roda é o do `ref`**, com acesso ao segredo. Use `ref` só de
  ramos que você conhece, mantenha poucas pessoas com permissão de escrita no
  repositório e use **Required reviewers** em `producao`.
- Uma operação por vez em cada ambiente: se você disparar duas, a segunda espera a
  primeira terminar.

## Homologação (prévia do branch)

A homologação é um banco separado do de produção, com a API da prévia de um
branch ligada a ele. Nada nela toca produção e nenhuma mensagem real de WhatsApp
sai.

**Como montar**

1. Esquema: rode `migrar` no ambiente `homologacao` do fluxo `Banco` (seção
   acima) ou, se o banco só for alcançável por uma ferramenta que executa SQL,
   aplique as migrações como SQL impresso por `--imprimir` (seção Migrações), uma
   por vez, com o papel que será dono das tabelas.
2. Papel da API: a API não se conecta como dono das tabelas, e sim como um papel
   próprio, criado por `lib/db/src/usuario-da-api.ts`. Gere uma senha na hora e
   renderize o SQL (a saída contém a senha: encaminhe direto ao banco e não a
   guarde nem a registre):

   ```bash
   # lê a senha sem mostrá-la e sem gravá-la no histórico do terminal
   read -rs -p 'Senha do papel da API: ' PYX_API_SENHA && export PYX_API_SENHA
   pnpm --silent --filter @workspace/db run usuario-da-api [nome-do-papel]
   unset PYX_API_SENHA
   ```

   O nome padrão é `pyx_api`. Execute o SQL com o mesmo papel que roda as
   migrações (ele precisa criar papéis, administrar `app_pyx` e `plataforma_pyx`
   e ser dono de `migracoes_aplicadas`). O papel nasce com login, sem herança e
   sem superusuário; só pode assumir `app_pyx` e `plataforma_pyx` (`set local
   role`, dentro de cada transação), lê `migracoes_aplicadas` para a conferência
   de esquema e não lê nem grava nenhuma outra tabela sem assumir um deles.
   Ficam gravados no papel: `statement_timeout` de 30 s, `lock_timeout` de 5 s e
   `idle_in_transaction_session_timeout` de 30 s (constantes em
   `LIMITES_DO_USUARIO_DA_API`). A falha deixa tudo como estava; para trocar a
   senha de um papel que já existe, use `alter role` direto no banco.
3. Variáveis na hospedagem, só para a prévia do branch (nunca para produção):
   `DATABASE_URL` (marcada como sensível; endereço do pooler do banco de
   homologação, com o papel da API e a senha dele), `WHATSAPP_PROVIDER=log`,
   `EMPRESA_PADRAO_SLUG=pyx`, `APP_URL` (endereço da prévia) e
   `SUPER_ADMIN_EMAILS` (e-mails dos administradores da plataforma, definidos
   pelo dono).
4. Gere uma nova prévia e confira: `/api/healthz` responde 200,
   `/api/manifesto?empresa=pyx` devolve a marca e `/painel/entrar` mostra o login.

**O que a primeira montagem ensinou (Supabase, 02/12/2026)**

- **Dados de exemplo:** rode `semear` num banco local migrado e leve só os dados
  (`pg_dump --data-only --inserts`) para a homologação, numa transação, com os
  gatilhos de usuário de `leads`, `activities`, `messages`, `follow_up_tasks`,
  `usinas` e `geradores` desligados durante a carga (senão a carga do histórico
  mexe na data de movimentação dos leads e nenhum aparece parado) e religados no
  fim. Confira por soma de verificação, tabela por tabela, contra o banco local.
- **API de dados do Supabase:** o Supabase concede tudo em `public` aos papéis
  `anon`, `authenticated` e `service_role`, inclusive para tabelas futuras.
  Revogue (tabelas, sequências, funções e os privilégios padrão) logo depois das
  migrações; `migracoes_aplicadas` não tem segurança por linha.
- **Endereço do pooler:** a hospedagem sem IPv6 precisa do pooler, e o servidor
  dele muda de projeto para projeto (`aws-0-…`, `aws-1-…`, `aws-2-…`). No servidor
  errado a resposta é "tenant/user not found". O endereço certo está no painel do
  Supabase, em Connect.
- **Usuário no pooler:** `nome-do-papel.identificador-do-projeto`, porta 6543
  (modo transação). A segurança por linha funciona por ele: sem contexto o papel
  não lê nenhuma linha; com a empresa e o perfil definidos na transação, lê só as
  dela.
- **TLS:** termine a `DATABASE_URL` com `?sslmode=require&uselibpqcompat=true`.
  Sem o segundo parâmetro o driver exige uma cadeia de certificados pública, que
  o pooler do Supabase não apresenta, e a conexão falha.

**Como desmontar**

1. Apague, na hospedagem, as variáveis do branch (as cinco acima).
2. Apague o papel, com o papel dono das tabelas, no banco de homologação:
   `drop owned by pyx_api; drop role pyx_api;` (ou o nome que usou).
3. Se não for mais usar, apague o banco de homologação no provedor.

## Testes com Postgres local

```bash
pnpm --filter @workspace/db run pg-teste -- iniciar   # sobe o Postgres de teste em 127.0.0.1:54329
pnpm test
pnpm --filter @workspace/db run pg-teste -- parar
```

`DATABASE_URL_TESTE` (padrão `postgres://postgres@127.0.0.1:54329/postgres`)
aponta para o servidor onde cada teste cria um banco descartável. Precisa ser um
superusuário em `localhost`, `127.0.0.1` ou `::1`; outro host é recusado, a
menos que `PERMITIR_BANCO_DE_TESTE_REMOTO=1`. Os bancos de teste pertencem ao
papel `pyx_dono_teste` (login sem senha, `CREATEROLE`, sem superusuário), criado
na primeira execução, e a aplicação testada conecta como ele.
