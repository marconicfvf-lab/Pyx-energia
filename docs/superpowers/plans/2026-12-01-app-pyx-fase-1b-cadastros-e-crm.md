# App PYX — Fase 1B (Cadastros e CRM, servidor) — Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dar ao servidor os cadastros (distribuidoras, geradores, usinas, entidades faturadoras, clientes, unidades consumidoras) e o CRM da especificação (funil de 6 etapas, origem, responsável, parados, motivo de perda, carteira do vendedor), com as regras de acesso garantidas no banco.

**Architecture:** Duas migrações de expansão sobre a base da 1A. As regras que não podem depender de quem chama (etapa nova em sincronia com a antiga, origem classificada, data da última movimentação, campos que o vendedor não altera, margem e piso das usinas) ficam em gatilhos e restrições do banco; as regras de fluxo (transições, motivo de perda, cliente obrigatório, limite do plano) ficam em funções de serviço sem dependência de transporte. As rotas ganham um bloco aberto ao vendedor, cujo alcance é limitado pelas políticas de linha.

**Tech Stack:** o mesmo da 1A — pnpm workspaces, TypeScript 5.9, Express 5, Drizzle ORM 0.45 + drizzle-kit (só para gerar SQL), node-postgres, PostgreSQL 16+, OpenAPI + orval, Vitest, Supertest.

**Spec:** `docs/superpowers/specs/2026-12-01-app-pyx-fase-1-design.md`, seções 6.3 a 6.8, 6.12 e a lista "Para a 1B" da seção 10; e `SPEC-app-pyx.md`. Este plano é só servidor. As telas, os dados de exemplo, o roteiro e a contração do banco são do plano 1C.

## Situação: executado

As tarefas 1 a 8 foram implementadas e revisadas uma a uma, seguidas de uma revisão do conjunto e de uma onda de correções; a tarefa 9 (fechamento) atualizou o desenho e o `DEPLOY.md`. Onde a execução divergiu do texto das tarefas, vale esta tabela e o desenho atualizado (seção 7, itens 23 a 37).

| Tarefa | O plano dizia | O que foi feito, e por quê |
|---|---|---|
| 1 | Todo erro com status 4xx vira resposta 4xx sem registro | Só os erros do leitor de corpo; um 4xx de outra origem (por exemplo do Clerk) continua 500 e registrado. |
| 2 | Leitura de `clientes` para administrador, vendedor responsável e sistema | Sem o sistema: o robô não lê clientes (migração `0007`). |
| 3 | Vendedor impedido de mudar etapa, responsável e motivo de perda | Também origem, valor original da origem e data de movimentação gravada direto (`0007`). |
| 4 | Cliente ativo, em adesão ou inativo conforme a etapa do lead | Só nas transições que envolvem "Cliente ativo", e na saída só se o cliente estiver ativo. O limite do plano passou a valer também na entrada em "Cliente ativo". |
| 5 | A resposta do formulário público devolve `etapa` | Não devolve: ganhou um formato próprio (`LeadDoSite`), sem campos internos. |
| 6 | Excluir o lead deixa a conversa sem lead | Apaga conversas e mensagens do lead, como manda o desenho. |
| 6 | Conversão do `stage` antigo | Feita pela função do banco, sem repetir o mapa no código. |
| 6 | (não previsto) | Corpos estritos nas rotas novas; telefone repetido de lead visível responde com o id dele. |
| 7 | Entidade própria criada junto com a empresa, pela plataforma | Criada na primeira listagem feita pelo administrador; uma por empresa, garantida por índice único. |
| 7 | (não previsto) | Rotas da plataforma para incluir e corrigir distribuidoras. |
| 8 | Teste de corrida com duas requisições | Testes de rajada no cadastro, na conversão, na reativação e no funil, porque dois pedidos não provavam a trava. |
| 8 | Responsável do cliente copiado do lead | Só se ainda for membro ativo administrador ou vendedor. |
| — | Duas migrações (`0005`, `0006`) | Três: `0007_acertos_da_revisao` com os acertos da revisão final. O migrador ganhou tempo máximo de espera por trava. |

Arquivos além dos previstos: `services/acompanhamento.ts`, `services/limiteDeClientes.ts`, `services/publicLead.ts` (veio do `main`), `test/documentos-de-teste.ts`, `lib/db/migrations/0007_acertos_da_revisao.sql`.

O que ficou para a 1C está na seção 10 do desenho.

## Decisões deste plano

Tomadas ao escrever o plano, onde o desenho deixava em aberto. O dono confirmou em 02/12/2026 as decisões 7 (envio de arquivo adiado) e as regras do funil da tarefa 4, e pediu o catálogo de distribuidoras do Brasil inteiro (decisão 11). As demais ele pode rever.

1. **Etapa nova ao lado da antiga, sincronizada pelo banco.** `leads.etapa` (6 valores) convive com `leads.stage` (9 valores) até a contração. Um gatilho mantém as duas coerentes, de modo que o código que está hoje no ar continua funcionando sobre o banco migrado, e voltar à versão anterior não perde movimentações. O código novo só grava `etapa`.
2. **Origem classificada pelo banco.** `leads.origem` é preenchida por uma função SQL a partir de `leads.source`, que continua guardando o valor original (o "detalhe" do desenho). Uma regra só, usada na conversão dos leads atuais e nos leads novos.
3. **Última movimentação por gatilho.** Nota, mensagem, tarefa concluída e mudança de etapa atualizam `leads.ultima_movimentacao_em` no banco. O robô, as campanhas e o painel ficam cobertos sem que cada um precise lembrar.
4. **O que o vendedor não altera é recusado pelo banco**, não só pela API: etapa, responsável, motivo de perda.
5. **Cadastro manual de lead em rota própria** (`POST /leads/cadastrar`), porque `POST /leads` é o formulário público do site.
6. **Contato repetido:** uma função do banco registra o aviso ao administrador sem revelar nada do lead a quem tentou cadastrar.
7. **Envio de arquivo pelo painel fica para a fase 2/3.** A hospedagem atual limita o corpo da requisição a cerca de 4,5 MB, menos que uma foto de conta de luz, e os arquivos saem do banco para o armazenamento na fase 3. A regra de acesso (vendedor anexa nos próprios leads) já entra agora; a rota de envio entra junto com o armazenamento, para não ser feita duas vezes.
8. **Geradores e usinas só para o administrador.** Nem o contexto de sistema (robô) lê margem e piso na fase 1; a fase 2 abre o que a proposta precisar.
9. **Entidade faturadora com tipo `propria` ou `cooperativa`** (em vez de "PYX"), para não fixar o nome de uma empresa no esquema.
10. **O campo antigo `stage` continua no contrato da API até a 1C**, só para as telas atuais compilarem. As telas novas usam `etapa`.
11. **Catálogo de distribuidoras do Brasil inteiro, só concessionárias.** A carga traz as 52 concessionárias de distribuição (57 linhas, porque algumas atendem mais de um estado). Os nomes vêm do quadro "Empresas de energia do Brasil" da Wikipédia em português, lido em 02/12/2026; a ANEEL não respondeu a partir do ambiente de construção. As UFs de cada uma não estão nesse quadro e foram preenchidas de conhecimento geral: conferir com a ANEEL antes de publicar (pendência da 1C). As cerca de 50 cooperativas permissionárias não entram na carga; o super administrador inclui e corrige distribuidoras pela plataforma (tarefa 7).

## Global Constraints

- Nunca colocar chaves, senhas ou tokens no código ou no repositório. Variáveis de ambiente e `.env.example` sem valores.
- Nenhum dado pessoal real em arquivo versionado. E-mails de teste usam o domínio `exemplo.test`; CPF e CNPJ de teste são gerados pela função de teste, nunca copiados de alguém.
- O banco de produção não é tocado por nenhuma tarefa. Migrações rodam só no Postgres de teste local (`pnpm --filter @workspace/db run pg-teste -- iniciar`) e no do GitHub Actions.
- **Migrações de expansão:** o código que está hoje no `main` tem de continuar funcionando sobre o banco migrado. Coluna nova tem valor padrão ou gatilho que a preenche; nenhuma restrição nova pode recusar uma gravação que o código atual faz; nada é removido nem renomeado.
- Toda tabela de negócio nova tem `empresa_id` com `empresaIdColunaDoContexto()` (padrão `app.empresa_id()`, sem a queda para a empresa padrão), `UNIQUE (empresa_id, id)`, segurança por linha ligada (não forçada) e políticas só para `app_pyx`. Linha filha referencia o pai por chave composta `(empresa_id, pai_id)`.
- Percentuais são dados: margem e piso vivem em `geradores` e `usinas`. Nenhum percentual, estado, nome de gerador ou de empresa como constante em código novo.
- Acesso a dados só pelas três portas de `@workspace/db` (`acessoUsuario`, `acessoSistema`, `plataforma`). Nenhuma chamada de rede dentro de um `run`.
- Toda alteração auditada grava a auditoria na mesma transação, com `auditar(acesso, tx, evento)`.
- Erros da API: `responderErro(res, status, codigo)`; corpo com `erro` (código) e `error` (mensagem em português). Códigos novos entram em `CodigoDeErro` e `MENSAGENS`.
- Validação de entrada pelos validadores gerados do OpenAPI. Depois de editar `lib/api-spec/openapi.yaml`: `pnpm --filter @workspace/api-spec run codegen`.
- Tabelas e colunas novas em português; tabelas que já existem não são renomeadas.
- `pnpm run typecheck` e `pnpm test` passam ao fim de cada tarefa. Não desligar nem contornar `minimumReleaseAge`.
- Os testes da 1A que fixam o comportamento do robô, das campanhas e do site só mudam onde este plano manda, e cada mudança de asserção é citada no relatório da tarefa.

