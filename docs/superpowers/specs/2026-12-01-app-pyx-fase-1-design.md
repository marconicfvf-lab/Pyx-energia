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
  - O acesso de um e-mail verificado que consta na variável de ambiente `SUPER_ADMIN_EMAILS` cria o super administrador e o torna administrador da empresa padrão (a de identificador igual a `EMPRESA_PADRAO_SLUG`; sem a variável, a única empresa existente). É a única forma de alguém entrar sem convite. A lista é a fonte da verdade: quem sai dela perde o poder de super administrador no acesso seguinte, mantendo o vínculo com a empresa.
  - Os demais entram por convite: o administrador informa e-mail e perfil; o sistema cria o convite (uso único, validade configurável, 7 dias por padrão) e pede ao Clerk para enviar o e-mail. O link do convite é o que o Clerk devolve, e o administrador pode copiá-lo e mandar pelo WhatsApp.
  - No acesso, o e-mail verificado da pessoa é comparado com os convites pendentes e o vínculo é criado. Só e-mail verificado no Clerk aceita convite ou vira super administrador.
  - Convite só cria vínculo novo. Não é possível convidar quem já é membro da empresa, e um convite nunca reativa nem muda o perfil de um vínculo existente. Trazer de volta um membro desativado é ato explícito do administrador, e respeita o limite de usuários do plano.
  - Desativar um membro revoga os convites pendentes que ele criou.
  - Uma empresa não fica sem administrador: o sistema recusa desativar ou rebaixar o último administrador ativo.
  - Quem está logado mas não tem vínculo ativo recebe "sem acesso" em todas as rotas de dados. Isso fecha a brecha atual independentemente da configuração do Clerk.
  - Não existe mais link público de "criar conta".
- **Empresa suspensa** pelo super administrador: ninguém da empresa acessa. **Assinatura vencida:** bloqueio suave, a empresa continua lendo os dados, mas não grava, e vê um aviso. Com a assinatura vencida também param as mensagens automáticas (campanhas e robô; item 69 da seção 7). A PYX usa um plano interno sem vencimento.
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
- Todas têm segurança por linha ligada. Ela passa a ser também forçada na contração (seção 6.11), quando o código antigo já não roda. As políticas comparam `empresa_id` e o perfil com valores que a API define no começo de cada requisição, dentro de uma transação: empresa ativa, usuário, membro, perfil.
- Vínculos de usuário com empresa só nascem pela porta de plataforma, no aceite de convite. Pela porta de usuário o administrador apenas altera perfil e situação de quem já é membro. Isso impede que um administrador se ligue a um usuário de outra empresa para ler os dados dele.
- A API executa as consultas de negócio com um papel de banco sem privilégio de ignorar as políticas. O papel é assumido dentro da transação. Assim o isolamento vale mesmo que o usuário de conexão do provedor tenha privilégios altos.
- Sem contexto definido, nenhuma linha de negócio aparece.
- O pacote de banco deixa de exportar um acesso "solto". Só existem três portas: (1) contexto de usuário (empresa + membro + perfil); (2) contexto de sistema de uma empresa, para robô, webhooks, formulário do site e campanhas; (3) plataforma, restrita a identidade (usuários, vínculos, convites), empresas, planos e contagens de uso. Código que tente consultar fora dessas portas não compila.
- Catálogos que não são dados de negócio (distribuidoras) não têm `empresa_id` e são só leitura para as empresas.
- Índices únicos passam a valer por empresa (telefone do lead, conversa por canal e contato, descadastro por telefone, CPF/CNPJ do cliente, número da unidade consumidora por distribuidora).

De qual empresa é uma requisição sem usuário logado:

