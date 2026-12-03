# Roteiro de conferência da fase 1

Para você, dono do negócio, conferir o app no celular. Cada passo diz o que tocar e o que você deve ver. Se algo for diferente, anote o passo e mande uma foto da tela.

Use o celular na vertical. Um passo marcado com **só você** não dá para conferir sem um aparelho de verdade e sem a prévia com login real.

## 0. Antes de começar (para quem prepara a prévia)

Esta parte é de quem monta o ambiente, não do dono.

1. Use um banco de **teste**. Nunca o banco de produção.
2. Rode a migração do banco e depois o comando de dados de exemplo (`semear`), sem segredo nenhum na linha de comando:
   `PERMITIR_DADOS_DE_EXEMPLO=1 pnpm --filter @workspace/db run semear` (com `DATABASE_URL` apontando para o banco de teste).
   Ele se recusa a rodar se achar qualquer sinal de dado real: lead que não seja de exemplo, usuário que não seja de desenvolvimento, outra empresa, gerador ou cliente que não veio dele, ou a PYX num plano de verdade.
3. Os dados de exemplo trazem duas empresas, **PYX Energia** e **Demonstração**, com leads em todas as etapas, alguns parados, clientes, geradores e usinas.
4. Os e-mails de exemplo terminam em `exemplo.test`. São fictícios. Os telefones de exemplo usam o DDD 20, que não existe no Brasil.
5. Na prévia de homologação, `WHATSAPP_PROVIDER` fica sem valor ou `log`; **nunca** as chaves de produção do WhatsApp com dados de exemplo. Assim nenhuma mensagem sai de verdade: fica só registrada.
6. Para a conferência com login de verdade, cada pessoa precisa de uma conta criada pelo convite (veja a parte 5).

Os passos técnicos estão em `artifacts/pyx-energia/e2e/README.md`.

## 1. Como administrador

Entre com a conta de administrador da PYX Energia.

### Entrar
1. Abra o endereço do painel (termina em `/painel`).
2. Você deve ver a tela "Entrar no painel", com a marca do produto no alto (antes de entrar o app ainda não sabe qual é a sua empresa; o nome e as cores dela aparecem depois do login).
3. Entre com o e-mail e a senha. Você deve cair em **Leads**.

### Leads
1. No alto você vê três quadrinhos: **Em aberto**, **Parados** e **Sem responsável**.
2. Abaixo ficam as abas das etapas (Novo lead, Fatura recebida, Proposta enviada…). Deslize para o lado para ver todas. Cada aba mostra quantos leads tem.
3. Toque numa aba. A lista muda para os leads daquela etapa.
4. Digite um nome ou telefone no campo de busca. A lista encolhe.
5. Toque em **Filtros**. Escolha um vendedor ou uma origem. A lista acompanha.
6. Um lead parado aparece com a etiqueta âmbar "Parado há N dias"; ela fica vermelha quando o lead passa do dobro do prazo configurado (por exemplo, prazo de 3 dias: vermelha a partir de 6).
7. No cartão de um lead, toque no ícone das duas setas. Abre um menu para mudar a etapa. Feche sem mudar.
8. Toque no botão amarelo **Novo lead**. Preencha nome e telefone e salve. O lead novo aparece em "Novo lead".
9. Tente salvar de novo com o mesmo telefone. O app deve avisar, em português, junto do campo, que o contato já existe. O que você digitou continua na tela.

### Ficha do lead
1. Toque num lead. Você vê o nome, o botão **WhatsApp** e os dados do lead.
2. No bloco **Etapa**, toque em outra etapa. Abre uma folha pedindo a confirmação; confirme. A etapa muda.
3. Escolha **Perdido** e tente confirmar sem escolher o motivo. O app não deve deixar: ele pede o motivo da perda.
4. Escolha um motivo e confirme. O lead sai do funil aberto.
5. Em **Próxima ação**, toque em **Nova tarefa**, crie uma e depois toque em **Concluir**.
6. Em **Histórico**, toque em **Registrar** e escreva uma nota. Ela aparece no alto do histórico.
7. Em **Responsável**, toque em **Alterar** e escolha um vendedor.
8. Em **Dados**, toque em **Editar**, mude a cidade e salve.
9. Em **Conversa**, você vê as mensagens do WhatsApp daquele lead, se houver.
10. Em **Documentos**, você vê os arquivos que o cliente mandou. Toque num para abrir ou baixar. Não há botão para enviar arquivo nesta fase.
11. Em **Cliente**, a conversão só aparece a partir de "Proposta enviada".