## Review Focus

Condições que o desenho implica, que o caminho feliz não cobre e que mais provavelmente pegam alguém. Cada uma tem teste na tarefa indicada.

1. **Código antigo sobre banco novo:** uma gravação sem contexto que só informa `stage` e `source` (como o código do `main` faz) deixa `etapa` e `origem` coerentes; e uma gravação nova de `etapa` deixa `stage` coerente. — Tarefa 3.
2. **Vendedor tentando subir de permissão por dentro:** `PATCH /leads/:id` com `stage`, ou gravação direta de `etapa`, `responsavel_membro_id` ou `motivo_perda` no contexto de vendedor, é recusada pelo banco mesmo se a rota deixar passar. — Tarefas 3 e 6.
3. **Contato repetido sem vazamento:** vendedor cadastra telefone de um lead que não é dele; a resposta não traz nenhum dado do lead, um aviso é aberto, e repetir a tentativa não abre outro. — Tarefas 3 e 6.
4. **Margem herdada:** baixar a margem padrão do gerador para menos que o piso de uma usina que herda a margem é recusado; o mesmo ao subir o piso padrão acima da margem própria de uma usina. — Tarefa 2.
5. **Limite de clientes em corrida:** com o plano a um cliente do limite, dois cadastros simultâneos resultam em um criado e um recusado. — Tarefa 8.

## File Structure

```
lib/db/
  migrations/0005_cadastros.sql                 novo  tabelas de cadastro, restrições, políticas, carga de distribuidoras
  migrations/0006_funil_e_carteira.sql          novo  colunas e gatilhos do funil, avisos, políticas da carteira
  src/schema/cadastros.ts                       novo  distribuidoras, entidades_faturadoras, geradores, usinas
  src/schema/clientes.ts                        novo  clientes, unidades_consumidoras
  src/schema/avisos.ts                          novo  avisos
  src/schema/leads.ts                           altera etapa, origem, responsável, movimentação, perda
  src/schema/activities.ts                      altera tipo mudanca_responsavel, autor_membro_id
  src/schema/index.ts                           altera exporta os novos
  src/auditoria.ts                              altera campos novos em CAMPOS_COM_VALOR
  src/esquema.ts                                altera ESQUEMA_REQUERIDO
  test/cadastros.test.ts                        novo
  test/funil-banco.test.ts                      novo
  test/carteira.test.ts                         novo
  test/isolamento.test.ts                       altera listas de tabelas
  test/migracao-dados-atuais.test.ts            altera conversão de etapa e origem
artifacts/api-server/
  src/app.ts                                    altera tratador de erros
  src/middlewares/contexto.ts                   altera códigos de erro
  src/routes/index.ts                           altera bloco da carteira e bloco do administrador
  src/routes/crm.ts                             altera leads, atividades, tarefas, documentos
  src/routes/cadastros.ts                       novo  distribuidoras, geradores, usinas, entidades faturadoras
  src/routes/clientes.ts                        novo  clientes, unidades, conversão
  src/routes/acompanhamento.ts                  novo  avisos, auditoria
  src/services/funil.ts                         novo  etapas, transições, mudarEtapa, avançar pelo robô
  src/services/leads.ts                         novo  listagem, resumo, cadastro manual, responsável, exclusão
  src/services/cadastros.ts                     novo
  src/services/clientes.ts                      novo
  src/services/documento.ts                     novo  CPF e CNPJ
  src/services/conversations.ts                 altera robô usa funil.ts
  src/services/plataforma.ts                    altera uso com clientes; entidade faturadora da empresa nova
  test/*.test.ts                                novos e alterados, citados em cada tarefa
lib/api-spec/openapi.yaml                       altera
docs/superpowers/specs/2026-12-01-app-pyx-fase-1-design.md   altera seções 7 e 10 ao fim
```

---

### Task 1: Acertos herdados da 1A

**Files:**
- Modify: `artifacts/api-server/src/app.ts` (`tratadorDeErros`), `artifacts/api-server/src/middlewares/contexto.ts`, `artifacts/api-server/src/routes/crm.ts` (download de documento), `lib/api-spec/openapi.yaml`
- Test: `artifacts/api-server/test/erros-api.test.ts`, `artifacts/api-server/test/leads.test.ts`

**Interfaces:**
- Produces: códigos `corpo_grande_demais` (413) em `CodigoDeErro`; toda rota com `{id}` no OpenAPI usa `#/components/parameters/ResourceId` (máximo 2147483647).

- [ ] **Step 1: Testes que falham** em `erros-api.test.ts`:
  - `POST /api/convites` autenticado com corpo `{"email":` (JSON quebrado) → `400`, corpo `{ erro: "corpo_invalido", error: <mensagem> }`.
  - corpo JSON de 200 KB numa rota de dados → `413`, `erro: "corpo_grande_demais"`.
  - nos dois casos o log não recebe "Erro não tratado na requisição" (espiar `logger.error`).
  - um erro lançado por uma rota (dependência falsa que lança) continua `500` `erro_interno`.
  Em `leads.test.ts`: `GET /api/leads/99999999999` e `GET /api/documents/99999999999/download` → `400`; `GET /api/tasks/...` idem via `PATCH /api/tasks/99999999999`.
  Download: documento `application/pdf` responde **sem** o cabeçalho `content-security-policy`; documento `image/png` e documento `text/html` continuam com `content-security-policy: sandbox`.
- [ ] **Step 2: Rodar e ver falhar.** `pnpm --filter @workspace/api-server test -- erros-api leads`. Esperado: falham por 500 no lugar de 400/413 e pelo cabeçalho presente no PDF.
- [ ] **Step 3: Implementar.** `tratadorDeErros`: quando o erro traz `status` ou `statusCode` inteiro entre 400 e 499, responder com esse código (`413` → `corpo_grande_demais`; os demais → `400 corpo_invalido`) e não registrar como erro. No OpenAPI, trocar o parâmetro `LeadId` e o `id` em linha de `/tasks/{id}` por `ResourceId`; rodar o codegen. No download, enviar `sandbox` para tudo menos `application/pdf`.
- [ ] **Step 4: Rodar e ver passar**, depois a suíte inteira: `pnpm run typecheck && pnpm test`.
- [ ] **Step 5: Commit** — "Acertos herdados da 1A: erros 4xx, PDF sem sandbox, limite de id".

---

### Task 2: Migração dos cadastros

**Files:**
- Create: `lib/db/migrations/0005_cadastros.sql`, `lib/db/src/schema/cadastros.ts`, `lib/db/src/schema/clientes.ts`, `lib/db/test/cadastros.test.ts`
- Modify: `lib/db/src/schema/index.ts`, `lib/db/src/auditoria.ts`, `lib/db/test/isolamento.test.ts`, `lib/db/test/auditoria.test.ts`

**Interfaces:**
- Consumes: `empresaIdColunaDoContexto()`, `membrosTable`, `leadsTable`, funções `app.empresa_id()`, `app.perfil()`, `app.membro_id()`, `app.pode_gravar()`.
- Produces (tabelas Drizzle exportadas por `@workspace/db`):
  - `distribuidorasTable` `distribuidoras` (`id`, `nome`, `uf` char(2), `UNIQUE (nome, uf)`) — sem `empresa_id`.
  - `entidadesFaturadorasTable` `entidades_faturadoras` (`id`, `empresa_id`, `nome`, `tipo` enum `entidade_faturadora_tipo` `'propria' | 'cooperativa'`, `cnpj` texto nulo, `criado_em`, `atualizado_em`).
  - `geradoresTable` `geradores` (`id`, `empresa_id`, `nome`, `cnpj` nulo, `contato_nome`, `contato_email`, `contato_telefone`, `situacao` enum `cadastro_situacao` `'ativo' | 'inativo'`, `margem_padrao` numeric(5,2), `piso_spread_padrao` numeric(5,2), datas). `UNIQUE (empresa_id, cnpj)`.
  - `usinasTable` `usinas` (`id`, `empresa_id`, `gerador_id`, `nome`, `distribuidora_id`, `uf` char(2), `capacidade_kwp` numeric(12,2), `geracao_prevista_kwh_mes` numeric(14,2), `energia_livre_kwh_mes` numeric(14,2), `modalidade` enum `usina_modalidade` `'gd1' | 'gd2'` padrão `'gd1'`, `margem_maxima` numeric(5,2) nulo, `piso_spread` numeric(5,2) nulo, `situacao` `cadastro_situacao`, datas).
  - `clientesTable` `clientes` (`id`, `empresa_id`, `tipo_pessoa` enum `pessoa_tipo` `'fisica' | 'juridica'`, `nome`, `cpf_cnpj` só dígitos, `email` nulo, `telefone` nulo, `responsavel_membro_id` nulo, `entidade_faturadora_id`, `lead_id` nulo, `situacao` enum `cliente_situacao` `'em_adesao' | 'ativo' | 'inativo'` padrão `'em_adesao'`, `consentimento_em` nulo, `consentimento_texto` nulo, datas). `UNIQUE (empresa_id, cpf_cnpj)`, `UNIQUE (empresa_id, lead_id)`.
  - `unidadesConsumidorasTable` `unidades_consumidoras` (`id`, `empresa_id`, `cliente_id`, `numero`, `distribuidora_id`, `uf` char(2), `cidade`, `endereco` nulo, `classe` nulo, `subgrupo` nulo, `titular_nome` nulo, `titular_documento` nulo, `situacao` `cadastro_situacao`, datas). `UNIQUE (empresa_id, distribuidora_id, numero)`.
  - Colunas `numeric` em modo número no Drizzle (`numeric({ precision, scale, mode: "number" })`).
  - Tipos `Gerador`, `Usina`, `Cliente`, `UnidadeConsumidora`, `EntidadeFaturadora`, `Distribuidora`.
