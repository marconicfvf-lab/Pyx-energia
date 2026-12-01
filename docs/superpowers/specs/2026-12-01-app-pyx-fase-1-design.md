# App PYX — Fase 1 (Base): desenho

Data: 01/12/2026. Especificação de origem: `SPEC-app-pyx.md` (seções 3, 4.1, 6, 8, 9 e 12).
Este documento descreve o que a fase 1 entrega e como. O plano de execução, passo a passo, vem depois da aprovação deste desenho.

## 1. Intenção

A PYX já tem no ar um site, um painel com login, leads, conversas do WhatsApp, o robô Sofia e campanhas. Esse painel serve a uma empresa só, não tem perfis de acesso e deixa qualquer pessoa logada ver tudo.

A fase 1 transforma esse painel na base do App PYX:

- várias empresas no mesmo sistema, cada uma isolada das outras;
- perfis de acesso (administrador, vendedor, gerador, cliente, super administrador);
- cadastros de geradores, usinas, clientes e unidades consumidoras;
- CRM com o funil único da especificação;
- trilha de auditoria.

Tudo o que as fases seguintes constroem (proposta, adesão, cobrança, comissões, usinas) se apoia nesses cadastros e nesse controle de acesso. Por isso a fase 1 não tem nenhuma regra de cálculo: ela prepara o terreno.

O acesso será majoritariamente pelo celular. Cada tela é desenhada e conferida primeiro na largura de celular.

## 2. O que entra, o que não entra, o que seria um fracasso

**Entra**

1. Empresas, usuários, vínculo usuário × empresa × perfil, planos e limites.
2. Isolamento por empresa e por perfil garantido por regras no banco de dados.
3. Entrada só por convite; quem não tem vínculo com uma empresa não vê nada.
4. Cadastros: geradores, usinas, distribuidoras, entidades faturadoras, clientes, unidades consumidoras.
5. CRM: funil de 6 etapas, origem, responsável, próxima ação com data, histórico, motivo de perda, lead parado no topo.
6. Auditoria de quem fez o quê e quando.
7. Painel do super administrador: criar, suspender e reativar empresas; planos; números de uso.
8. Marca por empresa (nome, logo, cores) e app instalável na tela inicial do celular.
9. Migração do que está no ar para o novo formato, sem perder dados.
10. Testes automatizados, dados de exemplo e roteiro de conferência.

**Não entra (fases seguintes)**

- Leitura de fatura, cálculo e PDF de proposta, aprovação (fase 2).
- Documentos, assinatura digital, Drive, envio ao gerador (fase 3).
- Mudanças no robô e no atendimento do WhatsApp além do necessário para ele continuar funcionando (fase 4).
- Cobrança, repasse, comissões, cashback, rateio, relatórios, portal do cliente, painel do gerador (fases 5 a 8).
- Telas para os perfis gerador e cliente. Os perfis existem nos dados e nas regras, mas sem telas ainda.
- Domínio próprio por empresa funcionando. O campo existe; o roteamento por domínio vem depois.
- Cobrança automática da assinatura do sistema e preço dos planos (decisão em aberto na especificação).
- Notificações no celular. Nada na fase 1 pode impedir que venham depois.

**Seria um fracasso, mesmo funcionando**

- Uma empresa conseguir ver qualquer dado de outra, em lista, busca, arquivo ou contagem.
- Um vendedor ver leads ou clientes de outro vendedor, ou a margem de um gerador.
- O robô do WhatsApp, o site ou as campanhas pararem ou perderem mensagens durante a migração.
- Alguma coisa da PYX (nome, cores, geradores, percentuais, estados) ficar fixa no código das partes novas.
- Telas que só funcionam bem no computador.

## 3. Restrições

- O site, o painel, o robô e as campanhas estão em produção em `pyxenergia.com`, publicados pela Vercel a partir do `main`. O banco de produção só é alterado com autorização explícita do dono do projeto, com cópia de segurança antes.
- Nunca colocar chaves, senhas ou tokens no código. Variáveis de ambiente e `.env.example` sem valores.
- Percentuais, prazos e pisos são dados (tabelas), nunca constantes nas partes novas.
- Dados pessoais: na dúvida, restringir.
- Interface em português do Brasil.
- Integrações externas atrás de uma camada própria (adaptador).

## 4. Caminhos considerados

