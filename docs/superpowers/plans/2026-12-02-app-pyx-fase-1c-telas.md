# App PYX — Fase 1C (Telas) — Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Substituir o painel atual (uma página só, feita para computador) pelas telas do App PYX, pensadas primeiro para o celular, sobre o servidor entregue nas fases 1A e 1B.

**Architecture:** O app passa a morar em `artifacts/pyx-energia/src/app/`, carregado sob demanda só em `/painel/...`, sem aumentar o peso do site público. Uma casca única resolve quem é a pessoa (`GET /eu`), em qual empresa ela está, qual o perfil e a marca, e entrega isso às telas; a navegação e o que cada tela mostra saem do perfil. As cores vêm da marca da empresa, aplicadas como variáveis CSS num contêiner próprio do app. O login continua no Clerk, atrás de uma interface pequena que tem uma segunda implementação só de desenvolvimento, para conferir as telas sem chaves.

**Tech Stack:** React 19 + Vite, wouter (rotas), Tailwind v4, componentes shadcn/Radix que já estão em `src/components/ui`, React Query com os ganchos gerados pelo orval (`@workspace/api-client-react`), Clerk (`@clerk/react`). Testes de lógica com o executor que o front já usa (`node --test`). Conferência visual com Playwright (já instalado no ambiente de construção), fora da verificação automática do GitHub.

**Spec:** `docs/superpowers/specs/2026-12-01-app-pyx-fase-1-design.md` — seções 6.1, 6.3, 6.9, 6.10, 6.13 e a lista "Para a 1C" da seção 10. Referência visual: a maquete citada em `SPEC-app-pyx.md` (linha 4), de onde saem a paleta e a tipografia abaixo.

Este plano cobre as telas. A publicação (migrar o banco de produção, contração, usuário de banco próprio da API, remoção do campo antigo de etapa) é o plano seguinte, **1D**, escrito quando este terminar.

## Situação: executado

As tarefas 1 a 10 foram implementadas e revisadas uma a uma, com duas tarefas acrescentadas durante a execução (4b e 8b). As decisões novas e o que ficou para a 1D estão no desenho (seção 7, itens 38 a 60, e seção 10).

| Tarefa | O que foi feito |
|---|---|
| 1 | Base para desenvolver e conferir as telas: dados de exemplo, entrada de desenvolvimento e capturas. |
| 2 | Casca do app: sessão, tema, navegação e estados de acesso. |
| 3 | Leads: lista, quadro, filtros e cadastro. |
| 4 | Lead: ficha. |
| 4b | Ganchos do app fora do pacote do site (cliente gerado dividido por etiqueta e guarda `conferir-pacote`). |
| 5 | Clientes e unidades consumidoras. |
| 6 | Geradores e usinas. |
| 7 | Conversas e campanhas na nova navegação. |
| 8 | Equipe, empresa, avisos e auditoria. |
| 8b | A margem própria da usina não passa da margem do gerador (migração `0008`). |
| 9 | Plataforma (super administrador). |
| 10 | Marca instalada (manifesto por empresa), remoção do painel antigo, roteiro da fase 1, conferência final e desenho atualizado. |

## Decisões deste plano

O dono pode rever qualquer uma.

1. **Duas partes:** 1C entrega as telas, conferidas aqui com dados de exemplo; 1D publica. Assim você vê as telas antes de qualquer coisa mexer em produção.
2. **Visual da maquete, disposição pensada para o celular.** A maquete é de computador. As cores, as fontes e as etiquetas vêm dela; a navegação no celular (barra inferior com Leads, Clientes, Conversas e Mais) e os cartões seguem o desenho, seção 6.9.
3. **Mudar etapa por botão, não por arrastar.** No celular arrastar cartão entre colunas é ruim; a etapa muda por um seletor na ficha do lead e por um menu no cartão. O quadro de 6 colunas do computador mostra as etapas lado a lado, sem arrastar. Arrastar pode entrar depois.
4. **Entrada do app em `/painel/entrar`.** As telas de login passam para dentro de `/painel`, para o app instalado no celular não sair do próprio espaço. Os endereços antigos (`/sign-in`, `/sign-up`) redirecionam.
5. **Entrada de desenvolvimento.** Só existe com o servidor de desenvolvimento e uma variável ligada; não entra no que vai para produção. É o que permite abrir o painel no navegador sem chaves do Clerk.
6. **Dados de exemplo** carregados por comando, só em banco de desenvolvimento ou de testes; o comando se recusa a rodar onde houver dados reais.
7. **Conferência visual fora da verificação automática.** Um roteiro automático abre cada tela na largura de celular e tira as fotos; roda aqui, não a cada envio ao GitHub (exigiria instalar navegador lá). A verificação automática continua cobrindo tipos, lógica e servidor.
8. **Manifesto do app por empresa** servido pela API em endereço público (`/api/manifesto?empresa=<identificador>`): só nome de exibição e cores. Não são segredo: de uma empresa ativa, aparecem para qualquer pessoa que instale o app (a tela de entrar mostra a marca padrão do produto, não a da empresa); nada mais é devolvido. (Justificativa corrigida na onda final da 1C.)
9. **Sem tela de envio de arquivo** (decidido na 1B): documentos do lead aparecem e podem ser baixados; anexar pelo painel vem na fase 2/3.

## Global Constraints