- Chaves compostas `(empresa_id, x_id)` → pai: `usinas.gerador_id` (RESTRICT), `clientes.responsavel_membro_id` → `membros` (`ON DELETE SET NULL ("responsavel_membro_id")`), `clientes.entidade_faturadora_id` (RESTRICT), `clientes.lead_id` → `leads` (`ON DELETE SET NULL ("lead_id")`), `unidades_consumidoras.cliente_id` (CASCADE). `distribuidora_id` é chave simples para o catálogo.

- [ ] **Step 1: Esquema Drizzle** nos dois arquivos novos, exportado pelo `index.ts`. Gerar o SQL: `pnpm --filter @workspace/db run generate -- --name cadastros`. Conferir que o arquivo saiu como `0005_cadastros.sql`.
- [ ] **Step 2: Completar a migração à mão** (no mesmo arquivo, depois do SQL gerado):
  - Restrições: `geradores` — `margem_padrao BETWEEN 0 AND 100`, `piso_spread_padrao >= 0`, `piso_spread_padrao <= margem_padrao`. `usinas` — `margem_maxima BETWEEN 0 AND 100`, `piso_spread >= 0`, `piso_spread <= margem_maxima` quando os dois existem, `capacidade_kwp > 0`, `geracao_prevista_kwh_mes >= 0`, `energia_livre_kwh_mes BETWEEN 0 AND geracao_prevista_kwh_mes`. `clientes.cpf_cnpj ~ '^([0-9]{11}|[0-9]{14})$'`.
  - Margem e piso efetivos: função `app.confere_margem_efetiva()` e gatilhos `usinas_margem_efetiva` (BEFORE INSERT OR UPDATE em `usinas`) e `geradores_margem_efetiva` (BEFORE UPDATE em `geradores`), que recusam (`RAISE EXCEPTION ... USING ERRCODE = '23514'`) quando `coalesce(usina.piso_spread, gerador.piso_spread_padrao) > coalesce(usina.margem_maxima, gerador.margem_padrao)` para a usina gravada ou para qualquer usina do gerador alterado.
  - Carga de `distribuidoras`, 57 linhas (as oito primeiras com o nome exato já usado no site e no robô):
    - AL Equatorial Alagoas; BA Neoenergia Coelba; CE Enel Ceará; GO Equatorial Goiás; PA Equatorial Pará; PE Neoenergia Pernambuco; PI Equatorial Piauí; RN Neoenergia Cosern.
    - Norte: AC Energisa Acre; AM Âmbar Energia Amazonas; AP CEA Equatorial; RO Energisa Rondônia; RR Âmbar Energia Roraima; TO Energisa Tocantins.
    - Nordeste: MA Equatorial Maranhão; PB Energisa Paraíba; SE Energisa Sergipe; SE Sulgipe.
    - Centro-Oeste: DF Neoenergia Brasília; GO Chesp; MT Energisa Mato Grosso; MS Energisa Mato Grosso do Sul; MS Neoenergia Elektro.
    - Sudeste: ES EDP Espírito Santo; ES Santa Maria; MG Cemig; MG CPFL Santa Cruz; MG DMED; MG Energisa Minas Rio; MG Energisa Sul-Sudeste; RJ Enel Rio; RJ Energisa Minas Rio; RJ Light; SP CPFL Paulista; SP CPFL Piratininga; SP CPFL Santa Cruz; SP EDP São Paulo; SP Enel São Paulo; SP Energisa Sul-Sudeste; SP Neoenergia Elektro.
    - Sul: PR Cocel; PR Copel; PR CPFL Santa Cruz; PR Energisa Sul-Sudeste; PR Pacto Energia PR; RS CEEE Equatorial; RS Demei; RS Eletrocar; RS Hidropan; RS Mux Energia; RS Nova Palma Energia; RS RGE; SC Celesc; SC Cooperaliança; SC DCELT Energia; SC EFLUL; SC João Cesa.
  - Uma entidade faturadora `propria` por empresa existente, com o nome da empresa (`INSERT ... SELECT id, nome, 'propria' FROM empresas`).
  - Concessões e políticas, só para `app_pyx` (e `plataforma_pyx` com tudo em `distribuidoras`):

    | Tabela | Ler | Incluir, alterar, apagar |
    |---|---|---|
    | `distribuidoras` | perfil em (`administrador`, `vendedor`, `sistema`) | ninguém pelo `app_pyx` |
    | `entidades_faturadoras`, `geradores`, `usinas` | empresa do contexto e perfil `administrador` | idem e `app.pode_gravar()` |
    | `clientes` | empresa do contexto e (`administrador` ou `sistema`, ou `vendedor` com `responsavel_membro_id = app.membro_id()`) | empresa do contexto, `administrador`, `app.pode_gravar()` |
    | `unidades_consumidoras` | empresa do contexto e existe o cliente visível (`EXISTS` em `clientes`, que já aplica a política acima) | empresa do contexto, `administrador`, `app.pode_gravar()` |

  - `REVOKE ALL ... FROM PUBLIC` implícito: nada é concedido a `PUBLIC`.
- [ ] **Step 3: Testes que falham** em `lib/db/test/cadastros.test.ts` (padrão de `isolamento.test.ts`: duas empresas, `comoApp(contexto, fn)`):
  - gerador com `margem_padrao = 101`, com `piso_spread_padrao = -1`, com piso 31 e margem 30 → erro `23514`.
  - usina que herda a margem (`margem_maxima` nulo) de gerador 30/3 com `piso_spread = 31` → recusada; com `piso_spread = 5` → aceita.
  - **Review Focus 4:** gerador 30/3 com usina de `piso_spread = 20`: `UPDATE geradores SET margem_padrao = 15` → recusado; `= 25` → aceito. Gerador 30/3 com usina de `margem_maxima = 10`: `UPDATE geradores SET piso_spread_padrao = 12` → recusado.
  - `energia_livre_kwh_mes` maior que a geração prevista → recusada.
  - usina apontando para gerador de outra empresa → erro de chave estrangeira; unidade apontando para cliente de outra empresa → idem.
  - mesmo CPF em duas empresas → aceito; na mesma → `23505`. Mesmo número de unidade na mesma distribuidora e empresa → `23505`.
  - vendedor lê só os clientes em que é responsável e as unidades deles; não lê `geradores`, `usinas` nem `entidades_faturadoras`; não grava em `clientes`.
  - gerador e cliente (perfis) não leem nenhuma tabela nova, inclusive `distribuidoras`.
  - `sistema` não lê `geradores` nem `usinas`.
  - dados iniciais: 57 distribuidoras, nas 27 UFs (toda UF tem ao menos uma); as oito de nome exato acima existem; `CPFL Santa Cruz` aparece em SP, MG e PR; a empresa PYX tem uma entidade `propria` com o nome dela.
  Em `isolamento.test.ts`: incluir as tabelas novas nas listas dos testes genéricos (administrador só enxerga a própria empresa, sem contexto nenhuma linha, toda tabela com `empresa_id` tem política).
- [ ] **Step 4: Rodar** `pnpm --filter @workspace/db test`. Corrigir a migração até passar.
- [ ] **Step 5: Auditoria.** Acrescentar a `CAMPOS_COM_VALOR` (nas formas camelCase e snake_case): `margemPadrao`, `pisoSpreadPadrao`, `margemMaxima`, `pisoSpread`, `modalidade`, `tipo`, `tipoPessoa`, `geradorId`, `distribuidoraId`, `entidadeFaturadoraId`, `clienteId`, `uf`, `capacidadeKwp`, `geracaoPrevistaKwhMes`, `energiaLivreKwhMes`. Teste em `auditoria.test.ts`: alterar `margemPadrao` de 30 para 25 grava `antes: { margemPadrao: 30 }`, `depois: { margemPadrao: 25 }`; alterar `cpfCnpj` e `nome` grava `"alterado"`.
- [ ] **Step 6:** `pnpm run typecheck && pnpm test`. **Commit** — "Cadastros: tabelas, restrições de margem e piso, políticas".

---

### Task 3: Migração do funil e da carteira