**A. Evoluir o que já roda (escolhido).** Mesmo repositório, mesma API (Node/Express), mesmo Postgres com Drizzle, login pelo Clerk, publicação na Vercel. As empresas, os perfis e as regras de acesso ficam no nosso banco. O Clerk só responde "quem é esta pessoa".
- A favor: aproveita leads, conversas, robô e campanhas; as regras ficam no banco, como a especificação pede; não prende o sistema a um fornecedor.
- Contra: convites e vínculos são código nosso; o código atual precisa ser adaptado para trabalhar com empresa.

**B. Usar as "Organizações" do Clerk para empresas e perfis.**
- A favor: convites e troca de empresa quase prontos.
- Contra: perfis e vínculos ficariam fora do banco, então as regras de acesso não poderiam ser garantidas nele; custo por organização e por usuário cresce com vendedores, geradores e clientes; preso ao fornecedor.

**C. Recomeçar sobre outra base (por exemplo Supabase), em outro repositório.**
- A favor: começa limpo, com isolamento por linha nativo.
- Contra: reescreve login, API e acesso a dados; duplica ou abandona o robô e as campanhas; exige migrar os dados entre dois sistemas.

O dono do projeto deixou a escolha de tecnologia com o Claude ("a que for melhor"). Escolhido o caminho A: é o único que não joga fora o que já funciona e que mantém as regras de acesso dentro do banco.

**Hospedagem do banco: Supabase.** O dono autorizou ligar o projeto ao Supabase da PYX. O Supabase entra como hospedagem do Postgres e, a partir da fase 3, como armazenamento de arquivos com links que expiram. Ele não substitui a API nem o login: o app continua falando com o banco pela própria API, e o Clerk continua cuidando do login. Assim o sistema segue sendo Postgres comum e pode mudar de hospedagem sem reescrever nada.

- Um projeto Supabase só para o App PYX, separado de qualquer outro projeto da conta.
- Homologação em um segundo projeto (ou ramificação), nunca no banco de produção.
- A API de dados automática do Supabase fica desligada para as tabelas do app (ou as tabelas ficam fora do esquema exposto). As chaves públicas do Supabase não vão para o site nem para o app.
- O Google Drive continua com o papel que a especificação dá a ele: a pasta de documentos de cada cliente, na fase 3. Não guarda código nem dados do sistema.

## 5. Decisões do dono do projeto

- Continuar neste repositório (sem outro repositório, sem Google Drive para o código).
- Tecnologia e hospedagem: a critério do Claude.
- Funil: adotar as 6 etapas da especificação, com a conversão da seção 6.5.
- Administradores: por enquanto só o dono. Ele é o primeiro administrador da PYX e o super administrador.
- Sergipe não é atendido (já removido do site e do robô).
- Pode ligar o app ao Supabase ou ao Google Drive da PYX, o que for melhor, buscando não ter retrabalho.
- Os dados do dono podem ser usados quando necessário (por exemplo, o e-mail dele como primeiro administrador). Nenhum dado pessoal vai para o repositório.
- Acesso majoritariamente pelo celular.
- Endereço do app no futuro (domínio novo ou aba no site): a critério do Claude.

## 6. Desenho

### 6.1 Onde o app mora

- Agora: `pyxenergia.com/painel`, como hoje. As rotas do app ficam todas sob `/painel/...`, inclusive a tela de entrar, para o app instalado no celular não sair do próprio espaço.
- Depois (escolha do Claude): um endereço próprio, `app.pyxenergia.com`. É o mesmo mecanismo que as outras empresas vão usar para ter domínio próprio. Nada no código novo pode depender do endereço atual; a empresa ativa vem do vínculo do usuário hoje e poderá vir do domínio depois.
- O código do app fica no mesmo projeto do site (`artifacts/pyx-energia`), em pasta própria (`src/app/`), carregado só quando a pessoa entra em `/painel`. As páginas públicas não importam nada do app e continuam leves.

### 6.2 Empresas, usuários e perfis