- Nunca colocar chaves, senhas ou tokens no código ou no repositório. Variáveis de ambiente e `.env.example` sem valores.
- Nenhum dado pessoal real em arquivo versionado: dados de exemplo são fictícios, e-mails em `exemplo.test`, documentos gerados por função.
- **Primeiro o celular:** cada tela é desenhada e conferida em 390 px de largura antes do computador. Sem rolagem horizontal da página no celular; alvos de toque com pelo menos 44 px; texto de corpo com pelo menos 14 px.
- **Nada da PYX fixo no código das telas:** nome, cores, estados, origens, motivos de perda e etapas visíveis vêm de `GET /eu` (marca e configurações) ou da API. As cores entram como variáveis CSS no contêiner `.app` (não em `:root`), para o site público não mudar.
- **O site público não fica mais pesado:** nada de `src/app/` é importado por `App.tsx`, pelas páginas do site ou pelos componentes do site, a não ser pelo `lazy()` da rota. O arquivo principal do site (`index-*.js`) não pode crescer mais de 5 KB por causa deste plano; conferir no build.
- **O que cada perfil vê** segue a tabela da seção 6.3 do desenho. A tela nunca mostra um botão cuja ação o servidor vai recusar para aquele perfil; mas a regra de verdade continua no servidor e no banco.
- **Somente leitura** (assinatura vencida): as telas abrem, os botões de gravar ficam desabilitados e um aviso fixo explica.
- Interface em português do Brasil. Dinheiro como `R$ 1.234,56`, datas como `02/12/2026`, percentuais com vírgula (`10,5%`), por funções únicas em `src/app/lib/formato.ts`.
- Toda chamada à API pelos ganchos gerados (`@workspace/api-client-react`); nenhum `fetch` solto. Rota que falte no contrato entra no OpenAPI primeiro (`pnpm --filter @workspace/api-spec run codegen`).
- Acessibilidade: botões e links de verdade, rótulo em todo campo, `aria-label` em botão só de ícone, contraste de texto de 4,5:1 inclusive sobre as cores da marca (a cor do texto sobre uma cor da marca é calculada, não fixa).
- Componentes de `src/components/ui` (shadcn) são reaproveitados; dependência nova só se indispensável, e sem contornar `minimumReleaseAge`.
- `pnpm run typecheck`, `pnpm test` e o build do front (`PORT=5000 BASE_PATH=/ pnpm --filter @workspace/pyx-energia run build`) passam ao fim de cada tarefa.
- O banco de produção não é tocado por nenhuma tarefa.

## Referência visual

Da maquete. São os valores padrão quando a empresa é a PYX; em tela, vêm de `empresaAtiva.marca`.

| Uso | Valor |
|---|---|
| Fundo da página | `#F6F4EC` (`marca.corFundo`) |
| Verde escuro: títulos, menu, botão principal | `#0E2A22` (`marca.corPrimaria`) |
| Destaque âmbar | `#F2A93B` (`marca.corDestaque`) |
| Superfície de cartão | `#FFFDF6` |
| Texto secundário | `#46544E` |
| Bordas | `#D9D4C3`, `#E6E1D0` |
| Etiqueta verde (ok) | fundo `#DCEFE3`, texto `#14532D` |
| Etiqueta âmbar (atenção) | fundo `#FFE9BF`, texto `#6B4300` |
| Etiqueta vermelha (problema) | fundo `#F9D7D2`, texto `#7A1C12` |
| Etiqueta neutra | fundo `#E3E8EE`, texto `#2B3A4A` |
| Títulos | Space Grotesk 500 e 700 |
| Texto | Inter 400 e 600; corpo 14 px; título de tela 22 a 30 px |
| Raio | 8 px em campos e etiquetas, 12 px em cartões, 999 px em pílulas |

Superfície, texto secundário e bordas são derivados no CSS a partir de `corFundo` e `corPrimaria` (`color-mix`), com os valores acima como resultado para a marca da PYX.

## Review Focus

1. **Empresa com cores ruins:** uma marca com destaque claro sobre fundo claro (ou primária clara) ainda dá texto legível em botões e etiquetas. — Tarefa 2.
2. **Sessão que muda no meio:** vínculo desativado, empresa suspensa ou assinatura vencida enquanto a pessoa usa o app levam à tela certa, sem tela em branco nem laço de recarga. — Tarefa 2.
3. **Vendedor com endereço de administrador:** digitar `/painel/geradores`, `/painel/auditoria` ou a ficha de um lead alheio leva a "sem permissão" ou "não encontrado", nunca a uma tela quebrada. — Tarefas 2 e 4.
4. **Lista longa no celular:** 300 leads não travam a rolagem nem escondem os parados; nome comprido, telefone e etiquetas não estouram o cartão em 390 px. — Tarefa 3.
5. **Ação que o servidor recusa:** perda sem motivo, "Cliente ativo" sem cliente, limite do plano, telefone repetido — cada recusa aparece em português junto do campo, e o que a pessoa digitou não se perde. — Tarefas 3, 4 e 5.

## File Structure