- Formulário e chat do site, webhook do WhatsApp: hoje existe um site e um número, ambos da PYX. A empresa é resolvida por uma função única ("empresa deste canal"), que devolve a empresa padrão (`EMPRESA_PADRAO_SLUG`; sem a variável, a única empresa existente). Quando houver integrações por empresa, só essa função muda. O chamador não consegue escolher a empresa por cabeçalho nem pelo corpo da requisição.
- WhatsApp enquanto houver um número só: apenas a empresa do canal envia mensagens, dispara campanhas e é processada pelo agendador. As demais recebem "canal não configurado". Sem isso, as respostas dos clientes de outra empresa, inclusive o pedido de descadastro, cairiam na empresa do canal. Cada empresa passa a enviar pelo próprio número na fase 4.
- Criar uma segunda empresa só é permitido depois de `EMPRESA_PADRAO_SLUG` estar definida, para o site, o chat e o robô continuarem sabendo de quem são.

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
- **Usinas:** gerador, nome, distribuidora, UF, capacidade, geração prevista por mês, energia ainda livre por mês, modalidade (GD I por padrão, GD II como exceção), margem máxima e piso de spread (vazios = herdam do gerador), situação. O banco recusa piso negativo, margem acima de 100 e piso maior que a margem. **A margem do gerador é o teto da margem da usina** (02/12/2026, decisão do dono: "limite da Altis até 40, Joa e Conecta 30; o que eu vender por menos que isso é da PYX"): a margem própria de uma usina é igual ou menor que a do gerador, nunca maior, e o banco também recusa baixar a margem do gerador abaixo da margem própria de uma usina dele (migração `0008_teto_da_margem_da_usina`). Usina sem margem própria herda a do gerador e não é afetada.
- **Entidades faturadoras:** nome, tipo (PYX ou cooperativa), CNPJ. A PYX começa com uma: a própria PYX.
- **Clientes:** pessoa física ou jurídica, nome ou razão social, CPF/CNPJ, e-mail, telefone, vendedor responsável, entidade faturadora, lead de origem, situação (em adesão, ativo, inativo), registro de consentimento (trazido do lead).
- **Unidades consumidoras:** cliente, número da unidade, distribuidora, UF, cidade, endereço, classe, subgrupo, titular da conta (nome e documento, que podem diferir do cliente), situação.
- **Configurações da empresa:** estados atendidos, dias para lead parado, origens de lead, motivos de perda, validade do convite.

Nomes das tabelas: as novas usam os nomes da seção 6 da especificação (`empresas`, `usuarios`, `membros`, `geradores`, `usinas`, `clientes`, `unidades_consumidoras`, `entidades_faturadoras`, `auditoria`...). As que já existem em produção (`leads`, `activities`, `follow_up_tasks`, `conversations`, `messages`, `lead_documents`, `campaigns`, `contacts`, `opt_outs`) não são renomeadas nesta fase, para não arriscar o que está no ar.

### 6.7 Auditoria

- Tabela só de inclusão: nem a API consegue alterar ou apagar um registro.
- Cada registro: empresa, quem (membro ou "sistema"), perfil, ação, o que foi afetado, valores antes e depois, quando.
- É gravada na mesma transação da alteração: se a alteração falha, o registro não existe; se o registro falha, a alteração não acontece.
- Dados pessoais não são copiados para a auditoria. A regra é uma lista de permissão: só os campos de uma lista explícita de campos não pessoais (perfil, situação, etapa, plano, limites, marca e configurações da empresa, e semelhantes) têm o valor gravado. Qualquer outro campo aparece apenas como "alterado" ou "informado", sem o valor. Esquecer de listar um campo deixa a trilha menos detalhada, mas nunca grava dado pessoal. Assim a trilha pode ser permanente sem impedir a exclusão de dados pedida pela LGPD. Cada fase acrescenta à lista os campos novos que precisam aparecer com valor (na 1B: margem, piso de spread, responsável).
- O banco confere a autoria: pela porta de usuário, um registro só entra com a empresa, o usuário, o membro e o perfil do próprio contexto. Ninguém registra ação em nome de outro.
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

- A API confere, na primeira requisição de cada instância, se o banco está na versão de esquema que o código espera e se a conexão consegue assumir os papéis de acesso. Se não, responde "indisponível" em tudo (menos na verificação de saúde) e não lê nem grava. Isso impede que uma prévia do branch rode código novo sobre o banco de produção ainda não migrado.
- O webhook do WhatsApp é a exceção na forma de responder: com o token correto ele sempre responde "recebido", mesmo quando não consegue processar, e registra a falha no log. O provedor reenviaria por dias uma mensagem recusada e, enquanto não houver controle de mensagens repetidas (fase 4), o robô responderia mensagens antigas em dobro.
- O executor de migrações recusa rodar se o usuário de banco não for o dono das tabelas. Migrar com outro usuário aparenta funcionar e quebra as gravações depois.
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

Escolhas feitas durante a construção da fase 1A (a fundação), pelos mesmos motivos:

13. Convite só cria vínculo novo; não convida quem já é membro e nunca reativa nem muda perfil (um administrador desativado conseguiria voltar com um convite criado antes para o próprio e-mail).
14. Vínculo só nasce no aceite de convite, nunca por inclusão direta do administrador.
15. A lista `SUPER_ADMIN_EMAILS` vale continuamente: quem sai dela perde o poder no acesso seguinte.
16. O super administrador é administrador da empresa padrão (`EMPRESA_PADRAO_SLUG`), não de uma empresa de nome fixo no código.
17. Auditoria por lista de permissão, e com autoria conferida pelo banco.
18. Só a empresa do canal envia WhatsApp até a fase 4; criar segunda empresa exige `EMPRESA_PADRAO_SLUG`.
19. O webhook do WhatsApp continua respondendo "recebido" em caso de falha, como hoje.
20. O formulário público do site deixa de devolver dados do lead que já existia com aquele telefone. Era um defeito do sistema atual: quem soubesse o telefone recebia anotações, etapa, empresa e cargo.
21. Arquivos enviados por clientes só abrem dentro do painel se forem imagem comum ou PDF; os demais, inclusive SVG, baixam.
22. As telas da fase 1A não foram conferidas em navegador, porque o painel exige chaves do Clerk que não existem no ambiente de construção. A conferência visual fica para a 1C, com o banco de homologação.