- **Empresa:** nome, identificador curto, situação (ativa, suspensa), plano, vencimento da assinatura, marca e configurações.
- **Usuário:** uma pessoa com login no Clerk. Guarda o identificador do Clerk, e-mail, nome e se é super administrador.
- **Membro:** vínculo de um usuário com uma empresa, com um perfil (administrador, vendedor, gerador, cliente). Um usuário pode ser membro de várias empresas, com perfil diferente em cada uma.
- **Super administrador:** só da PYX. Cria, suspende e reativa empresas, define planos e vê números de uso (quantidade de usuários, clientes e leads). Não lê dados de negócio de empresas das quais não é membro. O mecanismo de "autorização registrada" para olhar dados de outra empresa fica para quando houver uma segunda empresa real.
- **Entrada:**
  - O primeiro acesso de um e-mail listado na variável de ambiente `SUPER_ADMIN_EMAILS` cria o super administrador e o torna administrador da empresa PYX. É a única forma de alguém entrar sem convite.
  - Os demais entram por convite: o administrador informa e-mail e perfil; o sistema cria o convite (uso único, validade configurável, 7 dias por padrão) e pede ao Clerk para enviar o e-mail. O administrador também pode copiar o link e mandar pelo WhatsApp.
  - No primeiro acesso, o e-mail verificado da pessoa é comparado com os convites pendentes e o vínculo é criado.
  - Quem está logado mas não tem vínculo ativo recebe "sem acesso" em todas as rotas de dados. Isso fecha a brecha atual independentemente da configuração do Clerk.
  - Não existe mais link público de "criar conta".
- **Empresa suspensa** pelo super administrador: ninguém da empresa acessa. **Assinatura vencida:** bloqueio suave, a empresa continua lendo os dados, mas não grava, e vê um aviso. A PYX usa um plano interno sem vencimento.
- **Planos:** nome e limites de usuários, clientes e mensagens por mês (vazio = sem limite). Na fase 1 valem os limites de usuários (ao convidar) e de clientes (ao cadastrar). O de mensagens passa a valer na fase 4. Preço não entra agora.

### 6.3 Quem vê o quê na fase 1

| Dado | Administrador | Vendedor | Gerador | Cliente |
|---|---|---|---|---|
| Leads, histórico, tarefas, documentos do lead | tudo da empresa | só os leads em que é responsável | nada | nada |
| Conversas e mensagens | tudo da empresa | só as dos seus leads | nada | nada |
| Campanhas, contatos de campanha, descadastros | tudo | nada | nada | nada |
| Clientes e unidades consumidoras | tudo | só a própria carteira | nada | nada |
| Geradores e usinas (incluindo margem e piso) | tudo | nada | nada | nada |
| Distribuidoras (catálogo) | leitura | leitura | nada | nada |
| Entidades faturadoras, configurações, marca | tudo | só nome e marca da empresa | só nome e marca | só nome e marca |
| Membros e convites | tudo | nada | nada | nada |
| Auditoria | leitura | nada | nada | nada |

- Lead que chega pelo site, pelo robô ou por campanha nasce sem responsável e só o administrador vê, até atribuir a alguém.
- Lead criado por um vendedor nasce com ele como responsável.

O que o vendedor pode **alterar** (a especificação diz que ele "cadastra lead, envia conta de luz, acompanha etapa"):

- Pode: cadastrar lead; corrigir os dados de contato dos seus leads; anexar conta de luz e documentos; registrar notas e tarefas nos seus leads.
- Não pode: mudar etapa, marcar como perdido, trocar o responsável, converter em cliente, excluir, alterar clientes ou unidades (a carteira de clientes é só leitura para ele), nem enviar mensagens pelo número da empresa.
- Tudo isso continua com o administrador. Abrir mais permissões ao vendedor depois é uma mudança de regra pequena; o contrário (fechar depois de aberto) é mais arriscado, porque as fases 5 e 6 cobram e pagam comissão sobre esses dados.

Mesmo telefone ou CPF/CNPJ já cadastrado na empresa:

- Telefone do lead e CPF/CNPJ do cliente continuam únicos por empresa (o robô localiza o lead pelo telefone).
- Se um vendedor tentar cadastrar um contato que já existe e não é dele, o sistema não cria duplicata nem entrega o lead a ele. Responde apenas "este contato já está em atendimento na empresa" e abre um aviso para o administrador decidir a quem atribuir.
- Gerador e cliente não veem nada de negócio na fase 1 ("na dúvida, restrinja"). As regras deles entram com as telas deles, nas fases 7 e 8.

### 6.4 Isolamento no banco

A regra de acesso vale no banco, não só na API ou na tela.