```
artifacts/pyx-energia/
  src/app/
    index.tsx                 entrada lazy: provedores, rotas de /painel
    autenticacao/             interface + Clerk + desenvolvimento; telas de entrar
    sessao/                   GET /eu, empresa ativa, perfil, estados (sem acesso, suspensa, somente leitura)
    tema/                     marca → variáveis CSS; contraste
    navegacao/                barra inferior, menu lateral, "Mais", itens por perfil
    lib/                      formato.ts, etapas.ts, permissoes.ts, erros.ts (código da API → mensagem)
    componentes/              Etiqueta, Cartao, Campo, EstadoVazio, Carregando, ErroDeTela, Confirmacao
    telas/
      leads/                  lista, quadro, cartão, filtros, cadastro
      lead/                   ficha, etapa, responsável, tarefas, histórico, conversa, documentos, conversão
      clientes/               lista, ficha, unidades
      geradores/              lista, ficha, usinas
      conversas/              lista, conversa
      campanhas/
      equipe/                 membros, convites
      empresa/                dados, marca, configurações, entidades faturadoras
      avisos/
      auditoria/
      plataforma/             empresas, planos, distribuidoras
    app.css                   estilos do contêiner .app
  e2e/                        roteiro Playwright e capturas (fora do CI)
  vite.config.ts              proxy /api em desenvolvimento
  vercel.json (raiz)          reescrita de /painel/(.*) para spa.html
artifacts/api-server/
  src/dev.ts                  aceita o usuário de desenvolvimento também por Bearer
  src/routes/manifesto.ts     manifesto público por empresa
lib/api-spec/openapi.yaml     documentos do lead, manifesto
lib/db/scripts/semear.ts      dados de exemplo
docs/roteiros/fase-1.md       o que abrir e conferir em cada perfil
```

Arquivos removidos na última tarefa: `src/pages/Dashboard.tsx`, `src/components/ConversationsPanel.tsx`, `src/components/CampaignsPanel.tsx`, `src/auth-shell.tsx`.

---

### Task 1: Base para desenvolver e conferir as telas

**Files:**
- Create: `lib/db/scripts/semear.ts`, `lib/db/test/semear.test.ts`, `artifacts/pyx-energia/e2e/capturar.mjs`, `artifacts/pyx-energia/e2e/README.md`
- Modify: `artifacts/api-server/src/dev.ts`, `artifacts/pyx-energia/vite.config.ts`, `lib/db/package.json`, `.env.example`, `lib/api-spec/openapi.yaml` (documentos do lead)

**Interfaces:**
- Produces:
  - `pnpm --filter @workspace/db run semear` — carrega dados de exemplo no banco de `DATABASE_URL`. Recusa (mensagem em português, saída 1) se `PERMITIR_DADOS_DE_EXEMPLO` não for `1`, ou se já houver lead que não seja de exemplo. Idempotente: rodar duas vezes não duplica.
  - Conteúdo (desenho 6.13): empresa PYX com geradores Conecta (margem 30, piso 3), Joa (30, 3) e Altis (40, 5), duas usinas por gerador; membros `admin`, `vendedor1`, `vendedor2`; 24 leads distribuídos nas 6 etapas, 5 deles parados, 4 sem responsável, com notas, tarefas e uma conversa; 5 clientes com unidades; 2 avisos de contato repetido; e uma segunda empresa "Demonstração" com dados próprios e outra marca (cores diferentes, uma delas clara, para o Review Focus 1).
  - Usuários de desenvolvimento (identificador do Clerk falso): `dev_admin`, `dev_vendedor1`, `dev_vendedor2`, `dev_gerador`, `dev_super`, `dev_sem_vinculo`, `dev_duas_empresas`.
  - `artifacts/api-server/src/dev.ts`: o usuário vem de `X-Dev-Usuario` ou de `Authorization: Bearer dev:<usuario>`.
  - Vite: com `VITE_API_PROXY=http://localhost:8080`, o servidor de desenvolvimento repassa `/api` para a API.
  - OpenAPI: `GET /leads/{id}/documents` (`listLeadDocuments`) e `GET /documents/{id}/download` (`downloadDocument`, resposta binária) documentados, com ganchos gerados. As rotas já existem; só entram no contrato.
  - `e2e/capturar.mjs <usuario> <rota> [largura]` — abre a rota com a entrada de desenvolvimento, espera a rede parar e grava uma captura em `e2e/capturas/` (pasta ignorada pelo git).

- [ ] **Step 1: Teste que falha** (`semear.test.ts`): sem a variável → recusa e nada é gravado; com ela, num banco migrado vazio → cria as duas empresas, 24 leads na PYX com pelo menos um em cada etapa, 5 clientes; segunda execução → mesmas contagens; num banco com um lead de `source = 'calculator'` e sem a marca de exemplo → recusa.
- [ ] **Step 2:** rodar e ver falhar; implementar `semear.ts` (pelas portas de `@workspace/db`; marca de exemplo: `source = 'exemplo'`).
- [ ] **Step 3:** `dev.ts` com Bearer; proxy do Vite; OpenAPI dos documentos + codegen; teste em `artifacts/api-server/test/` de que `Authorization: Bearer dev:dev_admin` autentica em `dev.ts` e que em `criarApp()` padrão (produção) o mesmo cabeçalho responde 401.
- [ ] **Step 4:** `capturar.mjs` e `README.md` com os três comandos para subir banco, API e front de desenvolvimento.
- [ ] **Step 5:** `pnpm run typecheck && pnpm test`. **Commit** — "Base de desenvolvimento das telas: dados de exemplo, entrada de desenvolvimento e capturas".

---

### Task 2: Casca do app — sessão, tema, navegação e estados