### Clientes
1. Toque em **Clientes** na barra de baixo.
2. Você vê a lista com a quantidade de unidades de cada cliente.
3. Toque num cliente. Você vê os dados, o botão **Editar** e as unidades consumidoras.
4. Em **Unidades**, toque para adicionar uma unidade e salve.
5. O CPF ou CNPJ aparece inteiro para você. (O vendedor vê escondido.)

### Conversas
1. Toque em **Conversas**.
2. Toque numa conversa. Você vê as mensagens em balões.
3. No alto da conversa há uma etiqueta que diz quem está respondendo (robô ou atendente) e um botão para trocar. Se o robô estiver respondendo, o campo de resposta avisa que você precisa assumir a conversa primeiro. Toque no botão para assumir; para devolver, toque em **Devolver ao robô**.
4. **Só você:** toque no campo "Responder como consultor". O teclado do celular abre. O campo e o botão de enviar devem continuar visíveis, acima do teclado. Escreva e envie uma vez. A mensagem deve aparecer **uma vez só** na conversa, mesmo se você tocar duas vezes. Na prévia ela não chega a ninguém: fica só registrada (o envio de verdade está desligado, e o telefone de exemplo nem existe).

### Mais
Toque em **Mais** na barra de baixo. Abre uma folha com: **Campanhas, Geradores, Equipe, Empresa, Avisos, Auditoria** e **Sair**. Abra cada uma:

**Campanhas**
1. Toque em **Nova campanha**. Escolha um modelo pronto e salve.
2. No cartão da campanha, importe os contatos e toque em **Disparar**. O app pergunta se você tem certeza e diz quantos contatos estão na fila. Cancele.

**Geradores**
1. Você vê a lista de geradores. Toque num.
2. Veja a margem padrão e o piso de spread, e as usinas dele.
3. Toque em **Adicionar** numa usina e tente colocar uma margem **maior** que a do gerador. O app deve recusar, dizendo que a margem da usina não passa da do gerador.

**Equipe**
1. Você vê todos os membros, com o perfil de cada um.
2. Toque em **Convidar**, informe um e-mail e escolha o perfil. O app mostra o convite criado.
3. Em um membro, toque em **Desativar** e depois reative.

**Empresa**
1. Em **Marca**, mude a cor principal ou o nome de exibição. A **Prévia** mostra o resultado antes de salvar.
2. Salve. As cores do app mudam.
3. Em **Configurações**, marque estados, mude os dias para o lead ficar parado, adicione uma origem e salve.
4. Em **Entidades faturadoras**, veja a entidade própria da empresa.

**Avisos**
1. Você vê os avisos abertos. O número no menu bate com a lista.
2. Resolva um aviso. O número diminui.

**Auditoria**
1. Você vê quem fez o quê, do mais recente para o mais antigo. Os dados pessoais aparecem escondidos.

### Sair
Em **Mais**, toque em **Sair**. Você volta para a tela de entrar.

## 2. Como vendedor

Entre com a conta de um vendedor.

1. Você cai em **Leads**. Só aparecem os leads da **sua** carteira. Os números do alto também são só os seus.
2. Na barra de baixo estão Leads, Clientes e Conversas. Em **Mais** não há Geradores, Equipe, Empresa nem Auditoria.
3. Abra um lead seu. Você pode escrever nota, criar tarefa e ver os dados.
4. Você **não** vê o seletor de etapa, o botão de responsável, perdido nem excluir.
5. O CPF ou CNPJ do cliente aparece escondido.
6. Digite na barra do navegador o endereço de um lead de outro vendedor (`/painel/leads/` e o número). O app deve dizer "Lead não encontrado", sem tela quebrada.
7. Digite `/painel/geradores` ou `/painel/auditoria`. O app deve dizer que você não tem permissão.
8. Cadastre um lead novo. Ele deve aparecer na sua carteira.