**Files:**
- Create: `lib/db/migrations/0006_funil_e_carteira.sql`, `lib/db/src/schema/avisos.ts`, `lib/db/test/funil-banco.test.ts`, `lib/db/test/carteira.test.ts`
- Modify: `lib/db/src/schema/leads.ts`, `lib/db/src/schema/activities.ts`, `lib/db/src/schema/index.ts`, `lib/db/src/auditoria.ts`, `lib/db/src/esquema.ts`, `lib/db/test/isolamento.test.ts`, `lib/db/test/migracao-dados-atuais.test.ts`

**Interfaces:**
- Produces, em `leads.ts`:
  - `leadEtapaValues = ["novo_lead", "fatura_recebida", "proposta_enviada", "assinatura", "cliente_ativo", "perdido"] as const`, enum `lead_etapa`, tipo `LeadEtapa`.
  - Colunas: `etapa` (`lead_etapa`, NOT NULL, padrão `'novo_lead'`), `origem` (texto, NOT NULL, padrão `''`), `responsavelMembroId` (`responsavel_membro_id`, nulo), `ultimaMovimentacaoEm` (`ultima_movimentacao_em`, NOT NULL, padrão `now()`), `motivoPerda` (`motivo_perda`, nulo), `observacaoPerda` (`observacao_perda`, nulo).
  - `insertLeadSchema` omite também as colunas novas.
- `activities`: valor `'mudanca_responsavel'` no enum `activity_type`; coluna `autorMembroId` (`autor_membro_id`, nulo, chave composta para `membros`, `ON DELETE SET NULL ("autor_membro_id")`).
- `avisosTable` `avisos` (`id`, `empresa_id`, `tipo` texto, `lead_id` com chave composta CASCADE, `solicitante_membro_id` com chave composta SET NULL, `criado_em`, `resolvido_em` nulo, `resolvido_por_membro_id` nulo). Índice único parcial `(empresa_id, lead_id, solicitante_membro_id) WHERE resolvido_em IS NULL`.
- Funções SQL (esquema `app`):
  - `app.etapa_de_stage(lead_stage) RETURNS lead_etapa IMMUTABLE` — novo, qualificacao → novo_lead; fatura → fatura_recebida; proposta → proposta_enviada; documentos, assinatura, ativacao → assinatura; ganho → cliente_ativo; perdido → perdido.
  - `app.stage_de_etapa(lead_etapa) RETURNS lead_stage IMMUTABLE` — novo_lead → novo; fatura_recebida → fatura; proposta_enviada → proposta; assinatura → assinatura; cliente_ativo → ganho; perdido → perdido.
  - `app.origem_de_source(text) RETURNS text IMMUTABLE` — nesta ordem: contém `gclid`, `gbraid`, `wbraid` ou `fbclid`, ou `utm_medium` igual a `cpc`, `ppc`, `paid` ou `paid_social` → `'anúncio'`; começa com `campanha:` → `'campanha'`; `indicacao` → `'indicação'`; `whatsapp` → `'WhatsApp'`; qualquer outro → `'site'`.
  - `app.avisar_contato_repetido(p_telefone text) RETURNS void` — `SECURITY DEFINER`, `search_path = pg_catalog, pg_temp`; exige `app.perfil()` em (`administrador`, `vendedor`), `app.membro_id()` definido e `app.pode_gravar()`; localiza o lead da empresa do contexto pelo telefone e inclui o aviso `'contato_repetido'` com `ON CONFLICT DO NOTHING`; sem lead, não faz nada. `EXECUTE` só para `app_pyx`.
  - `app.uso_da_empresa(integer)` recriada (DROP + CREATE + concessões) devolvendo também `clientes integer` (clientes com situação diferente de `inativo`).
- `ESQUEMA_REQUERIDO = "0006_funil_e_carteira"`.

- [ ] **Step 1: Esquema Drizzle** e `pnpm --filter @workspace/db run generate -- --name funil_e_carteira`. O `ALTER TYPE activity_type ADD VALUE` gerado fica no arquivo, mas o valor novo não pode ser usado dentro da mesma migração.
- [ ] **Step 2: Completar a migração à mão:**
  - Conversão dos dados: `UPDATE leads SET etapa = app.etapa_de_stage(stage), origem = app.origem_de_source(source), ultima_movimentacao_em = updated_at`.
  - `CHECK (origem <> '')` em `leads` (validado depois dos gatilhos BEFORE).
  - Gatilho `leads_sincroniza` (BEFORE INSERT OR UPDATE em `leads`):
    - INSERT: se `origem = ''`, `origem := app.origem_de_source(source)`. Se `app.etapa_de_stage(stage)` difere de `etapa`: quando `etapa = 'novo_lead'`, `etapa := app.etapa_de_stage(stage)`; senão `stage := app.stage_de_etapa(etapa)`.
    - UPDATE: se `etapa` mudou e `app.etapa_de_stage(stage)` difere dela, `stage := app.stage_de_etapa(etapa)`; senão, se `stage` mudou, `etapa := app.etapa_de_stage(stage)`. Se `etapa` mudou, `ultima_movimentacao_em := now()`.
  - Gatilho `leads_campos_do_administrador` (BEFORE UPDATE): quando `app.perfil() = 'vendedor'` e mudou `etapa`, `stage`, `responsavel_membro_id`, `motivo_perda`, `observacao_perda` ou `empresa_id` → `RAISE EXCEPTION ... USING ERRCODE = '42501'`.
  - Movimentação: função `app.toca_lead(p_empresa integer, p_lead integer)` que faz `UPDATE leads SET ultima_movimentacao_em = now()`; gatilhos AFTER INSERT em `activities`, AFTER INSERT em `messages` (pelo `lead_id` da conversa, quando houver) e AFTER UPDATE em `follow_up_tasks` quando `completed` passa a verdadeiro.
  - Políticas da carteira (políticas novas, somadas às da 0004; as de administrador e sistema não mudam):

    | Tabela | Vendedor lê | Vendedor grava |
    |---|---|---|
    | `leads` | `responsavel_membro_id = app.membro_id()` | INSERT com `responsavel_membro_id = app.membro_id()`, `etapa = 'novo_lead'` e `motivo_perda` nulo; UPDATE nas próprias linhas (o gatilho protege os campos); sem DELETE |
    | `activities` | existe o lead visível | INSERT no próprio lead, com `type` diferente de `mudanca_etapa` e `mudanca_responsavel` e `autor_membro_id = app.membro_id()`; sem UPDATE nem DELETE |
    | `follow_up_tasks` | existe o lead visível | INSERT e UPDATE no próprio lead; sem DELETE |
    | `lead_documents` | existe o lead visível | INSERT no próprio lead; sem UPDATE nem DELETE |
    | `conversations` | `lead_id` de um lead visível | nada |
    | `messages` | existe a conversa visível | nada |
    | `avisos` | nada | nada (só pela função) |
    | `campaigns`, `contacts`, `opt_outs` | nada | nada |

    `avisos`: administrador lê e altera (`resolvido_em`, `resolvido_por_membro_id`) na própria empresa; `sistema` não lê.
    Toda política de gravação do vendedor exige `app.pode_gravar()`.
- [ ] **Step 3: Testes que falham** em `funil-banco.test.ts`:
  - **Review Focus 1**, como dono e sem contexto (o que o código do `main` faz): `INSERT INTO leads (name, phone)` → `etapa = 'novo_lead'`, `origem = 'site'`. `INSERT ... (source) VALUES ('campanha:Black Friday')` → `origem = 'campanha'`. `UPDATE leads SET stage = 'documentos'` → `etapa = 'assinatura'`. `UPDATE leads SET stage = 'ganho'` → `etapa = 'cliente_ativo'`. `UPDATE leads SET stage = 'qualificacao'` num lead `novo` → `etapa` continua `'novo_lead'`.
  - código novo: `UPDATE leads SET etapa = 'proposta_enviada'` → `stage = 'proposta'`; `INSERT ... (etapa) VALUES ('fatura_recebida')` → `stage = 'fatura'`; lead com `stage = 'documentos'` e `UPDATE ... SET etapa = 'assinatura'` (sem mudança de etapa) mantém `stage = 'documentos'`.
  - tabela de `app.origem_de_source`: `'calculator'` → site; `'chat-site'` → site; `'empresas:google'` → site; `'calculator | utm_source=google&utm_medium=cpc'` → anúncio; `'calculator | gclid=abc'` → anúncio; `'empresas | fbclid=x'` → anúncio; `'indicacao'` → indicação; `'whatsapp'` → WhatsApp; `'campanha:Clientes PE'` → campanha. (Conferir o formato real do rótulo em `artifacts/pyx-energia/src/lib/tracking.ts`, função `attributionLabel`, e usar exemplos nesse formato.)
  - movimentação: incluir nota, incluir mensagem numa conversa ligada ao lead, concluir tarefa e mudar etapa avançam `ultima_movimentacao_em`; alterar o nome do lead não avança.
  - `app.uso_da_empresa` devolve `clientes` e não conta os inativos.
  Em `carteira.test.ts`:
  - vendedor lê só os leads em que é responsável, e as atividades, tarefas, documentos, conversas e mensagens deles; lead sem responsável não aparece para ele.
  - vendedor inclui lead com ele como responsável; com outro responsável, sem responsável ou já com `etapa = 'assinatura'` → recusado.
  - **Review Focus 2:** vendedor, no próprio lead: `UPDATE ... SET etapa = 'perdido'`, `SET stage = 'ganho'`, `SET responsavel_membro_id = <outro>`, `SET motivo_perda = 'x'` → erro `42501`; `SET name = 'Novo nome'` → aceito.
  - vendedor não apaga lead, não inclui atividade `mudanca_etapa`, não inclui atividade com `autor_membro_id` de outro, não grava em conversa nem mensagem.
  - **Review Focus 3:** `app.avisar_contato_repetido` chamada por vendedor com telefone de lead alheio cria um aviso; chamada de novo, continua um; com telefone inexistente, nenhum; chamada por `gerador`, por `sistema` ou em modo somente leitura → erro. Vendedor não lê `avisos`.
  - vendedor em modo somente leitura não grava nada.
  Em `isolamento.test.ts`: o teste genérico "vendedor, gerador e cliente não leem" passa a valer para gerador e cliente em todas as tabelas, e para vendedor só em `campaigns`, `contacts`, `opt_outs`, `avisos`, `geradores`, `usinas`, `entidades_faturadoras` (mudança consciente; os casos do vendedor estão em `carteira.test.ts`).
  Em `migracao-dados-atuais.test.ts`: um lead em cada uma das 9 etapas antigas e em cada origem da tabela acima, gravados antes da 0006, saem com a `etapa` e a `origem` da conversão; `stage` e `source` não mudam.