**Files:**
- Create: `src/app/index.tsx`, `src/app/app.css`, `src/app/autenticacao/{index.ts,clerk.tsx,desenvolvimento.tsx,Entrar.tsx}`, `src/app/sessao/{Sessao.tsx,estados.tsx,SeletorDeEmpresa.tsx}`, `src/app/tema/{tema.ts,tema.test.ts,Tema.tsx}`, `src/app/navegacao/{itens.ts,itens.test.ts,BarraInferior.tsx,MenuLateral.tsx,Mais.tsx,Moldura.tsx}`, `src/app/lib/{formato.ts,formato.test.ts,permissoes.ts,permissoes.test.ts,erros.ts,erros.test.ts,etapas.ts}`, `src/app/componentes/*`
- Modify: `src/App.tsx` (rota `/painel/*?` para o `lazy` novo; `/sign-in` e `/sign-up` redirecionam), `vercel.json`, `scripts/prerender.mjs` (o `spa.html` não leva o manifesto do site), `package.json` do front (script de teste inclui os `*.test.ts` de `src/app`)

**Interfaces:**
- `autenticacao/index.ts`:
  ```ts
  export interface Autenticacao {
    estado: "carregando" | "anonimo" | "autenticado";
    nome: string | null;
    sair(): Promise<void>;
  }
  export function useAutenticacao(): Autenticacao;
  export const ProvedorDeAutenticacao: React.FC<{ children: React.ReactNode }>;
  ```
  Implementação de desenvolvimento só quando `import.meta.env.DEV && import.meta.env.VITE_DEV_USUARIO`: chama `setAuthTokenGetter(() => "dev:" + usuario)`; trocar de usuário por `?usuario=` na URL. O arquivo `desenvolvimento.tsx` é importado por `import()` dentro de `if (import.meta.env.DEV)`, para não entrar no build de produção.
- `sessao/Sessao.tsx`:
  ```ts
  export type EstadoDaSessao =
    | { tipo: "carregando" }
    | { tipo: "sem_acesso" } | { tipo: "empresa_suspensa" } | { tipo: "escolher_empresa"; vinculos: Vinculo[] }
    | { tipo: "erro"; tentarDeNovo(): void }
    | { tipo: "pronta"; sessao: Sessao };
  export interface Sessao {
    usuario: { nome: string | null; email: string; superAdmin: boolean };
    empresa: { id: number; nome: string; marca: MarcaEmpresa };
    perfil: "administrador" | "vendedor" | "gerador" | "cliente";
    somenteLeitura: boolean;
    configuracoes: { origensLead: string[]; diasLeadParado: number; motivosPerda?: string[]; estadosAtendidos?: string[] };
    vinculos: Vinculo[];
    trocarEmpresa(id: number): void;
  }
  export function useSessao(): Sessao; // só dentro de <SessaoPronta>
  ```
  Empresa ativa: `localStorage["pyx.empresaId"]`; com um vínculo só, grava sozinho; com vários e nenhum escolhido, estado `escolher_empresa`; id guardado que não está mais nos vínculos é descartado. Trocar de empresa limpa o cache do React Query.
  Erros de qualquer consulta com `erro` igual a `sem_acesso`, `empresa_suspensa` ou `empresa_invalida` levam ao estado correspondente (ouvinte no cache do React Query), sem laço: depois de mudar de estado, as consultas das telas não rodam.
- `tema/tema.ts`:
  ```ts
  export function contraste(a: string, b: string): number;            // razão WCAG
  export function textoSobre(cor: string): "#0E2A22" | "#FFFFFF" | string; // a mais legível entre escuro e claro
  export function variaveisDaMarca(marca: MarcaEmpresa): Record<`--app-${string}`, string>;
  ```
- `navegacao/itens.ts`: `itensPara(perfil, superAdmin): { principais: Item[]; mais: Item[] }` — administrador: principais Leads, Clientes, Conversas; em "Mais": Campanhas, Geradores, Equipe, Empresa, Avisos, Auditoria, e Plataforma se super administrador. Vendedor: Leads, Clientes, Conversas; "Mais" só com Sair e trocar de empresa. Gerador e cliente: nenhuma tela de dados (mensagem "Seu perfil ainda não tem telas nesta versão").
- `lib/permissoes.ts`: `pode(perfil, acao)` com as ações `lead.etapa`, `lead.responsavel`, `lead.excluir`, `lead.converter`, `lead.editar`, `cliente.gravar`, `cadastros.ver`, `equipe.ver`, `auditoria.ver`, `campanhas.ver`, `conversa.enviar` — espelho da tabela 6.3.
- `lib/erros.ts`: `mensagemDoErro(erro: unknown): string` — usa `error` da resposta da API quando houver, senão "Não foi possível concluir. Tente de novo."; `codigoDoErro(erro): string | null`.
- `lib/formato.ts`: `dinheiro(n)`, `data(d)`, `dataHora(d)`, `percentual(n)`, `telefone(s)`, `haQuantoTempo(d, agora?)`.
- Rotas (todas sob `/painel`): `/` → `/leads`; `/entrar`, `/criar-conta`; `/leads`, `/leads/novo`, `/leads/:id`; `/clientes`, `/clientes/:id`; `/conversas`, `/conversas/:id`; `/campanhas`; `/geradores`, `/geradores/:id`; `/equipe`; `/empresa`; `/avisos`; `/auditoria`; `/plataforma`; qualquer outra → "Página não encontrada" dentro da moldura.
- Moldura: até 1023 px, cabeçalho compacto (nome da empresa, e "Somente leitura" quando for o caso) + barra inferior fixa com área segura (`env(safe-area-inset-bottom)`); a partir de 1024 px, menu lateral à esquerda como na maquete.