Escolhas feitas durante a construção da fase 1B (cadastros e CRM no servidor):

23. Envio de arquivo pelo painel (o vendedor anexar a conta de luz) fica para a fase 2/3, junto com o armazenamento de arquivos. Confirmado pelo dono em 02/12/2026. A regra de acesso já existe no banco; até lá as contas continuam chegando pelo WhatsApp.
24. Catálogo de distribuidoras com as concessionárias do Brasil inteiro (pedido do dono em 02/12/2026): 57 linhas. Os nomes vêm da Wikipédia; as UFs de cada uma precisam ser conferidas com a ANEEL antes de publicar. As cooperativas permissionárias não entram na carga; o super administrador inclui e corrige distribuidoras pela plataforma.
25. Regras do funil, confirmadas pelo dono: o administrador move o lead para qualquer etapa, inclusive para trás; perda exige motivo da lista da empresa; "Cliente ativo" exige cliente cadastrado; o lead vira cliente a partir de "Proposta enviada".
26. O cliente só muda de situação por causa do lead nas transições que envolvem "Cliente ativo": entra → ativo; sai para etapa aberta → em adesão; sai para perdido → inativo; e na saída só se o cliente estiver ativo. Um "inativo" marcado à mão não é desfeito por mudança de etapa.
27. O limite de clientes do plano vale em todos os caminhos que aumentam o número de clientes não inativos: cadastro, conversão do lead, reativação e mudança de etapa para "Cliente ativo".
28. Excluir um lead apaga também as conversas e as mensagens dele, como diz a seção 6.7. O descadastro do telefone e os contatos de campanha ficam.
29. Geradores e usinas só para o administrador; nem o robô lê margem e piso. O robô também não lê clientes. A fase que precisar reabre.
30. Entidade faturadora com tipo "própria" ou "cooperativa" (em vez de "PYX"), uma própria por empresa. A de uma empresa nova nasce na primeira vez que o administrador abre a lista, porque a plataforma não tem acesso a tabelas de negócio.
31. Na conversão, o cliente herda o responsável do lead só se ele ainda for membro ativo (administrador ou vendedor); senão nasce sem responsável.
32. Contato repetido cadastrado por quem não vê o lead: a resposta não traz nenhum dado do lead e um aviso é aberto para o administrador, uma vez só.
33. A etapa nova convive com a antiga até a contração, sincronizadas pelo banco; a origem do lead é classificada pelo banco a partir do valor original; a data da última movimentação é atualizada pelo banco. O vendedor não consegue alterar etapa, responsável, motivo de perda, origem nem a data de movimentação, mesmo gravando direto.
34. O campo antigo de etapa continua no contrato da API até a 1C, só para as telas atuais compilarem. Com ele, a tela atual não marca lead como perdido (o servidor exige o motivo) e "qualificação", "documentos" e "ativação" não mudam nada. Nada disso vai ao ar antes das telas novas.
35. O formulário público do site responde com um formato próprio, que não tem os campos internos do lead.
36. O migrador desiste depois de 5 segundos esperando uma trava do banco (configurável), sem aplicar nada, para não enfileirar o sistema no ar.
37. Os acertos de banco da revisão final entraram numa migração própria (`0007`), sem reescrever as anteriores.

Escolhas feitas durante a construção da fase 1C (telas), registradas ao fim da execução em 02/12/2026:

38. A fase 1 ganhou uma parte 1C (telas, conferidas com dados de exemplo) separada da 1D (publicação).
39. Visual da maquete com disposição pensada para o celular: barra inferior (Leads, Clientes, Conversas, Mais) até 1023 px, menu lateral a partir de 1024 px.
40. A etapa do lead muda por botão: seletor de passos na ficha e botão no cartão da lista (só administrador). Sem arrastar.
41. Entrada do app em `/painel/entrar`; `/sign-in` e `/sign-up` redirecionam; `/painel/criar-conta` fica para o convite.
42. Entrada de desenvolvimento (`Authorization: Bearer dev:<usuario>`), só no servidor de desenvolvimento; não entra no pacote de produção (conferido no build).
43. Dados de exemplo por comando (`semear`), que se recusa sem `PERMITIR_DADOS_DE_EXEMPLO=1` e onde houver lead que não seja de exemplo.
44. Conferência visual por roteiro de capturas (`e2e/`), fora da verificação automática do GitHub; o GitHub confere tipos, lógica, servidor, o build do front e o pacote do site.
45. As cores do app vêm da marca da empresa como variáveis CSS no contêiner `.app`; a cor do texto sobre cada cor da marca é calculada para dar contraste de pelo menos 4,5:1, inclusive os textos "suaves".
46. O arquivo principal do site público não carrega código do app: o cliente gerado é dividido por etiqueta (orval `tags-split`), a operação pública tem etiqueta própria (`publico`), e o comando `conferir-pacote` acusa se uma rota só do app aparecer no pacote do site ou se o arquivo passar do limite. Medida: 496.064 B antes do plano, 480.137 B no fim.
47. Documento do cliente: mascarado na lista para todos; na ficha, inteiro só para o administrador e mascarado para o vendedor. Desde a onda final, o servidor já devolve mascarado ao vendedor (item 61); a tela não mascara de novo um valor que chega mascarado.
48. A lista de clientes traz a quantidade de unidades (`ClienteDaLista.quantidadeDeUnidades`), numa consulta só.
49. `GET /eu` devolve o identificador (`slug`) da empresa ativa.
50. Modelos sugeridos de campanha sem percentual e sem persona fixa (percentuais são configuração, nunca texto no código).
51. Todo botão de gravar passa por uma trava contra envio duplo (`useEnvioUnico`), depois que um duplo toque em "enviar mensagem" mandou a mensagem duas vezes num teste. A trava cobre também o recarregamento depois da gravação (o botão só reabilita no fim). Conferido na onda final com `grep isPending`: nenhuma tela usa mais `isPending` como guarda de envio; sobram só o desenho do botão de enviar mensagem (que tem trava própria) e os botões do cartão de campanha que só abrem a confirmação (a gravação passa pela trava de `Confirmacao`).
52. O selo de avisos no menu não consulta o servidor periodicamente: atualiza ao abrir, ao voltar para a aba e ao resolver um aviso.
53. O disparo, a pausa e a retomada de campanha pedem confirmação dizendo quantos contatos estão na fila.
54. No desenvolvimento, o envio de WhatsApp é sempre o provedor que só registra (`log`), mesmo que o ambiente nomeie outro.
55. Decisão do dono (02/12/2026): a margem própria da usina nunca passa da margem do gerador ("limite da Altis até 40, Joa e Conecta 30; o que eu vender por menos que isso é da PYX"). Migração `0008_teto_da_margem_da_usina` (tarefa 8b).
56. O super administrador sempre alcança a plataforma: com a empresa dele suspensa ou sem vínculo, a tela de bloqueio mostra "Abrir a plataforma" e `/painel/plataforma` abre numa moldura mínima, sem empresa ativa.
57. Decisão do dono (02/12/2026): quadro de leads no computador "do jeito que fique mais fácil e organizado": as seis etapas lado a lado em notebooks comuns (a partir de 1366 px), com cartão compacto; rolagem lateral só abaixo disso.
58. O banco de testes combinado com o dono é o projeto do Supabase que se chamava `betpyx` (esvaziado em 02/12/2026; o dono preferiu manter o nome). Só será usado na 1D, quando houver a cadeia de conexão.
59. Manifesto do app por empresa em `GET /api/manifesto?empresa=<identificador>`, público e só de leitura: devolve apenas o nome de exibição e as cores, que não são segredo (de uma empresa ativa, aparecem para qualquer pessoa que instale o app; a tela de entrar mostra a marca padrão do produto, não a da empresa), e os ícones padrão; nada mais. Empresa inexistente, suspensa, identificador malformado e parâmetro ausente dão o mesmo 404; cache de 5 minutos no navegador e na CDN (`s-maxage`), então a mudança de marca aparece em minutos e a CDN absorve o tráfego anônimo. O app aponta o manifesto quando a sessão está pronta e devolve o que havia ao sair; a página do app não carrega o manifesto do site.
60. O painel antigo (`Dashboard.tsx`, `ConversationsPanel.tsx`, `CampaignsPanel.tsx`, `auth-shell.tsx`) foi removido; o build do front e o `conferir-pacote` passam a rodar na verificação automática do GitHub.

Escolhas da onda final de correções da 1C (revisão final, 02/12/2026):