- Toda tabela de negócio tem `empresa_id`, inclusive as filhas (histórico, tarefas, mensagens, documentos, contatos). Uma linha filha não pode apontar para um pai de outra empresa; isso é garantido pelo próprio banco (chave composta ou equivalente).
- Todas têm segurança por linha ligada e forçada. As políticas comparam `empresa_id` e o perfil com valores que a API define no começo de cada requisição, dentro de uma transação: empresa ativa, membro, perfil.
- A API executa as consultas de negócio com um papel de banco sem privilégio de ignorar as políticas. O papel é assumido dentro da transação. Assim o isolamento vale mesmo que o usuário de conexão do provedor tenha privilégios altos.
- Sem contexto definido, nenhuma linha de negócio aparece.
- O pacote de banco deixa de exportar um acesso "solto". Só existem três portas: (1) contexto de usuário (empresa + membro + perfil); (2) contexto de sistema de uma empresa, para robô, webhooks, formulário do site e campanhas; (3) plataforma, restrita a identidade (usuários, vínculos, convites), empresas, planos e contagens de uso. Código que tente consultar fora dessas portas não compila.
- Catálogos que não são dados de negócio (distribuidoras) não têm `empresa_id` e são só leitura para as empresas.
- Índices únicos passam a valer por empresa (telefone do lead, conversa por canal e contato, descadastro por telefone, CPF/CNPJ do cliente, número da unidade consumidora por distribuidora).

De qual empresa é uma requisição sem usuário logado:

- Formulário e chat do site, webhook do WhatsApp: hoje existe um site e um número, ambos da PYX. A empresa é resolvida por uma função única ("empresa deste canal"), que hoje devolve a empresa padrão configurada por variável de ambiente. Quando houver integrações por empresa, só essa função muda.
- Campanhas agendadas: o disparo percorre as empresas ativas, uma de cada vez, cada uma no seu contexto.

### 6.5 CRM e funil

Etapas: **Novo lead → Fatura recebida → Proposta enviada → Assinatura → Cliente ativo**, e **Perdido** (com motivo).

Conversão das etapas atuais:

| Hoje | Passa a ser |
|---|---|
| Novo, Qualificação | Novo lead |
| Fatura | Fatura recebida |
| Proposta | Proposta enviada |
| Documentos, Assinatura, Ativação | Assinatura |
| Ganho | Cliente ativo |
| Perdido | Perdido |

O robô continua avançando as etapas sozinho, com a mesma conversão (onde ele marcava "qualificação", o lead fica em "Novo lead").

Cada lead tem:

- **Origem:** lista configurável por empresa. Padrão da PYX: anúncio, site, vendedor, indicação, WhatsApp, campanha. Os valores atuais são convertidos e o valor original é preservado como detalhe. Regra de conversão, que vale também para os leads novos: lead que traz identificador de clique de anúncio (por exemplo `gclid`, `fbclid`) ou campanha paga nos parâmetros de origem → anúncio; demais leads do simulador e do chat do site → site; indicação → indicação; conversa iniciada direto no WhatsApp → WhatsApp; contato vindo de campanha de disparo → campanha; lead cadastrado por vendedor → vendedor.
- **Responsável:** um membro da empresa, ou ninguém.
- **Próxima ação com data:** a tarefa em aberto mais próxima do lead (o modelo de tarefas atual é mantido).
- **Histórico:** notas, ligações, mensagens, mudanças de etapa e de responsável.
- **Motivo de perda:** obrigatório ao marcar como perdido; lista configurável por empresa, com observação livre.
- **Parado:** o lead guarda a data da última movimentação (mudança de etapa, nota, mensagem recebida ou enviada, tarefa concluída). Lead em etapa aberta sem movimentação há N dias (configurável por empresa, 3 por padrão) aparece no topo das listas, com a marca "parado há N dias".

Lead e cliente:

- A partir de "Proposta enviada", o lead pode ser convertido em cliente; os dados do lead preenchem o cadastro. O cliente nasce "em adesão".
- Mover o lead para "Cliente ativo" exige cliente vinculado e marca o cliente como ativo.

### 6.6 Cadastros