- [ ] **Step 4: Rodar** `pnpm --filter @workspace/db test` até passar.
- [ ] **Step 5:** acrescentar a `CAMPOS_COM_VALOR`: `responsavelMembroId`, `responsavel_membro_id`, `motivoPerda`, `motivo_perda`, `origem`. (`observacaoPerda` é texto livre e fica fora.) Atualizar `ESQUEMA_REQUERIDO` e os testes de `esquema.test.ts` que citam a tag.
- [ ] **Step 6:** `pnpm run typecheck && pnpm test` — a suíte da API precisa continuar verde com o banco novo, sem nenhuma mudança no código da API (é a prova de que a migração é de expansão). **Commit** — "Funil de 6 etapas, origem, movimentação e carteira do vendedor no banco".

---

### Task 4: Regras do funil

**Files:**
- Create: `artifacts/api-server/src/services/funil.ts`, `artifacts/api-server/test/funil.test.ts`, `artifacts/api-server/test/funil-servico.test.ts`
- Modify: `artifacts/api-server/src/middlewares/contexto.ts`

**Interfaces:**
- Consumes: `Acesso`, `Tx`, `auditar`, `leadsTable`, `activitiesTable`, `clientesTable`, `empresasTable`, `LeadEtapa`.
- Produces, em `funil.ts`:
  ```ts
  export const ETAPAS_ABERTAS: readonly LeadEtapa[]; // novo_lead, fatura_recebida, proposta_enviada, assinatura
  export const NOME_DA_ETAPA: Record<LeadEtapa, string>; // "Novo lead", "Fatura recebida", "Proposta enviada", "Assinatura", "Cliente ativo", "Perdido"
  export type ErroDoFunil = "motivo_obrigatorio" | "motivo_invalido" | "cliente_obrigatorio";
  export class RegraDoFunil extends Error { constructor(readonly codigo: ErroDoFunil) }
  export interface MudancaDeEtapa { etapa: LeadEtapa; motivoPerda?: string; observacaoPerda?: string }
  /** Puro: valida a mudança contra o estado atual; devolve os campos a gravar ou lança RegraDoFunil. */
  export function planejarMudanca(
    atual: { etapa: LeadEtapa },
    mudanca: MudancaDeEtapa,
    contexto: { motivosPerda: readonly string[]; temCliente: boolean },
  ): { etapa: LeadEtapa; motivoPerda: string | null; observacaoPerda: string | null } | null; // null = mesma etapa
  /** Aplica a mudança, a atividade, o efeito no cliente e a auditoria na transação. Devolve o lead ou null se não existe. */
  export function mudarEtapa(acesso: Acesso, tx: Tx, leadId: number, mudanca: MudancaDeEtapa): Promise<Lead | null>;
  /** Robô: só avança, só entre etapas abertas. Devolve true se mudou. */
  export function avancarPeloRobo(acesso: Acesso, tx: Tx, lead: Lead, etapa: LeadEtapa): Promise<boolean>;
  export function diasParado(ultimaMovimentacaoEm: Date, etapa: LeadEtapa, diasLeadParado: number, agora?: Date): number | null;
  ```
- Regras de `planejarMudanca`:
  - mesma etapa → `null`.
  - para `perdido`: `motivoPerda` obrigatório (`motivo_obrigatorio`) e pertencente a `motivosPerda` (`motivo_invalido`); `observacaoPerda` opcional, no máximo 500 caracteres (cortar é erro de validação da rota, não daqui).
  - para `cliente_ativo`: exige `temCliente` (`cliente_obrigatorio`).
  - para qualquer etapa diferente de `perdido`: `motivoPerda` e `observacaoPerda` voltam a `null`.
  - as demais mudanças, para frente ou para trás, são permitidas ao administrador.
- Efeitos de `mudarEtapa`: grava os campos; inclui atividade `mudanca_etapa` com o texto `Etapa alterada de <nome> para <nome>.` e `autor_membro_id` do acesso; cliente vinculado (`clientes.lead_id`): entrando em `cliente_ativo` → `situacao = 'ativo'`; saindo de `cliente_ativo` para etapa aberta → `'em_adesao'`; saindo para `perdido` → `'inativo'`; auditoria `acao: "lead.etapa"`, `entidade: "lead"`, antes e depois com `etapa` e `motivoPerda`.
- `avancarPeloRobo`: ordem `novo_lead < fatura_recebida < proposta_enviada < assinatura`; não mexe em lead `perdido` nem `cliente_ativo`; não volta; texto da atividade `Etapa alterada de <nome> para <nome> pelo robô.`; mesma auditoria (perfil `sistema`).
- `diasParado`: `null` para etapa `perdido` ou `cliente_ativo`, ou quando os dias inteiros desde a movimentação são menores que `diasLeadParado`; senão os dias inteiros.
- Códigos novos em `CodigoDeErro`/`MENSAGENS`: `motivo_obrigatorio` ("Informe o motivo da perda"), `motivo_invalido` ("Motivo de perda fora da lista da empresa"), `cliente_obrigatorio` ("Converta o lead em cliente antes de marcar como cliente ativo").

- [ ] **Step 1: Testes puros que falham** em `funil.test.ts`:
  - `planejarMudanca({etapa:"novo_lead"}, {etapa:"novo_lead"}, …)` → `null`.
  - para `perdido` sem motivo → lança `motivo_obrigatorio`; com motivo `"Inventado"` → `motivo_invalido`; com `"Preço"` e observação → `{ etapa:"perdido", motivoPerda:"Preço", observacaoPerda:"…" }`.
  - de `perdido` para `novo_lead` → motivo e observação `null`.
  - para `cliente_ativo` com `temCliente:false` → `cliente_obrigatorio`; com `true` → aceita.
  - de `assinatura` para `fatura_recebida` → aceita.
  - `diasParado`: movimentação há 2 dias e 23 horas, limite 3 → `null`; há 3 dias e 1 hora → `3`; há 10 dias em `perdido` → `null`; há 10 dias em `cliente_ativo` → `null`.
- [ ] **Step 2: Testes de serviço que falham** em `funil-servico.test.ts` (banco real, `iniciarBanco`, `criarEmpresa`, `acessoUsuario`/`acessoSistema`):
  - `mudarEtapa` para `proposta_enviada` grava `etapa`, uma atividade com o texto "Etapa alterada de Novo lead para Proposta enviada." e uma linha de auditoria `lead.etapa` com `antes.etapa = "novo_lead"`, `depois.etapa = "proposta_enviada"`.
  - `mudarEtapa` para `cliente_ativo` com cliente vinculado deixa o cliente `ativo`; voltar para `assinatura` deixa `em_adesao`; ir para `perdido` deixa `inativo`.
  - `mudarEtapa` com lead inexistente → `null`; para `perdido` sem motivo → lança e nada é gravado (nem atividade, nem auditoria).
  - `avancarPeloRobo`: de `novo_lead` para `fatura_recebida` → `true`; de `proposta_enviada` para `fatura_recebida` → `false` e nada muda; em lead `perdido` → `false`; em `cliente_ativo` → `false`; auditoria com perfil `sistema`.
- [ ] **Step 3:** rodar e ver falhar; implementar; rodar e ver passar.
- [ ] **Step 4:** `pnpm run typecheck && pnpm test`. **Commit** — "Regras do funil: transições, perda, cliente ativo, parados".

---

### Task 5: Robô, site e campanhas no funil novo

**Files:**
- Modify: `artifacts/api-server/src/services/conversations.ts`, `artifacts/api-server/src/routes/crm.ts` (formulário do site), `artifacts/api-server/test/robo.test.ts`, `artifacts/api-server/test/robo-fluxos.test.ts`, `artifacts/api-server/test/leads.test.ts`, `artifacts/api-server/test/campanhas.test.ts`

**Interfaces:**
- Consumes: `avancarPeloRobo` (Task 4).
- Produces: nenhum código do servidor grava `leads.stage`. `advanceStage` deixa de existir.