61. O servidor mascara o CPF/CNPJ do cliente (e o do titular das unidades) para quem não é administrador, em `GET /clientes` e `GET /clientes/{id}`, no mesmo formato da tela (`***.456.789-**`, `**.345.678/0001-**`). Uma função só decide (`documentoParaQuemLe`). A busca do vendedor pelo documento continua: o servidor compara com o valor inteiro e devolve mascarado.
62. Contatos de exemplo e WhatsApp de verdade: não há um ponto único limpo no servidor para recusar o envio por provedor real a um contato de exemplo (`sendWhatsApp` recebe só telefone e texto; são nove chamadas em quatro arquivos, cada uma registrando a falha de um jeito). A regra fica na configuração: na prévia de homologação, `WHATSAPP_PROVIDER` sem valor ou `log`, nunca as chaves de produção com dados de exemplo (roteiro, parte 0, e `DEPLOY.md`). Ver seção 10.
63. Os telefones dos dados de exemplo usam o DDD 20, que não existe no Brasil (a validação do servidor aceita DDD de 11 em diante; a do front confere só o tamanho).
64. Uma segunda aba do navegador acompanha a troca de empresa feita na outra: a sessão ouve a chave da empresa guardada (que mora em `@workspace/api-client-react`, dono do cabeçalho `X-Empresa-Id`) e faz o mesmo recomeço da troca, para a tela mostrar a empresa para a qual os pedidos vão.
65. No celular, com qualquer filtro (busca, responsável, origem), a lista de leads busca todas as etapas e as contagens das abas vêm da lista filtrada; o atalho "Sem responsável" leva à primeira etapa que tem resultado.
66. Quadro de leads no computador: as seis etapas lado a lado a partir de 1366 px de janela (o quadro mede o próprio espaço: 1040 px ou mais), com cartão compacto (nome numa linha, telefone, "Parado" e "Sem responsável", próxima ação numa linha); abaixo disso, rolagem lateral dentro do quadro. Entre 1024 e 1439 px o menu lateral tem 216 px; com mouse, o botão de etapa do cartão compacto aparece ao passar o mouse ou com o foco do teclado.
67. A guarda do `semear` ficou mais larga: além de lead que não é de exemplo, recusa usuário cujo identificador não começa com `dev_`, empresa que não seja `pyx` ou `demonstracao`, gerador ou cliente que não veio do próprio comando e a PYX num plano que não é o inicial (`Interno`) nem o de exemplo. Nada é gravado; rodar de novo sobre um banco já semeado continua valendo.
68. O servidor mascara também o documento do lead para o vendedor (e para qualquer perfil que não seja administrador), pela mesma função do cliente (`documentoParaQuemLe`): `GET /leads`, `GET /leads/{id}` e toda rota que devolve o lead (cadastrar e alterar) o entregam como `***.456.789-**`. O ponto único é a leitura do lead no serviço (`lerLeads`). Na alteração, quando quem não é administrador devolve exatamente a máscara do documento guardado, o campo conta como não enviado e o documento fica; qualquer outro valor segue a validação de sempre. A busca de leads é só por nome e telefone, então não há busca por documento a preservar. A ficha não devolve a máscara: o campo intocado não vai no pedido, e uma máscara mexida pela metade é recusada na tela. A conversão em cliente segue a mesma regra: com o documento do lead mascarado e intocado, o pedido vai sem `cpfCnpj` e o servidor usa o documento guardado no lead.
69. **Decisão do dono (02/12/2026):** com a assinatura vencida a empresa deixa de enviar mensagens automáticas, além de ficar só leitura para as pessoas. À pergunta "quem não paga deve continuar com o robô e as campanhas funcionando?", ele respondeu "Não". Uma função só decide (`empresaPodeEnviarAutomaticamente(empresaId, agora)`, em `empresaDoCanal.ts`): a empresa precisa estar ativa e com a assinatura em dia, e o vencimento é comparado pela mesma função do modo somente leitura (`assinaturaVencida`: vence só depois do instante do vencimento). Ela vale para o passo do agendador de campanhas (os contatos ficam na fila e a campanha continua ativa; renovada a assinatura, o envio retoma sozinho), para o robô do WhatsApp e do chat do site (a mensagem que chega continua gravada e o descadastro por SAIR vale, mas nada é respondido) e para o aviso de conta alta (do robô e do formulário público do site). Mesmo comportamento da empresa suspensa em cada ponto, com uma exceção: o aviso de conta alta do formulário público (`POST /api/leads`) antes não olhava a situação da empresa e uma empresa suspensa continuava mandando; agora ele também para, para a suspensa e para a vencida (o lead e a tarefa "Ligar agora" continuam sendo gravados, só a mensagem não sai; um teste cobre cada caso). O envio manual pelo painel não muda (as pessoas já estão em somente leitura). O plano interno da PYX não tem vencimento e não é afetado.