- **Distribuidoras** (catálogo): nome e UF. Carga inicial com as distribuidoras dos estados atendidos. Usinas e unidades consumidoras apontam para o catálogo, para a proposta (fase 2) conseguir casar usina e cliente pela distribuidora sem depender de texto digitado.
- **Geradores:** nome, CNPJ, contato, situação, margem padrão e piso de spread padrão.
- **Usinas:** gerador, nome, distribuidora, UF, capacidade, geração prevista por mês, energia ainda livre por mês, modalidade (GD I por padrão, GD II como exceção), margem máxima e piso de spread (vazios = herdam do gerador), situação. O banco recusa piso negativo, margem acima de 100 e piso maior que a margem.
- **Entidades faturadoras:** nome, tipo (PYX ou cooperativa), CNPJ. A PYX começa com uma: a própria PYX.
- **Clientes:** pessoa física ou jurídica, nome ou razão social, CPF/CNPJ, e-mail, telefone, vendedor responsável, entidade faturadora, lead de origem, situação (em adesão, ativo, inativo), registro de consentimento (trazido do lead).
- **Unidades consumidoras:** cliente, número da unidade, distribuidora, UF, cidade, endereço, classe, subgrupo, titular da conta (nome e documento, que podem diferir do cliente), situação.
- **Configurações da empresa:** estados atendidos, dias para lead parado, origens de lead, motivos de perda, validade do convite.

Nomes das tabelas: as novas usam os nomes da seção 6 da especificação (`empresas`, `usuarios`, `membros`, `geradores`, `usinas`, `clientes`, `unidades_consumidoras`, `entidades_faturadoras`, `auditoria`...). As que já existem em produção (`leads`, `activities`, `follow_up_tasks`, `conversations`, `messages`, `lead_documents`, `campaigns`, `contacts`, `opt_outs`) não são renomeadas nesta fase, para não arriscar o que está no ar.

### 6.7 Auditoria

- Tabela só de inclusão: nem a API consegue alterar ou apagar um registro.
- Cada registro: empresa, quem (membro ou "sistema"), perfil, ação, o que foi afetado, valores antes e depois, quando.
- É gravada na mesma transação da alteração: se a alteração falha, o registro não existe; se o registro falha, a alteração não acontece.
- Dados pessoais (nome, documento, telefone, e-mail, endereço) não são copiados para a auditoria: para esses campos o registro guarda só "alterado", sem os valores. Assim a trilha pode ser permanente sem impedir a exclusão de dados pedida pela LGPD.
- Excluir um lead ou um cliente apaga de verdade o registro e o que depende dele (histórico, tarefas, documentos, mensagens). A auditoria fica com "lead nº X excluído por fulano em tal data", sem dados pessoais. Só o administrador exclui, com confirmação. Cliente com histórico financeiro (a partir da fase 5) será anonimizado em vez de apagado; isso é decidido naquela fase.
- Na fase 1 registra: criação de vínculos e convites; mudança de perfil; criação e alteração de geradores e usinas (margem e piso em destaque); mudança de etapa e de responsável de lead; criação, alteração e exclusão de clientes e leads; alterações de configuração e marca; ações do super administrador.

### 6.8 API

- Continua o fluxo atual: a especificação OpenAPI (`lib/api-spec`) gera os validadores e os ganchos do front.
- Toda rota de dados passa por um único ponto que identifica o usuário, confere o vínculo com a empresa ativa (informada pelo front em um cabeçalho), abre a transação com o contexto e entrega às rotas somente o acesso já contextualizado.
- As rotas atuais (`/leads`, `/conversations`, `/campaigns`...) são adaptadas a esse ponto único. As novas seguem os nomes da especificação.
- As regras de negócio ficam em funções sem dependência de tela nem de transporte, para a versão das lojas reaproveitar.

### 6.9 Telas

Navegação: no celular, barra inferior com Leads, Clientes, Conversas e Mais. No computador, menu lateral como na maquete.

1. **Entrar** e **Sem acesso**.
2. **Leads:** no celular, as etapas viram abas roláveis com contagem e a lista mostra cartões; no computador, quadro com as 6 colunas. Busca, filtro por responsável e origem, parados no topo. No alto, um resumo curto com os números que o painel atual já mostra, limitados ao que o perfil enxerga (o vendedor vê os números da própria carteira). O "Painel" da maquete, com spread, geração e atraso, depende das fases 5 e 7 e não entra agora.
3. **Lead:** dados, etapa, responsável, próxima ação, histórico, conversa espelhada, documentos, converter em cliente, marcar como perdido.
4. **Clientes:** lista e ficha, com unidades consumidoras.
5. **Geradores e usinas** (administrador).
6. **Conversas** e **Campanhas:** as telas atuais, dentro da nova navegação, funcionando como hoje.
7. **Equipe** (administrador): membros e convites.
8. **Empresa** (administrador): dados, marca, entidades faturadoras, configurações.
9. **Auditoria** (administrador).
10. **Plataforma** (super administrador): empresas, planos, uso.