- [ ] **Step 1: Atualizar os testes fixados da 1A** (mudança consciente, citar cada asserção alterada no relatório):
  - onde o robô levava o lead a `qualificacao`: o lead continua em `etapa = "novo_lead"`, `stage = "novo"`, e **nenhuma** atividade de mudança de etapa é criada.
  - conta de luz recebida: `etapa = "fatura_recebida"`; atividade "Etapa alterada de Novo lead para Fatura recebida pelo robô."
  - lead qualificado e pronto: `etapa = "proposta_enviada"`.
  - os dois pontos que levavam a `assinatura`: `etapa = "assinatura"`.
  - lead criado pelo WhatsApp: `origem = "WhatsApp"`; pelo chat do site: `"site"`; indicação: `"indicação"`; contato de campanha: `"campanha"`; formulário com `source = "calculator | gclid=abc"`: `"anúncio"`.
  - lead `perdido` que manda uma conta de luz continua `perdido`.
- [ ] **Step 2:** rodar e ver falhar pelas asserções novas.
- [ ] **Step 3: Implementar.** Trocar as cinco chamadas de `advanceStage` por `avancarPeloRobo(acesso, tx, lead, etapa)` com: `"fatura"` → `fatura_recebida`; `"assinatura"` → `assinatura`; `"proposta"` → `proposta_enviada`; `"qualificacao"` → sem chamada. A resposta do formulário público passa a devolver também `etapa: "novo_lead"` (o campo `stage: "novo"` continua).
- [ ] **Step 4:** `grep -rn "stage" artifacts/api-server/src` só encontra leituras para o contrato antigo (resposta e filtro), nenhuma gravação. `pnpm run typecheck && pnpm test`. **Commit** — "Robô, site e campanhas gravam o funil de 6 etapas".

---

### Task 6: Leads na API — carteira, etapa, responsável, cadastro manual

**Files:**
- Create: `artifacts/api-server/src/services/leads.ts`, `artifacts/api-server/src/routes/acompanhamento.ts`, `artifacts/api-server/test/leads-crm-api.test.ts`, `artifacts/api-server/test/carteira-api.test.ts`
- Modify: `artifacts/api-server/src/routes/crm.ts`, `artifacts/api-server/src/routes/conversations.ts`, `artifacts/api-server/src/routes/index.ts`, `artifacts/api-server/src/routes/identidade.ts` (`GET /eu`), `artifacts/api-server/src/middlewares/contexto.ts`, `lib/api-spec/openapi.yaml`, `artifacts/api-server/test/acesso-api.test.ts`

**Interfaces:**
- Consumes: `mudarEtapa`, `diasParado`, `RegraDoFunil` (Task 4); `app.avisar_contato_repetido` (Task 3).
- Montagem em `routes/index.ts` (ordem importa; é o que mantém o padrão "negado"):
  ```ts
  dados.use(exigirAcesso(deps));
  dados.use(rotasDaCarteira);                 // Router com .use(exigirPerfil("administrador", "vendedor")) no topo
  dados.use(exigirPerfil("administrador"));
  dados.use(rotasDoAdministrador);            // todo o resto
  ```
  `crm.ts` e `conversations.ts` passam a exportar dois roteadores cada (`...DaCarteira`, `...DoAdministrador`).
- Rotas da carteira (administrador e vendedor; o banco limita o vendedor à carteira):

  | Rota | operationId | Observação |
  |---|---|---|
  | `GET /leads` | `listLeads` | filtros novos `etapa`, `responsavelMembroId` (`0` = sem responsável), `origem`; mantém `search`, `state`, `customerType`, `minBill`, `stage` |
  | `GET /leads/resumo` | `getLeadsResumo` | `{ porEtapa: Record<LeadEtapa, number>, parados: number, semResponsavel: number }` |
  | `GET /leads/{id}` | `getLead` | |
  | `POST /leads/cadastrar` | `cadastrarLead` | corpo `{ name, phone, origem?, customerType?, cpfCnpj?, company?, state?, city?, distributor?, averageBill?, notes? }` |
  | `PATCH /leads/{id}` | `updateLead` | dados de contato; `stage` (antigo) só para administrador |
  | `GET/POST /leads/{id}/activities`, `GET/POST /leads/{id}/tasks`, `PATCH /tasks/{id}` | como hoje | atividade criada pela API leva `autor_membro_id`; tipos aceitos: `nota`, `ligacao`, `whatsapp`, `email` |
  | `GET /leads/{id}/documents`, `GET /documents/{id}/download` | como hoje | |
  | `GET /conversations`, `GET /conversations/{id}` | como hoje | |
- Rotas do administrador:

  | Rota | operationId | Corpo → resposta |
  |---|---|---|
  | `POST /leads/{id}/etapa` | `mudarEtapaDoLead` | `{ etapa, motivoPerda?, observacaoPerda? }` → Lead |
  | `PUT /leads/{id}/responsavel` | `definirResponsavelDoLead` | `{ membroId: number \| null }` → Lead |
  | `DELETE /leads/{id}` | `excluirLead` | → `204` |
  | `GET /avisos` | `listAvisos` | `?abertos=true` → `[{ id, tipo, leadId, leadNome, solicitanteNome, criadoEm, resolvidoEm }]` |
  | `POST /avisos/{id}/resolver` | `resolverAviso` | → Aviso |
  | `GET /auditoria` | `listAuditoria` | `?antesDe=<id>&limite=<1..100, padrão 50>` → `[{ id, quando, membroNome, perfil, acao, entidade, entidadeId, antes, depois }]`, mais novo primeiro |
  | `GET /dashboard/kpis` | como hoje | continua só do administrador até a 1C |
- Esquema `Lead` do OpenAPI ganha: `etapa`, `origem`, `origemDetalhe` (= `source`), `responsavelMembroId`, `responsavelNome`, `ultimaMovimentacaoEm`, `diasParado` (inteiro ou nulo), `motivoPerda`, `observacaoPerda`, `clienteId` (inteiro ou nulo), `proximaAcao` (`{ titulo, em }` ou nulo: a tarefa em aberto de menor `dueAt`). `stage` e `source` continuam, marcados `deprecated: true`.
- Em `services/leads.ts`:
  ```ts
  export interface FiltroDeLeads { search?; etapa?; stage?; state?; customerType?; minBill?; origem?; responsavelMembroId? }
  export function listarLeads(acesso: Acesso, filtro: FiltroDeLeads): Promise<LeadDaLista[]>;
  export function resumoDosLeads(acesso: Acesso): Promise<ResumoDosLeads>;
  export type ResultadoDoCadastro =
    | { ok: true; lead: Lead }
    | { ok: false; erro: "lead_ja_existe"; leadId: number }
    | { ok: false; erro: "contato_em_atendimento" }
    | { ok: false; erro: "origem_invalida" | "telefone_invalido" };
  export function cadastrarLead(acesso: Acesso, dados: DadosDoCadastro): Promise<ResultadoDoCadastro>;
  export function definirResponsavel(acesso: Acesso, leadId: number, membroId: number | null): Promise<Lead | null | "responsavel_invalido">;
  export function excluirLead(acesso: Acesso, leadId: number): Promise<boolean>;
  ```
- Regras:
  - **Ordem da lista:** primeiro os parados (movimentação mais antiga primeiro), depois os demais por `createdAt` decrescente. "Parado" usa `configuracoes.diasLeadParado` da empresa.
  - **Cadastro manual:** telefone normalizado com `normalizePhone`. Vendedor: `origem` é sempre `"vendedor"` e ele é o responsável. Administrador: `origem` obrigatória e pertencente a `configuracoes.origensLead`; sem responsável. `source = "painel"`. Se o telefone já existe e o lead é visível ao chamador → `lead_ja_existe` com o id (409). Se o `INSERT ... ON CONFLICT DO NOTHING` não devolve linha → chamar `app.avisar_contato_repetido` na mesma transação e responder `contato_em_atendimento` (409), **sem nenhum dado do lead**. Auditoria `lead.criar`.
  - **Responsável:** `null` ou um membro ativo da empresa com perfil `administrador` ou `vendedor`; outro → `responsavel_invalido` (400). Atividade `mudanca_responsavel` ("Responsável alterado de <nome ou 'ninguém'> para <nome ou 'ninguém'>."), auditoria `lead.responsavel`.
  - **Etapa:** `mudarEtapa`; `RegraDoFunil` vira `400` com o código dela.
  - **`PATCH` com `stage` (contrato antigo):** convertido para etapa (`novo`, `qualificacao` → `novo_lead`, etc.) e aplicado por `mudarEtapa`; de vendedor → `403 perfil_sem_permissao`.
  - **Alteração de dados (`PATCH`):** auditoria `lead.alterar` com antes e depois dos campos enviados (os pessoais saem como "alterado").
  - **Exclusão:** apaga o lead (as filhas caem em cascata; a conversa e o cliente ficam com `lead_id` nulo). Auditoria `lead.excluir` com `entidadeId` e sem dados pessoais.
  - **`GET /eu`:** para vendedor, `empresa.configuracoes` passa a vir como `{ origensLead, diasLeadParado }`; para administrador, completo como hoje; para os demais perfis, ausente.
- Códigos novos: `lead_ja_existe`, `contato_em_atendimento` ("Este contato já está em atendimento na empresa"), `origem_invalida`, `telefone_invalido`, `responsavel_invalido`.