## 8. O que o dono do projeto precisa fazer ou informar

Nada disto impede começar a construir; tudo é necessário antes de publicar.

1. Dizer onde está hospedado o banco de produção hoje. Se não for o Supabase, a mudança dos dados para lá é um passo próprio, feito com cópia de segurança e com o aval do dono, na hora de publicar a fase 1.
   Para montar a migração-base, o Claude precisa de uma cópia só da estrutura do banco de produção (sem dados) e da lista de valores distintos de origem e de etapa dos leads.
2. Autorizar a criação do projeto Supabase de homologação quando houver o que conferir (o Claude cria pelo conector, sem tocar nos outros projetos da conta). A prévia da Vercel usa hoje as mesmas chaves de WhatsApp e de login da produção; a fase 1 precisa ser conferida sem risco para os dados reais.
3. Dizer se o projeto no Replit ainda existe e ainda está ligado ao banco de produção. Se estiver, ele empurra o esquema a cada merge e precisa ser desligado antes de a fase 1 entrar no `main`.
4. No painel do Clerk, restringir a criação de contas a convidados e exigir e-mail verificado.
5. Na Vercel, criar as variáveis `SUPER_ADMIN_EMAILS` (com o próprio e-mail) e `EMPRESA_PADRAO_SLUG` (com `pyx`). Sem a primeira, ninguém entra no painel.

O passo a passo técnico da publicação está em `DEPLOY.md`, seção "Antes de publicar a fase 1".

## 9. Fica a cargo de quem constrói

- Forma exata das políticas, do papel de banco e do contexto de plataforma, desde que os testes de isolamento passem.
- Ferramenta de testes do servidor e como o Postgres de teste sobe localmente e no GitHub.
- Onde guardar o logo da empresa enquanto não há armazenamento de arquivos (fase 3).
- Colunas, índices e nomes de rota não citados aqui.
- Detalhes do fluxo de convite com o Clerk, conferidos na documentação atual dele.
- Componentes e disposição fina das telas, seguindo a maquete e a regra do celular primeiro.

## 10. Pendências anotadas para outras fases

### Para a 1B (cadastros e CRM)

Feito. Os três acertos herdados da 1A e os cinco pontos desta lista foram resolvidos pelo plano `docs/superpowers/plans/2026-12-01-app-pyx-fase-1b-cadastros-e-crm.md`; as decisões estão nos itens 23 a 37 da seção 7.

### Para a 1C (telas e publicação)

Resolvido na 1C (itens 38 a 60 da seção 7; a onda final de correções, itens 61 a 67):

- Telas do administrador e do vendedor: leads (lista, quadro, filtros, cadastro), ficha do lead, clientes e unidades, geradores e usinas, conversas, campanhas, equipe, empresa (marca, configurações, entidades faturadoras), avisos, auditoria; plataforma para o super administrador.
- Estados de acesso: sem vínculo, empresa suspensa, assinatura vencida (somente leitura), escolha entre empresas, sessão expirada.
- Contrato: documentos do lead (`listLeadDocuments`, `downloadDocument`; os endereços errados do painel antigo deixaram de existir), `ClienteDaLista`, `slug` em `/eu`, manifesto público por empresa.
- Conferência das telas em navegador na largura de celular (390 px), em todos os perfis, sem rolagem horizontal e com botões principais de pelo menos 44 px.
- O painel antigo foi removido.
- Onda final: documento do cliente mascarado pelo servidor para o vendedor; trava de envio único em todo botão de gravar, cobrindo o recarregamento; segunda aba que acompanha a troca de empresa; filtros do celular em todas as etapas; quadro de seis colunas; guarda larga do `semear`; telefones de exemplo com DDD inexistente; número brasileiro com regra única (`0.500` recusado); CPF/CNPJ da busca fora da URL.

Fica para a 1D (publicação) ou depois:

- Login de verdade (Clerk) nunca foi exercitado aqui (sem chaves): entrar, criar conta por convite, sair (volta a `/painel/entrar`), sessão expirada, link real do convite. Conferir numa prévia, junto com adicionar o app à tela inicial do celular (manifesto da empresa).
- Campo de mensagem com o teclado do celular aberto: conferir num aparelho.
- `GET /conversations` sem filtro por lead: a ficha do lead baixa a lista inteira para achar a conversa. Acrescentar `leadId` ao contrato.
- A lista de conversas não tem prévia da última mensagem nem "não lida"; e a conversa não se atualiza sozinha (como no painel antigo).
- Não há campo que diga se a empresa tem canal de WhatsApp; o aviso aparece depois da primeira recusa `canal_nao_configurado`.
- A aba Distribuidoras da plataforma usa a rota de cadastros (precisa de vínculo ativo); uma rota de plataforma para a lista resolveria.
- O servidor permite suspender a empresa padrão (formulário do site e WhatsApp param); a tela só avisa de forma condicional porque o front não sabe qual é a empresa padrão.
- Mensagem de `valores_invalidos` única para margem/piso, teto da usina e energia livre maior que a geração.
- Fase 2: o robô oferece até 40% na Altis; pela especificação, margem 40 menos piso 5 dá no máximo 35%. Continua aguardando decisão do dono.
- Recusa no servidor do envio por provedor real a contato de exemplo (item 62): pede passar a empresa ou o lead a `sendWhatsApp` em todas as chamadas, ou um registro de contatos de exemplo; até lá vale a regra da prévia só com `log`.
- Índice em `unidades_consumidoras (empresa_id, cliente_id)` para a contagem da lista de clientes.
- `GET /clientes?search=` leva o documento digitado na cadeia de consulta (a tela já não o põe na URL do navegador).
- Sem limite de taxa nas rotas públicas (formulário, chat e manifesto).
- `dev-entrada.test.ts` altera o `env` compartilhado sem `try/finally`.
- O teste "sem canal de WhatsApp" do `semear` não confere o canal.
- `sem_acesso` vindo de `exigirSuperAdmin` mostra "sem empresa" (precisa de código próprio no servidor).
- O quadro do computador baixa todos os leads da empresa, sem paginação.
- Os testes do front (`*.test.ts`) ficam fora do `tsc`: falta um tsconfig próprio para testes.
- Mover para `lib/`: máscara de telefone, `clientes/documento`, `mudarUf`, `nomeDaDistribuidora`; a casca ainda importa de `telas/avisos`.
- Rótulos de 12–13 px na barra inferior e no menu; abas sem Home/End e sem `aria-controls`.
- Sem testes de componente React (só lógica pura e capturas).
- Sete funções do esquema `app` (`empresa_id`, `usuario_id`, `membro_id`, `perfil`, `pode_gravar`, `empresa_padrao`, `confere_margem_efetiva`) não fixam `search_path`; o verificador de segurança do Supabase aponta isso como aviso. Fixar numa migração da 1E.
- Homologação montada em 02/12/2026 (banco de teste do Supabase, prévia do branch): o que se aprendeu está em `DEPLOY.md`, seção "Homologação".
- Achados da reconferência da onda final (02/12/2026), todos menores; os defeitos foram corrigidos na tarefa 1 da 1D (a decisão do documento do lead é o item 68 da seção 7) e ficam só os dois que não são defeito:
  - Valor em reais: "0.5" e "0.50" (ponto como decimal, abaixo de 1) passaram a ser recusados com mensagem em português, por coerência com a regra "0.500 não é 500". Escolha, não defeito.
  - O item 62 diz nove chamadas de `sendWhatsApp`; são dez (sete em `services/conversations.ts`), e `sendWhatsAppDocument` (duas chamadas) também escolhe o provedor. A conclusão não muda.

Contração do banco, depois de o código novo estar no ar:

- Remover os índices únicos antigos (telefone do lead, conversa por canal e contato, descadastro por telefone). Enquanto existem, o mesmo telefone não pode estar em duas empresas: na segunda empresa a conversa falha e o lead e o descadastro deixam de ser gravados sem aviso. **Fazer antes de existir uma segunda empresa de verdade.**
- Forçar a segurança por linha. A função que conta o uso por empresa precisa ser refeita antes, senão passa a contar zero.
- Trocar o padrão de `empresa_id` das nove tabelas antigas para só a empresa do contexto (não remover o padrão: o código não informa a empresa ao gravar).
- Impedir que a aplicação escolha o `id` das linhas (hoje uma colisão de `id` revela que a linha existe em outra empresa).
- Remover a coluna antiga de etapa.

Conexão e ambiente:

- A API deve conectar com um usuário de banco próprio, sem privilégios e sem herança, que só consegue assumir os dois papéis de acesso. As migrações usam o dono das tabelas, em outra URL. Hoje, se a conexão é a do dono, uma consulta maliciosa injetada poderia sair do papel restrito.
- Dar a esse usuário leitura da tabela de migrações aplicadas e limites de tempo (consulta, bloqueio, transação parada).
- Migrar por conexão direta, não por pooler de transação.
- Conferir que o esquema de produção é igual à migração-base antes de marcá-la como aplicada; a base foi gerada do código e nunca foi comparada com a produção.
- Se o banco for Supabase: API de dados desligada para estas tabelas.

Vindos da 1B:

- **Bloqueio para a segunda empresa:** enquanto existir o índice único antigo de telefone, um telefone que pertence a lead de outra empresa responde "contato em atendimento" e não pode ser cadastrado, o que revela que o número existe em outra empresa. Só some com a contração. Considerar uma trava na plataforma que recuse criar a segunda empresa antes disso.
- Na contração: remover do contrato da API o campo antigo `stage`, e do banco a coluna `stage`, as funções de conversão e o gatilho de sincronia.
- Conferir com a ANEEL os nomes e as UFs das 57 distribuidoras e decidir sobre as permissionárias.
- Auditoria da criação de lead pelo robô, pelo site e pelas campanhas (hoje só o cadastro manual é auditado; a seção 6.7 pede todos).
- Trocar o responsável do lead não troca o responsável do cliente já convertido; decidir se a carteira do cliente acompanha.
- Conferir a UF da usina e da unidade consumidora contra a UF da distribuidora.
- O histórico do lead mostra ao vendedor o nome do responsável anterior ("Responsável alterado de ... para ...") e o identificador de quem escreveu cada nota; decidir o que o vendedor vê.
- A classificação da origem usa as seis origens do sistema; se a empresa renomear uma origem na configuração, o filtro por origem não casa com os leads do robô e do site.
- Responsável inativo em destaque na lista de leads (as telas de avisos e de auditoria foram feitas na 1C).
- Menores, anotados nas revisões: curingas `%` e `_` na busca de leads e de clientes; telefone do cliente sem normalização; mensagem de "margem e piso" quando o erro é energia livre maior que a geração; alteração sem mudança ainda grava auditoria; CNPJ da entidade faturadora sem unicidade; validação do responsável sem trava da linha do membro; `services/leads.ts` grande (separar leitura de comandos); lógica de atividades, tarefas e documentos ainda nas rotas; ajudante de teste `comoApp` repetido em três arquivos.
- Aviso do Node nos testes da API ("client.query() already executing"): achar a origem.

Telas e comportamento que continuam:

- Chat do site em empresa suspensa ou com a assinatura vencida: hoje promete um consultor ("Já chamei um consultor da PYX...") e, se o visitante informou o telefone, ainda cria lead.
- Empresa com assinatura vencida não consegue desativar membro nem revogar convite; decidir se ações de segurança ficam liberadas no modo somente leitura.

Outros:

- Tratar ids fora do limite em todas as rotas (parte ainda responde erro interno).
- Caminho de anonimização de usuário para atender exclusão pela LGPD (a auditoria impede apagar a linha do usuário).
- `convites.token` é gerado e não é usado; decidir se sai ou se vira link próprio.
- E-mail guardado do usuário fica desatualizado se ele trocar o e-mail principal no Clerk.
- Linhas de log antigas ainda carregam telefone e texto de mensagem.

### Defeitos do sistema atual encontrados durante a 1A (decisão do dono)

Presos em teste como estão hoje; nenhum foi corrigido, salvo indicação:

1. Mensagem do WhatsApp entregue duas vezes pelo provedor é gravada e respondida duas vezes.
2. O limite diário das campanhas conta o dia pelo fuso do servidor; a janela de horário usa o de Recife.
3. Campanha com janela até as 24h pode não disparar à meia-noite.
4. O painel busca os documentos do lead num endereço que não existe (**corrigido** na 1C: o painel antigo saiu).
5. O formulário público devolvia dados internos de lead existente (**corrigido** nesta fase; ver escolha 20).
6. Arquivo SVG de cliente abria dentro do painel (**corrigido** nesta fase; ver escolha 21).
7. O robô não lê o nome de um representante quando vem junto com a cidade na mesma frase.
8. O aviso de conta alta engole qualquer erro em silêncio, então pode parar de funcionar sem ninguém perceber.
9. Sem limite de envios no formulário e no chat públicos: alguém pode encher a base de leads.

### Outras fases

- Fase 2: hoje o robô oferece até 40% na Altis; pela especificação, margem de 40 menos piso de 5 dá no máximo 35%. Precisa de decisão antes do cálculo da proposta.
- Fase 2: vendedores precisarão ver a energia disponível por usina sem ver a margem.
- Fase 2/3: rota de envio de arquivo pelo painel (conta de luz e documentos), direto para o armazenamento; a hospedagem atual limita o corpo da requisição a cerca de 4,5 MB.
- Fase 3: links de arquivo com expiração quando os documentos saírem do banco para o armazenamento.
- Fase 4: cofre de credenciais por empresa e limite de mensagens do plano.
- Fase 4: número de WhatsApp por empresa (até lá só a empresa do canal envia); controle de mensagens repetidas do provedor e reprocessamento do que falhou, para o webhook poder recusar mensagens sem risco de resposta em dobro.