Visual: o da maquete (fundo claro, verde escuro, destaque âmbar, títulos em Space Grotesk e texto em Inter). Essas cores e o nome são a marca da empresa PYX, lidas da configuração; não ficam fixas nos componentes. Alvos de toque com pelo menos 44 px.

### 6.10 Marca e instalação no celular

- Por empresa: nome de exibição, logo, cores, e-mail de envio, domínio próprio (campo reservado) e a opção "feito com PYX" no rodapé.
- O app tem um manifesto próprio, separado do manifesto do site, servido pela API com nome, cores e ícone da empresa, restrito a `/painel`. Com isso o app pode ser adicionado à tela inicial com o nome da empresa.
- Sem funcionamento offline nesta fase.

### 6.11 Migração do que está no ar

O banco hoje é atualizado por "empurrão" direto do esquema, sem histórico. A fase 1 passa a usar migrações versionadas no repositório, começando por uma migração-base igual ao esquema atual de produção.

A mudança é feita em três tempos, para o sistema atual nunca quebrar:

1. **Expandir:** criar as tabelas novas; criar a empresa PYX, o plano interno e a entidade faturadora PYX; acrescentar `empresa_id` nas tabelas atuais já preenchido com a PYX e com valor padrão; acrescentar a nova coluna de etapa ao lado da antiga, preenchida pela conversão. O código antigo continua funcionando sobre esse banco.
2. **Publicar** o código novo, que lê e grava no formato novo.
3. **Contrair:** ligar e forçar a segurança por linha, remover os valores padrão provisórios, trocar os índices únicos para "por empresa" e remover a coluna antiga de etapa.

Voltar atrás entre os tempos 1 e 2 é só publicar de novo a versão anterior.

Proteções:

- A API confere, ao iniciar, se o banco está na versão de esquema que o código espera. Se não estiver, responde "indisponível" em tudo e não lê nem grava. Isso impede que uma prévia do branch rode código novo sobre o banco de produção ainda não migrado.
- O gancho do Replit que empurra o esquema a cada merge (`scripts/post-merge.sh`, `pnpm --filter db push`) é removido nesta fase, e o `DEPLOY.md` passa a descrever as migrações versionadas. Com o esquema novo, um empurrão automático alteraria o banco de produção sem controle.
- As migrações de produção são executadas à mão, pelo Claude ou pelo dono, uma etapa de cada vez, só depois do aval do dono para aquela etapa. Não há migração automática no deploy.

Antes de tocar em produção: cópia de segurança, e a migração rodada com sucesso em uma cópia dos dados reais ou, no mínimo, em um banco com o esquema atual e dados representativos (isso é um teste automatizado da fase).

### 6.12 Testes

- Servidor testado contra um Postgres de verdade (as regras de acesso vivem no banco, então simular o banco não prova nada).
- O que precisa de teste:
  - isolamento: para cada tabela de negócio, a empresa A não lê, altera nem apaga linhas da empresa B; um teste genérico falha se surgir tabela com `empresa_id` sem política;
  - sem contexto, nenhuma linha aparece;
  - perfis: vendedor só vê a própria carteira e não lê geradores nem usinas; gerador e cliente não leem nada de negócio;
  - entrada: primeiro acesso do super administrador; convite aceito cria vínculo; convite vencido ou usado não; usuário sem vínculo recebe "sem acesso";
  - limites do plano, empresa suspensa e bloqueio suave;
  - funil: transições, motivo obrigatório na perda, exigência de cliente para "Cliente ativo", ordenação dos parados;
  - conversão das etapas e dos dados atuais pela migração;
  - auditoria gravada junto com cada alteração auditada e impossível de alterar;
  - validações de usina (margem e piso).
- Antes de adaptar o robô, as campanhas e a captura de leads do site ao novo acesso a dados, o comportamento atual deles é fixado em testes (hoje não têm nenhum).
- Uma verificação automática no GitHub roda checagem de tipos e testes a cada envio.
- As telas são conferidas em navegador, primeiro na largura de celular.