- [ ] **Step 1: Testes de lógica que falham** (`node --test`):
  - `tema.test.ts`: `contraste("#000000","#FFFFFF")` ≈ 21; `textoSobre("#F2A93B")` é escuro; `textoSobre("#0E2A22")` é claro; para a marca da PYX `variaveisDaMarca` devolve `--app-primaria: #0E2A22` e um `--app-sobre-destaque` com contraste ≥ 4,5 contra `#F2A93B`; **Review Focus 1:** para uma marca com `corDestaque: "#FFF3B0"` e `corFundo: "#FFFFFF"`, todo par texto/fundo devolvido tem contraste ≥ 4,5.
  - `itens.test.ts`: os itens de cada perfil, exatamente como acima; vendedor não tem Geradores, Equipe, Auditoria nem Campanhas.
  - `permissoes.test.ts`: a tabela inteira (administrador tudo; vendedor só `lead.editar`; gerador e cliente nada).
  - `formato.test.ts`: `dinheiro(1234.5)` → `"R$ 1.234,50"`; `percentual(10.5)` → `"10,5%"`; `data("2026-12-02T03:00:00Z")` → `"02/12/2026"` no fuso de Recife; `telefone("+5581999990001")` → `"(81) 99999-0001"`; `haQuantoTempo` com 5 dias → `"há 5 dias"`.
  - `erros.test.ts`: erro da API com `data.error` → essa mensagem; erro de rede → a mensagem padrão.
- [ ] **Step 2:** rodar e ver falhar; implementar a lógica.
- [ ] **Step 3:** provedores, sessão, estados, tema, moldura, navegação e rotas, com uma tela provisória "Em construção" por rota; redirecionamentos de `/sign-in` e `/sign-up`; `vercel.json` com `/painel/(.*)` → `/spa.html`; entrada do Clerk em `/painel/entrar` com o link "criar conta" escondido e `/painel/criar-conta` mantida para o convite.
- [ ] **Step 4: Conferência com capturas** (390 px e 1280 px), cada uma anexada ao relatório: `dev_admin` em `/painel/leads`; `dev_vendedor1` em `/painel/leads` e em `/painel/geradores` (**Review Focus 3:** "Sem permissão"); `dev_sem_vinculo` (sem acesso); `dev_duas_empresas` (seletor); a empresa "Demonstração" (cores diferentes); empresa suspensa e assinatura vencida, alteradas direto no banco de desenvolvimento durante a sessão (**Review Focus 2**).
- [ ] **Step 5:** build do front e comparação do tamanho de `index-*.js` com o do commit anterior (limite: +5 KB). `pnpm run typecheck && pnpm test`. **Commit** — "Casca do app: sessão, marca, navegação pelo celular e estados de acesso".

---

### Task 3: Leads — lista, quadro, filtros e cadastro

**Files:**
- Create: `src/app/telas/leads/{Leads.tsx,Resumo.tsx,AbasDeEtapa.tsx,CartaoDeLead.tsx,Quadro.tsx,Filtros.tsx,NovoLead.tsx,filtros.ts,filtros.test.ts,cartao.ts,cartao.test.ts}`

**Interfaces:**
- Consumes: `useListLeads`, `useGetLeadsResumo`, `useCadastrarLead`, `useListMembros` (só administrador, para o filtro por responsável), `useSessao`, `pode`.
- `filtros.ts`: estado dos filtros na URL — `lerFiltros(search: string): Filtros` e `escreverFiltros(f: Filtros): string`, com `etapa`, `busca`, `responsavel` (`"todos" | "sem" | id`), `origem`. Padrão: etapa `novo_lead`.
- `cartao.ts`: `linhasDoCartao(lead, agora): { titulo; subtitulo; etiquetas: {texto; tom}[]; proximaAcao: string | null }` — etiqueta "Parado há N dias" (tom âmbar; vermelho a partir do dobro de `diasLeadParado`), origem (neutro), "Sem responsável" (âmbar, só para o administrador), valor da conta quando houver.
- Celular: resumo curto no alto (total em aberto, parados, sem responsável — este só para o administrador); abas roláveis por etapa com a contagem de `porEtapa`; lista de cartões da etapa escolhida, na ordem que a API devolve (parados primeiro); botão flutuante "Novo lead"; busca e filtros numa folha que sobe de baixo.
- Computador (≥ 1024 px): quadro com as 6 colunas lado a lado, cada uma com a contagem e seus cartões, sem arrastar.
- Lista longa: renderização em blocos de 50 com "Mostrar mais"; nome com `truncate`; etiquetas quebram de linha.
- `NovoLead`: nome, telefone, origem (lista de `configuracoes.origensLead`; escondida para o vendedor), tipo, documento, empresa, UF, cidade, valor da conta, observação. Recusas tratadas junto do campo: `telefone_invalido`, `origem_invalida`, `lead_ja_existe` (com link "Abrir o lead"), `contato_em_atendimento` ("Este contato já está em atendimento na empresa. O administrador foi avisado."). Em recusa o formulário mantém o que foi digitado.