- [ ] **Step 1: OpenAPI** com as rotas, os campos e os códigos acima; `pnpm --filter @workspace/api-spec run codegen`.
- [ ] **Step 2: Testes que falham** em `leads-crm-api.test.ts` (administrador):
  - `POST /leads/{id}/etapa` `{etapa:"perdido"}` → `400 motivo_obrigatorio`; com `motivoPerda:"Preço"` → `200`, `etapa:"perdido"`, `motivoPerda:"Preço"`; depois `{etapa:"novo_lead"}` → `motivoPerda: null`.
  - `{etapa:"cliente_ativo"}` sem cliente → `400 cliente_obrigatorio`.
  - `PUT /leads/{id}/responsavel` com membro `gerador`, com membro desativado, com membro de outra empresa → `400 responsavel_invalido`; com vendedor ativo → `200`, `responsavelNome` preenchido, atividade `mudanca_responsavel`, auditoria `lead.responsavel`.
  - `GET /leads`: com `diasLeadParado = 3`, um lead movimentado há 5 dias, um há 9 e um hoje → ordem [9 dias, 5 dias, hoje]; `diasParado` 9, 5 e `null`. Lead `perdido` há 30 dias não é parado. Filtros `etapa=assinatura`, `responsavelMembroId=0`, `origem=campanha`.
  - `GET /leads/resumo` conta por etapa, parados e sem responsável.
  - `POST /leads/cadastrar` sem `origem` → `400 origem_invalida`; com `origem:"Rádio"` (fora da lista) → idem; com `"indicação"` → `201`, `source:"painel"`, sem responsável; telefone repetido → `409 lead_ja_existe` com `leadId`.
  - `DELETE /leads/{id}` → `204`; atividades e tarefas somem; auditoria `lead.excluir` sem nome nem telefone.
  - `PATCH /leads/{id}` `{stage:"ganho"}` sem cliente → `400 cliente_obrigatorio`; `{stage:"fatura"}` → `etapa:"fatura_recebida"`.
  - `GET /auditoria` devolve as ações acima, mais nova primeiro, e respeita `limite` e `antesDe`.
  - empresa com assinatura vencida: `GET /leads` → `200`; `POST /leads/{id}/etapa` → `403 assinatura_vencida`.
  Em `carteira-api.test.ts` (vendedor V1, vendedor V2, administrador, e um membro `gerador`):
  - V1 vê em `GET /leads` só os leads dele; lead de V2 e lead sem responsável não aparecem; `GET /leads/{id}` de lead alheio → `404`.
  - V1 `POST /leads/cadastrar` → `201`, `origem:"vendedor"`, responsável V1, mesmo enviando `origem:"site"`.
  - **Review Focus 3:** V1 cadastra o telefone de um lead de V2 → `409 contato_em_atendimento`; o corpo da resposta tem só `erro` e `error`; `GET /avisos` como administrador mostra um aviso aberto com V1 como solicitante; repetir a tentativa não cria outro; `POST /avisos/{id}/resolver` fecha.
  - **Review Focus 2:** V1 `PATCH /leads/{id}` `{stage:"ganho"}` → `403`; `POST /leads/{id}/etapa`, `PUT /leads/{id}/responsavel`, `DELETE /leads/{id}`, `GET /avisos`, `GET /auditoria`, `GET /campaigns`, `POST /conversations/{id}/messages` → `403 perfil_sem_permissao`.
  - V1 corrige o nome do próprio lead → `200`; inclui nota e tarefa no próprio lead → `201`, atividade com `autor_membro_id` de V1; nota em lead alheio → `404`.
  - V1 vê em `GET /conversations` só as conversas dos leads dele.
  - `GET /leads/resumo` de V1 conta só a carteira dele.
  - membro `gerador`: `GET /leads`, `GET /conversations`, `POST /leads/cadastrar` → `403`.
  - `GET /eu` de V1 traz `configuracoes` só com `origensLead` e `diasLeadParado`.
  Em `acesso-api.test.ts`: atualizar as asserções que diziam que vendedor recebe `403` em `GET /leads` (mudança consciente).
- [ ] **Step 3:** rodar e ver falhar; implementar; rodar e ver passar.
- [ ] **Step 4:** `pnpm run typecheck && pnpm test` (o front precisa continuar compilando). **Commit** — "Leads: carteira do vendedor, etapa, responsável, cadastro manual, avisos e auditoria".

---

### Task 7: Cadastros na API — distribuidoras, geradores, usinas, entidades faturadoras

**Files:**
- Create: `artifacts/api-server/src/services/cadastros.ts`, `artifacts/api-server/src/services/documento.ts`, `artifacts/api-server/src/routes/cadastros.ts`, `artifacts/api-server/test/cadastros-api.test.ts`, `artifacts/api-server/test/documento.test.ts`
- Modify: `artifacts/api-server/src/routes/index.ts`, `artifacts/api-server/src/middlewares/contexto.ts`, `artifacts/api-server/src/services/plataforma.ts`, `lib/api-spec/openapi.yaml`, `artifacts/api-server/test/plataforma-api.test.ts`

**Interfaces:**
- `documento.ts`:
  ```ts
  /** Só dígitos; null se não tiver 11 ou 14 dígitos ou se os dígitos verificadores não baterem. */
  export function normalizarDocumento(valor: string): { tipo: "fisica" | "juridica"; digitos: string } | null;
  ```
- Rotas (todas do administrador, exceto a primeira, que é da carteira):

  | Rota | operationId |
  |---|---|
  | `GET /distribuidoras` (`?uf=`) | `listDistribuidoras` |
  | `GET /geradores`, `POST /geradores` | `listGeradores`, `createGerador` |
  | `GET /geradores/{id}` (com as usinas), `PATCH /geradores/{id}` | `getGerador`, `updateGerador` |
  | `POST /geradores/{id}/usinas` | `createUsina` |
  | `PATCH /usinas/{id}` | `updateUsina` |
  | `GET /entidades-faturadoras`, `POST /entidades-faturadoras`, `PATCH /entidades-faturadoras/{id}` | `listEntidadesFaturadoras`, `createEntidadeFaturadora`, `updateEntidadeFaturadora` |
- Corpos (nomes em camelCase, iguais às colunas): Gerador `{ nome, cnpj?, contatoNome?, contatoEmail?, contatoTelefone?, situacao?, margemPadrao, pisoSpreadPadrao }`; Usina `{ nome, distribuidoraId, uf, capacidadeKwp, geracaoPrevistaKwhMes, energiaLivreKwhMes, modalidade?, margemMaxima?, pisoSpread?, situacao? }` (`margemMaxima` e `pisoSpread` aceitam `null` = herda). A resposta de Usina traz também `margemEfetiva` e `pisoEfetivo`.
- Não há exclusão de gerador, usina nem entidade nesta fase: desativa-se pela `situacao` (as fases 2 a 5 vão referenciá-los).
- Violação de restrição do banco (`23514`) → `400 valores_invalidos` ("Margem e piso inválidos: o piso não pode ser negativo nem maior que a margem, e a margem não pode passar de 100%"). CNPJ inválido → `400 documento_invalido`. CNPJ repetido (`23505`) → `409 documento_em_uso`. `distribuidoraId` inexistente → `400 corpo_invalido`.
- Auditoria: `gerador.criar`, `gerador.alterar`, `usina.criar`, `usina.alterar`, `entidade_faturadora.criar`, `entidade_faturadora.alterar`.
- Plataforma: `criarEmpresa` passa a criar também a entidade faturadora `propria` da empresa nova, na mesma transação; `GET /plataforma/empresas` devolve `uso.clientes`.
- Plataforma, catálogo (só super administrador, pela porta `plataforma`): `POST /plataforma/distribuidoras` `{ nome, uf }` (`createPlataformaDistribuidora`) e `PATCH /plataforma/distribuidoras/{id}` `{ nome?, uf? }` (`updatePlataformaDistribuidora`). Par repetido → `409 distribuidora_em_uso`. Sem exclusão (usinas e unidades apontam para o catálogo). Auditoria `distribuidora.criar` e `distribuidora.alterar` com perfil `super_admin`.

- [ ] **Step 1: OpenAPI** e codegen.
- [ ] **Step 2: Testes que falham.** `documento.test.ts`: um CPF e um CNPJ válidos gerados no teste por função que calcula os dígitos verificadores → aceitos, com e sem pontuação; último dígito trocado → `null`; `"11111111111"` → `null`; 10 dígitos → `null`.
  `cadastros-api.test.ts`:
  - criar gerador 30/3 → `201`; auditoria `gerador.criar` com `depois.margemPadrao = 30`, `depois.pisoSpreadPadrao = 3` e `nome: "informado"`.
  - `PATCH` margem para 25 → auditoria `antes.margemPadrao = 30`, `depois.margemPadrao = 25`.
  - gerador com margem 101, piso -1, piso 31 com margem 30 → `400 valores_invalidos`.
  - usina sem margem própria num gerador 40/5 → `margemEfetiva = 40`, `pisoEfetivo = 5`; com `margemMaxima: 35` → `35`.
  - **Review Focus 4** pela API: usina com `pisoSpread: 20` e `PATCH` do gerador para margem 15 → `400 valores_invalidos`, e o gerador continua com 30.
  - CNPJ inválido → `400 documento_invalido`; repetido → `409 documento_em_uso`.
  - vendedor: `GET /distribuidoras` → `200` com as 57, e `?uf=PE` → só `Neoenergia Pernambuco`; `GET /geradores`, `GET /entidades-faturadoras` → `403`. Gerador (perfil): `GET /distribuidoras` → `403`.
  - administrador de outra empresa não vê os geradores desta; `PATCH /usinas/{id}` de outra empresa → `404`.
  - `GET /entidades-faturadoras` de uma empresa recém-criada pela plataforma traz a `propria`.
  - `GET /plataforma/empresas` traz `uso.clientes`.
  - super administrador cria a distribuidora `Cooperativa Exemplo`/`SC` → `201` e ela aparece em `GET /distribuidoras?uf=SC`; repetir → `409 distribuidora_em_uso`; renomear → `200`; administrador comum em `POST /plataforma/distribuidoras` → `403`.