## 3. Como super administrador

Entre com a conta de super administrador.

1. Em **Mais**, aparece **Plataforma**. Toque.
2. Em **Empresas**, você vê todas as empresas, com plano, uso de usuários e de clientes e leads.
3. Toque em **Nova empresa**, preencha nome, identificador, plano e e-mail do administrador. A empresa nova aparece na lista.
4. Em uma empresa, toque em **Suspender**. O app pede confirmação. Cancele, a menos que seja uma empresa de teste.
5. Toque em **Trocar plano** e em **Vencimento** para ver as duas janelas. Feche.
6. Em **Planos** e **Distribuidoras**, veja as listas e abra o cadastro de um item.
7. Mesmo com a sua empresa suspensa ou sem vínculo, a tela de bloqueio mostra **Abrir a plataforma**. Confira se ela abre.

## 4. Quem tem duas empresas

Entre com a conta que participa da PYX Energia e da Demonstração.

1. Em **Mais**, você vê a empresa atual e a opção de trocar.
2. Troque para **Demonstração**. As cores, o nome no alto e os leads mudam por completo: roxo no lugar de verde escuro.
3. Confira que nenhum lead, cliente ou gerador da PYX aparece na Demonstração.
4. Volte para a PYX Energia.

## 5. Só você: o que depende de login real e do aparelho

Estes passos só dá para conferir na prévia com o login de verdade e no seu celular.

### Entrar de verdade
1. Abra o endereço da prévia no celular.
2. Entre com o e-mail e a senha da sua conta de verdade. Você deve cair em **Leads**.
3. Feche o navegador, abra de novo e volte ao painel. Você continua entrado.
4. Toque em **Sair**. Você volta à tela de entrar.
5. Espere a sessão expirar (ou entre em outro aparelho e saia por lá). Ao tocar em qualquer tela, o app leva à tela de entrar com o aviso "Sua sessão terminou".

### Link do convite
1. Como administrador, convide um e-mail seu em **Equipe**.
2. Abra o link do convite no celular. Você deve ver "Criar sua conta".
3. Crie a conta **com o mesmo e-mail do convite**. Você deve entrar na empresa com o perfil escolhido.
4. Em **Equipe**, o convite sai da lista de pendentes.

### Teclado do celular
1. Abra uma conversa e toque no campo de resposta.
2. Com o teclado aberto, o campo e o botão de enviar devem ficar visíveis. A página não pode ficar presa nem cortada.
3. Em qualquer formulário (novo lead, nova tarefa), toque nos campos de baixo e veja se o teclado não esconde o botão de salvar.

### Colocar o app na tela inicial
1. No celular, abra o painel pelo navegador (Chrome no Android, Safari no iPhone).
2. No Android: menu do navegador, "Instalar app" ou "Adicionar à tela inicial". No iPhone: botão de compartilhar, "Adicionar à Tela de Início".
3. No Android, o nome do atalho deve ser o **nome da sua empresa** (por exemplo "PYX Energia"), não o nome do site. No iPhone o Safari sugere o título da página aberta (por exemplo "Leads | PYX Energia"): se vier assim, apague o começo e deixe o nome da empresa antes de confirmar.
4. Abra pelo atalho. O app abre em tela cheia, sem a barra do navegador, direto no painel.
5. A barra de cima do celular fica na cor principal da empresa.
6. Entre como alguém da **Demonstração** e instale de novo. O nome e as cores devem ser os da Demonstração.
7. Mude a cor principal em **Empresa** e espere uns cinco minutos. O atalho novo (e a barra de cima) usa a cor nova.

## 6. Como anotar o que achar errado

Para cada problema, anote: o perfil, a tela, o passo deste roteiro, o que você esperava ver e o que viu. Uma foto da tela ajuda muito.