- [ ] **Step 1: Testes que falham:** `filtros.test.ts` (ida e volta de cada filtro pela URL; valor inválido na URL cai no padrão) e `cartao.test.ts` (lead parado há 3 dias com limite 3 → etiqueta âmbar "Parado há 3 dias"; há 6 → vermelha; lead sem responsável visto por vendedor não gera a etiqueta; sem próxima ação → `null`).
- [ ] **Step 2:** rodar e ver falhar; implementar a lógica e as telas.
- [ ] **Step 3: Conferência com capturas** (390 e 1280 px): `dev_admin` na lista com parados no topo; filtro "sem responsável"; aba "Perdido"; `dev_vendedor1` vendo só a carteira; formulário de novo lead com cada uma das quatro recusas (**Review Focus 5**); **Review Focus 4:** com 300 leads carregados por um comando do `semear` (`--muitos`), a lista rola sem travar e nenhum cartão estoura a largura (o roteiro mede `scrollWidth <= clientWidth` do documento).
- [ ] **Step 4:** `pnpm run typecheck && pnpm test` e build. **Commit** — "Leads: lista por etapa no celular, quadro no computador, filtros e cadastro".

---

### Task 4: Lead — ficha

**Files:**
- Create: `src/app/telas/lead/{Lead.tsx,Dados.tsx,Etapa.tsx,Responsavel.tsx,Tarefas.tsx,Historico.tsx,Conversa.tsx,Documentos.tsx,Converter.tsx,Excluir.tsx,linhaDoTempo.ts,linhaDoTempo.test.ts}`

**Interfaces:**
- Consumes: `useGetLead`, `useUpdateLead`, `useMudarEtapaDoLead`, `useDefinirResponsavelDoLead`, `useExcluirLead`, `useCreateLeadActivity`, `useCreateLeadTask`, `useUpdateFollowUpTask`, `useListLeadDocuments`, `useListConversations`/`useGetConversation` (conversa do lead), `useConverterLeadEmCliente`, `useListMembros`.
- Seções, nesta ordem no celular (uma coluna; no computador, duas): cabeçalho (nome, telefone com botão do WhatsApp, etiquetas); **Etapa** (as 6 etapas como passos; mudar só para quem `pode("lead.etapa")`); **Próxima ação** e tarefas; **Dados** (editar para quem `pode("lead.editar")`); **Responsável** (só administrador); **Histórico** (notas, ligações, mudanças); **Conversa** (as últimas mensagens, com link "Abrir a conversa"; só leitura aqui); **Documentos** (lista e baixar); **Cliente** (botão "Converter em cliente" quando a etapa permitir, ou link para a ficha do cliente); **Excluir lead** (administrador, com confirmação digitando o nome).
- Mudar etapa: para "Perdido" abre folha com motivo (lista de `configuracoes.motivosPerda`, obrigatório) e observação (até 500 caracteres, com contador); para "Cliente ativo" sem cliente, o botão fica desabilitado com a explicação "Converta em cliente antes". Recusas do servidor (`motivo_obrigatorio`, `motivo_invalido`, `cliente_obrigatorio`, `limite_de_clientes`) aparecem na folha, sem fechá-la.
- `linhaDoTempo.ts`: `montarLinhaDoTempo(atividades, tarefas): Item[]` — atividades e tarefas concluídas numa lista só, mais nova primeiro, com o tipo traduzido ("Nota", "Ligação", "Etapa", "Responsável", "Tarefa concluída").
- Lead que não existe ou não é da carteira (404) → "Lead não encontrado", com botão para voltar à lista (**Review Focus 3**).

- [ ] **Step 1: Teste que falha** (`linhaDoTempo.test.ts`): ordenação, tradução dos cinco tipos, tarefa aberta não entra.
- [ ] **Step 2:** rodar e ver falhar; implementar.
- [ ] **Step 3: Conferência com capturas** (390 e 1280 px): ficha completa como `dev_admin`; a mesma como `dev_vendedor1` (sem botões de etapa, responsável, converter e excluir); marcar perdido sem motivo e com motivo; converter em cliente e depois mover para "Cliente ativo"; lead alheio como vendedor (não encontrado); ficha em somente leitura.
- [ ] **Step 4:** `pnpm run typecheck && pnpm test` e build. **Commit** — "Lead: ficha com etapa, responsável, tarefas, histórico, conversa, documentos e conversão".

---

### Task 5: Clientes e unidades consumidoras

**Files:**
- Create: `src/app/telas/clientes/{Clientes.tsx,Cliente.tsx,FormularioDeCliente.tsx,Unidades.tsx,FormularioDeUnidade.tsx}`

**Interfaces:**
- Consumes: `useListClientes`, `useGetCliente`, `useCreateCliente`, `useUpdateCliente`, `useExcluirCliente`, `useCreateUnidade`, `useUpdateUnidade`, `useExcluirUnidade`, `useListDistribuidoras`, `useListEntidadesFaturadoras` (administrador), `useListMembros`.
- Lista: busca, filtro por situação (em adesão, ativo, inativo), cartões no celular e tabela no computador (nome, documento mascarado — `***.456.789-**` —, situação, responsável, nº de unidades).
- Ficha: dados, situação (etiqueta: em adesão âmbar, ativo verde, inativo neutra), responsável, entidade faturadora, lead de origem (link), unidades (número, distribuidora, cidade/UF, classe, titular).
- Vendedor: tudo só leitura, sem botões de gravar.
- Unidade: a distribuidora é escolhida depois da UF (`useListDistribuidoras({ uf })`).
- Recusas junto do campo: `documento_invalido`, `documento_em_uso`, `limite_de_clientes` (aviso no topo do formulário), `responsavel_invalido`, `entidade_invalida`, `unidade_em_uso`.