- [ ] **Step 3:** rodar e ver falhar; implementar; rodar e ver passar.
- [ ] **Step 4:** `pnpm run typecheck && pnpm test`. **Commit** — "Cadastros na API: distribuidoras, geradores, usinas e entidades faturadoras".

---

### Task 8: Clientes e unidades consumidoras

**Files:**
- Create: `artifacts/api-server/src/services/clientes.ts`, `artifacts/api-server/src/routes/clientes.ts`, `artifacts/api-server/test/clientes-api.test.ts`
- Modify: `artifacts/api-server/src/routes/index.ts`, `artifacts/api-server/src/middlewares/contexto.ts`, `artifacts/api-server/src/services/leads.ts` (`clienteId` no lead), `lib/api-spec/openapi.yaml`

**Interfaces:**
- Consumes: `normalizarDocumento` (Task 7), `mudarEtapa` (Task 4).
- Rotas da carteira (vendedor só lê a própria): `GET /clientes` (`?search=&situacao=`), `GET /clientes/{id}` (com `unidades`).
- Rotas do administrador:

  | Rota | operationId | Observação |
  |---|---|---|
  | `POST /clientes` | `createCliente` | `{ nome, cpfCnpj, email?, telefone?, responsavelMembroId?, entidadeFaturadoraId? }` |
  | `POST /leads/{id}/converter` | `converterLeadEmCliente` | `{ nome?, cpfCnpj?, email?, entidadeFaturadoraId? }` — o que faltar vem do lead |
  | `PATCH /clientes/{id}` | `updateCliente` | inclui `situacao` |
  | `DELETE /clientes/{id}` | `excluirCliente` | `204` |
  | `POST /clientes/{id}/unidades` | `createUnidade` | `{ numero, distribuidoraId, uf, cidade, endereco?, classe?, subgrupo?, titularNome?, titularDocumento? }` |
  | `PATCH /unidades/{id}`, `DELETE /unidades/{id}` | `updateUnidade`, `excluirUnidade` | |
- Em `services/clientes.ts`:
  ```ts
  export class LimiteDeClientes extends Error {}
  export type ErroDeCliente = "documento_invalido" | "documento_em_uso" | "responsavel_invalido" | "entidade_invalida"
    | "conversao_indisponivel" | "lead_ja_convertido" | "unidade_em_uso";
  export function criarCliente(acesso: Acesso, dados: DadosDoCliente): Promise<Cliente | ErroDeCliente>;
  export function converterLead(acesso: Acesso, leadId: number, dados: DadosDaConversao): Promise<Cliente | null | ErroDeCliente>;
  export function excluirCliente(acesso: Acesso, clienteId: number): Promise<boolean>;
  ```
- Regras:
  - `tipoPessoa` é deduzido do documento (11 dígitos → `fisica`, 14 → `juridica`).
  - `entidadeFaturadoraId` ausente → a entidade `propria` da empresa.
  - **Limite do plano:** antes de incluir, `pg_advisory_xact_lock` próprio (constante `TRAVA_CLIENTES`, diferente da dos convites) pela empresa, e contagem dos clientes com situação diferente de `inativo`; se `>= planos.limite_clientes` → `LimiteDeClientes` → `409 limite_de_clientes`. Reativar um cliente inativo (`PATCH situacao`) passa pela mesma conferência.
  - **Conversão:** só com o lead em `proposta_enviada` ou `assinatura` (`conversao_indisponivel`, 409); lead que já tem cliente → `lead_ja_convertido` (409). Copia do lead: nome, documento, telefone, responsável, `consentAt` e `consentText`. Cliente nasce `em_adesao`. O lead **não** muda de etapa na conversão.
  - **Exclusão de cliente:** apaga cliente e unidades. Se o lead vinculado está em `cliente_ativo`, ele volta para `assinatura` na mesma transação (por `mudarEtapa`). Auditoria `cliente.excluir` sem dados pessoais.
  - `titularDocumento`, quando informado, passa por `normalizarDocumento`.
  - Unidade repetida (`23505`) → `409 unidade_em_uso`.
  - Auditoria: `cliente.criar`, `cliente.alterar`, `cliente.excluir`, `unidade.criar`, `unidade.alterar`, `unidade.excluir`.
- Códigos novos: `limite_de_clientes` ("O plano da empresa atingiu o limite de clientes"), `conversao_indisponivel` ("O lead só pode virar cliente a partir de Proposta enviada"), `lead_ja_convertido`, `entidade_invalida`, `unidade_em_uso`.

- [ ] **Step 1: OpenAPI** e codegen.
- [ ] **Step 2: Testes que falham** em `clientes-api.test.ts`:
  - `POST /clientes` com CPF válido → `201`, `tipoPessoa: "fisica"`, `situacao: "em_adesao"`, entidade `propria`; documento inválido → `400`; repetido → `409 documento_em_uso`.
  - converter lead em `novo_lead` → `409 conversao_indisponivel`; em `proposta_enviada`, com CPF no lead → `201`, cliente com nome, documento, telefone, responsável e consentimento do lead; `GET /leads/{id}` passa a trazer `clienteId`; converter de novo → `409 lead_ja_convertido`.
  - depois da conversão: `POST /leads/{id}/etapa` `{etapa:"cliente_ativo"}` → `200` e o cliente fica `ativo`.
  - excluir o cliente com o lead em `cliente_ativo` → `204`; o lead volta para `assinatura`; auditoria `cliente.excluir` sem nome nem documento.
  - excluir o lead de um cliente → o cliente continua, com `leadId: null`.
  - plano com `limiteClientes: 2`: terceiro cliente → `409 limite_de_clientes`; inativar um e criar outro → `201`; reativar o inativo com o limite cheio → `409`.
  - **Review Focus 5:** com 1 cliente e limite 2, duas requisições `POST /clientes` simultâneas (`Promise.all`) com documentos diferentes → exatamente uma `201` e uma `409`; total de clientes 2.
  - unidade: criar → `201`; mesmo número e distribuidora → `409 unidade_em_uso`; `titularDocumento` inválido → `400`; excluir cliente apaga as unidades.
  - vendedor responsável: `GET /clientes` traz só os dele, `GET /clientes/{id}` traz as unidades; cliente de outro vendedor → `404`; `POST /clientes`, `PATCH`, `DELETE`, `POST /leads/{id}/converter` → `403`.
  - administrador de outra empresa: `GET /clientes/{id}` → `404`.
  - assinatura vencida: `GET /clientes` → `200`; `POST /clientes` → `403 assinatura_vencida`.
- [ ] **Step 3:** rodar e ver falhar; implementar; rodar e ver passar.
- [ ] **Step 4:** `pnpm run typecheck && pnpm test`. **Commit** — "Clientes e unidades consumidoras: cadastro, conversão do lead e limite do plano".

---

### Task 9: Fechamento da 1B

**Files:**
- Modify: `docs/superpowers/specs/2026-12-01-app-pyx-fase-1-design.md`, `DEPLOY.md`, `.env.example` (só se alguma variável nova tiver surgido), este plano (tabela "Situação: executado")

- [ ] **Step 1: Fumaça de ponta a ponta** pela API de desenvolvimento (`src/dev.ts`, autenticação falsa, banco de teste): como administrador, criar gerador e usina, cadastrar lead, atribuir a um vendedor, mover até `proposta_enviada`, converter em cliente, criar unidade, mover para `cliente_ativo`; como o vendedor, listar a carteira e conferir que geradores respondem `403`. Registrar no relatório os comandos e as respostas resumidas.
- [ ] **Step 2: Desenho.** Seção 7: acrescentar as decisões deste plano (lista "Decisões deste plano" e as que surgirem na execução). Seção 10: riscar o que a 1B resolveu; acrescentar à 1C o que ficou (conferir as UFs e os nomes do catálogo de distribuidoras com a ANEEL e decidir sobre as permissionárias; remover `stage` do contrato e a coluna e os gatilhos de sincronia na contração; rota de envio de arquivo na fase 2/3; telas de avisos e de auditoria; responsável inativo em destaque na lista).
- [ ] **Step 3: `DEPLOY.md`.** A tag exigida passa a ser `0006_funil_e_carteira`; registrar que as migrações `0005` e `0006` também são de expansão e rodam junto com as da 1A, antes de publicar o código.
- [ ] **Step 4:** `pnpm run typecheck && pnpm test` e conferência da verificação `testes` no GitHub. **Commit** — "Fase 1B: desenho e publicação atualizados".