### 6.13 Dados de exemplo e roteiro

- Um comando carrega dados fictícios em banco de desenvolvimento ou de homologação, nunca em produção: a empresa PYX com os geradores Conecta (margem 30, piso 3), Joa (30, 3) e Altis (40, 5), usinas, dois vendedores, leads em todas as etapas (alguns parados) e clientes com unidades; e uma segunda empresa de demonstração, com dados próprios, para mostrar o isolamento.
- Um roteiro curto, em `docs/roteiros/fase-1.md`, diz o que abrir e o que conferir em cada perfil.

## 7. Escolhas do Claude que o dono pode rever

1. Endereço: fica em `/painel` agora; `app.pyxenergia.com` depois.
2. Integrações por empresa: na fase 1 só existe o ponto único "empresa deste canal" e a camada de adaptador; as credenciais continuam nas variáveis de ambiente da PYX. O cofre de credenciais por empresa entra na fase 4, com o WhatsApp. A especificação lista isso entre os itens "desde a fase 1"; a proposta é adiar só o cofre, porque hoje há uma única empresa e mexer nas credenciais do robô em produção agora traz risco sem benefício.
3. Tabelas atuais mantêm os nomes em inglês; as novas seguem a especificação.
4. Origem do lead com seis opções em vez das quatro citadas na especificação (acrescenta WhatsApp e campanha, que já existem nos dados).
5. Gerador e cliente sem nenhum acesso a dados até as fases deles.
6. Assinatura vencida = só leitura; empresa suspensa = sem acesso.
7. Lead sem responsável visível apenas ao administrador.
8. Vendedor cadastra e acompanha, mas não muda etapa, não converte em cliente e não exclui (seção 6.3).
9. Contato repetido: sem duplicata e sem entregar o lead ao vendedor; o administrador decide.
10. Auditoria sem valores de dados pessoais; exclusão de lead e de cliente apaga de verdade.
11. Lead com identificador de clique de anúncio conta como origem "anúncio".
12. Sem tela de "Painel" geral nesta fase; só um resumo no alto de Leads.

## 8. O que o dono do projeto precisa fazer ou informar

Nada disto impede começar a construir; tudo é necessário antes de publicar.

1. Dizer onde está hospedado o banco de produção hoje. Se não for o Supabase, a mudança dos dados para lá é um passo próprio, feito com cópia de segurança e com o aval do dono, na hora de publicar a fase 1.
   Para montar a migração-base, o Claude precisa de uma cópia só da estrutura do banco de produção (sem dados) e da lista de valores distintos de origem e de etapa dos leads.
2. Autorizar a criação do projeto Supabase de homologação quando houver o que conferir (o Claude cria pelo conector, sem tocar nos outros projetos da conta). A prévia da Vercel usa hoje as mesmas chaves de WhatsApp e de login da produção; a fase 1 precisa ser conferida sem risco para os dados reais.
3. Dizer se o projeto no Replit ainda existe e ainda está ligado ao banco de produção. Se estiver, ele empurra o esquema a cada merge e precisa ser desligado antes de a fase 1 entrar no `main`.
4. No painel do Clerk, restringir a criação de contas a convidados.
5. Na Vercel, criar a variável `SUPER_ADMIN_EMAILS` com o próprio e-mail.

## 9. Fica a cargo de quem constrói

- Forma exata das políticas, do papel de banco e do contexto de plataforma, desde que os testes de isolamento passem.
- Ferramenta de testes do servidor e como o Postgres de teste sobe localmente e no GitHub.
- Onde guardar o logo da empresa enquanto não há armazenamento de arquivos (fase 3).
- Colunas, índices e nomes de rota não citados aqui.
- Detalhes do fluxo de convite com o Clerk, conferidos na documentação atual dele.
- Componentes e disposição fina das telas, seguindo a maquete e a regra do celular primeiro.

## 10. Pendências anotadas para outras fases

- Fase 2: hoje o robô oferece até 40% na Altis; pela especificação, margem de 40 menos piso de 5 dá no máximo 35%. Precisa de decisão antes do cálculo da proposta.
- Fase 2: vendedores precisarão ver a energia disponível por usina sem ver a margem.
- Fase 3: links de arquivo com expiração quando os documentos saírem do banco para o armazenamento.
- Fase 4: cofre de credenciais por empresa e limite de mensagens do plano.