- [ ] **Step 1:** telas e formulários.
- [ ] **Step 2: Conferência com capturas** (390 e 1280 px): lista e ficha como `dev_admin` e como `dev_vendedor1`; cadastro com documento inválido e com o limite do plano atingido (plano de exemplo com limite 5) (**Review Focus 5**); unidade repetida.
- [ ] **Step 3:** `pnpm run typecheck && pnpm test` e build. **Commit** — "Clientes e unidades consumidoras".

---

### Task 6: Geradores e usinas

**Files:**
- Create: `src/app/telas/geradores/{Geradores.tsx,Gerador.tsx,FormularioDeGerador.tsx,FormularioDeUsina.tsx}`

**Interfaces:**
- Consumes: `useListGeradores`, `useGetGerador`, `useCreateGerador`, `useUpdateGerador`, `useCreateUsina`, `useUpdateUsina`, `useListDistribuidoras`.
- Só administrador (os demais nem veem o item no menu; endereço direto → "Sem permissão").
- Gerador: nome, CNPJ, contato, situação, margem padrão e piso de spread padrão (campos de percentual, com vírgula).
- Usina: nome, UF e distribuidora, capacidade (kWp), geração prevista e energia livre (kWh por mês), modalidade (GD I ou GD II), margem máxima e piso próprios ("herda do gerador" quando vazios, mostrando o valor efetivo), situação. Barra simples "energia livre de geração prevista".
- Recusa `valores_invalidos` junto dos campos de margem e piso, com a mensagem do servidor.

- [ ] **Step 1:** telas e formulários.
- [ ] **Step 2: Conferência com capturas** (390 e 1280 px): lista, ficha com usinas, usina herdando e com valor próprio, piso maior que a margem recusado, `dev_vendedor1` no endereço direto.
- [ ] **Step 3:** `pnpm run typecheck && pnpm test` e build. **Commit** — "Geradores e usinas".

---

### Task 7: Conversas e campanhas na nova navegação

**Files:**
- Create: `src/app/telas/conversas/{Conversas.tsx,Conversa.tsx}`, `src/app/telas/campanhas/Campanhas.tsx`

**Interfaces:**
- Consumes: os ganchos que os painéis atuais já usam (`useListConversations`, `useGetConversation`, `useSendConversationMessage`, `useUpdateConversation`, e os de campanhas).
- Mesmo comportamento de hoje, com a disposição nova: no celular, a lista de conversas é uma tela e a conversa é outra (`/painel/conversas/:id`), com o campo de mensagem fixo embaixo, acima da barra de navegação; no computador, lista e conversa lado a lado.
- Vendedor: vê as conversas dos próprios leads, sem o campo de enviar e sem o botão de alternar robô/atendente.
- Campanhas (só administrador): as mesmas funções de hoje (criar com modelo, importar contatos, pausar, retomar, disparar, contagem por situação), em cartões no celular.
- Empresa sem canal de WhatsApp (`canal_nao_configurado`): aviso no topo, botões de enviar e disparar desabilitados.

- [ ] **Step 1:** telas, partindo do código de `ConversationsPanel.tsx` e `CampaignsPanel.tsx` (que continuam no repositório até a tarefa 10).
- [ ] **Step 2: Conferência com capturas** (390 e 1280 px): lista e conversa como `dev_admin` e `dev_vendedor1`; campanhas; a empresa "Demonstração" (sem canal).
- [ ] **Step 3:** `pnpm run typecheck && pnpm test` e build. **Commit** — "Conversas e campanhas na navegação nova".

---

### Task 8: Equipe, empresa, avisos e auditoria

**Files:**
- Create: `src/app/telas/equipe/Equipe.tsx`, `src/app/telas/empresa/{Empresa.tsx,Marca.tsx,Configuracoes.tsx,EntidadesFaturadoras.tsx}`, `src/app/telas/avisos/Avisos.tsx`, `src/app/telas/auditoria/{Auditoria.tsx,descricao.ts,descricao.test.ts}`

**Interfaces:**
- Consumes: `useListMembros`, `useUpdateMembro`, `useListConvites`, `useCreateConvite`, `useRevokeConvite`, `useUpdateEmpresa`, entidades faturadoras, `useListAvisos`, `useResolverAviso`, `useListAuditoria`.
- **Equipe:** membros (nome, e-mail, perfil, ativo), mudar perfil, desativar e reativar (com as recusas `ultimo_administrador` e `limite_do_plano`); convites pendentes, novo convite (e-mail e perfil), copiar o link para mandar pelo WhatsApp, revogar.
- **Empresa:** nome e identificador (leitura); **Marca** com nome de exibição e as três cores, e uma prévia ao vivo de botão, etiqueta e cartão — a prévia mostra o texto na cor calculada por `textoSobre`, e avisa quando um par escolhido tem contraste abaixo de 4,5; **Configurações** (estados atendidos, dias para lead parado, origens, motivos de perda, validade do convite); **Entidades faturadoras**.
- **Avisos:** lista dos abertos ("Fulano tentou cadastrar um contato que já é o lead X"), com "Abrir o lead" e "Marcar como resolvido"; contagem de abertos como selo no item do menu.
- **Auditoria:** lista paginada (botão "Carregar mais", usando `antesDe`), cada linha com quem, quando e uma frase legível.
- `descricao.ts`: `descreverAuditoria(entrada): string` — por exemplo `lead.etapa` → "Mudou a etapa do lead nº 12 de Novo lead para Proposta enviada"; `gerador.alterar` com margem → "Alterou a margem padrão do gerador nº 3 de 30% para 25%"; campo sem valor → "alterou o nome"; ação desconhecida → o código da ação, sem quebrar.

- [ ] **Step 1: Teste que falha** (`descricao.test.ts`): os três exemplos acima, exclusão (só o número), e ação desconhecida.
- [ ] **Step 2:** rodar e ver falhar; implementar a lógica e as telas.
- [ ] **Step 3: Conferência com capturas** (390 e 1280 px): equipe com convite criado e link copiado; marca alterada com a prévia e o aviso de contraste; configurações; avisos; auditoria.
- [ ] **Step 4:** `pnpm run typecheck && pnpm test` e build. **Commit** — "Equipe, empresa, avisos e auditoria".

---

### Task 9: Plataforma (super administrador)

**Files:**
- Create: `src/app/telas/plataforma/{Plataforma.tsx,Empresas.tsx,Planos.tsx,Distribuidoras.tsx}`

**Interfaces:**
- Consumes: `useListPlataformaEmpresas`, `useCreatePlataformaEmpresa`, `useUpdatePlataformaEmpresa`, `useListPlataformaPlanos`, `useCreatePlataformaPlano`, `useUpdatePlataformaPlano`, `useCreatePlataformaDistribuidora`, `useUpdatePlataformaDistribuidora`, `useListDistribuidoras`.
- Só aparece para `usuario.superAdmin`; para os demais, o endereço direto leva a "Sem permissão".
- **Empresas:** nome, situação, plano, vencimento da assinatura e uso (usuários, clientes, leads contra os limites do plano); criar, suspender, reativar, trocar plano e vencimento. Recusa `empresa_padrao_indefinida` explicada em português.
- **Planos:** nome e limites (vazio = sem limite).
- **Distribuidoras:** lista por UF, incluir e corrigir nome/UF.

- [ ] **Step 1:** telas.
- [ ] **Step 2: Conferência com capturas** (390 e 1280 px): as três abas como `dev_super`; `dev_admin` no endereço direto.
- [ ] **Step 3:** `pnpm run typecheck && pnpm test` e build. **Commit** — "Plataforma: empresas, planos e distribuidoras".

---

### Task 10: Marca instalada, limpeza e roteiro

**Files:**
- Create: `artifacts/api-server/src/routes/manifesto.ts`, `artifacts/api-server/test/manifesto-api.test.ts`, `docs/roteiros/fase-1.md`
- Modify: `lib/api-spec/openapi.yaml`, `artifacts/api-server/src/routes/public.ts`, `src/app/tema/Tema.tsx`, `scripts/prerender.mjs`, `docs/superpowers/specs/2026-12-01-app-pyx-fase-1-design.md`
- Delete: `src/pages/Dashboard.tsx`, `src/components/ConversationsPanel.tsx`, `src/components/CampaignsPanel.tsx`, `src/auth-shell.tsx`

**Interfaces:**
- `GET /api/manifesto?empresa=<slug>` (público, `getManifesto`): `{ name, short_name, start_url: "/painel", scope: "/painel", display: "standalone", background_color: marca.corFundo, theme_color: marca.corPrimaria, icons: [...] }` com os ícones padrão do repositório; `Content-Type: application/manifest+json`; empresa inexistente ou suspensa → `404`. Não devolve nada além de nome e cores.
- O app, ao montar, aponta `<link rel="manifest">` para esse endereço e ajusta `<meta name="theme-color">`; ao desmontar, restaura.
- `spa.html` deixa de trazer o manifesto do site.

- [ ] **Step 1: Teste que falha** (`manifesto-api.test.ts`): empresa `pyx` → 200 com nome, cores e `scope: "/painel"`; empresa inexistente → 404; suspensa → 404; a resposta não contém `configuracoes`, `plano` nem `id`.
- [ ] **Step 2:** rodar e ver falhar; implementar a rota, o OpenAPI e a ligação no app.
- [ ] **Step 3: Limpeza.** Apagar os quatro arquivos antigos; `grep -rn "stage" artifacts/pyx-energia/src` não encontra uso no app (o campo sai do contrato na 1D); nenhum `fetch(` solto em `src/app`.
- [ ] **Step 4: Roteiro** `docs/roteiros/fase-1.md`: como carregar os dados de exemplo e o que abrir e conferir como administrador, vendedor e super administrador, tela por tela, em linguagem do dono do negócio.
- [ ] **Step 5: Conferência final.** Rodar o roteiro inteiro na largura de celular com as capturas de todas as telas, nos perfis administrador e vendedor e na empresa "Demonstração"; conferir que nenhuma página tem rolagem horizontal e que todo botão principal tem pelo menos 44 px de altura (medido pelo roteiro); tamanho do arquivo principal do site dentro do limite.
- [ ] **Step 6: Desenho.** Seção 7 com as decisões deste plano e as que surgirem; seção 10 com o que foi resolvido e o que fica para a 1D.
- [ ] **Step 7:** `pnpm run typecheck && pnpm test` e build. **Commit** — "Marca na tela inicial do celular, remoção do painel antigo e roteiro da fase 1".
