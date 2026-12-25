# App PYX — Especificação para desenvolvimento

Documento de entrada para o Claude Code. Descreve o que construir, as regras de negócio e a ordem de entrega.
Referência visual (maquete navegável, dados fictícios): https://claude.ai/artifact/RDf9aCekCd4ZiQJ5taqAF3

## 1. Como trabalhar neste projeto (instruções ao Claude Code)

- Construa por fases (seção 9). Termine, teste e mostre cada fase antes de começar a próxima.
- Antes de escrever código de uma fase, apresente o plano da fase e as dúvidas. Decisões da seção 10 que ainda estiverem abertas: pergunte, não escolha sozinho.
- Nunca coloque chaves, senhas ou tokens no código ou no repositório. Use variáveis de ambiente e um `.env.example` sem valores.
- Toda regra de negócio da seção 5 precisa de teste automatizado, com os exemplos numéricos deste documento.
- Percentuais, prazos e pisos são configuração (tabelas), nunca constantes no código.
- Dados pessoais e documentos de clientes: siga a seção 8. Na dúvida, restrinja o acesso.
- Interface em português do Brasil, valores em R$ no formato brasileiro.
- Integrações externas ficam atrás de uma camada própria (adaptador), para trocar de fornecedor sem reescrever o app.
- O sistema nasce multiempresa e pronto para celular (seção 12). Isso vale desde a fase 1, mesmo que no início só a PYX use.

## 2. O que é a PYX

A PYX Energia oferece energia solar por assinatura (geração compartilhada, Lei 14.300/2022). Ela não gera nem compra energia: leva o cliente até a usina de um gerador parceiro, define o desconto do cliente e fica com a diferença entre esse desconto e a margem que o gerador libera (o "spread"), todo mês.

Dois modelos de operação, ambos atendidos pelo mesmo app:

1. **PYX contrata e fatura.** O cliente assina contrato de gestão e procuração com a PYX. Com a procuração, a PYX o inclui na associação do gerador. O gerador emite uma fatura única à PYX; a PYX emite o boleto do cliente e repassa a parte do gerador por conta e ordem do cliente.
2. **Cooperativa PYX.** Os clientes são cooperados de uma cooperativa gerida pela PYX, que recebe taxa de gestão. O app precisa suportar mais de uma "entidade faturadora" (PYX ou cooperativa) com as mesmas telas.

Em ambos, a conta de luz continua no nome do cliente.

## 3. Perfis de acesso

| Perfil | Vê e faz |
|---|---|
| Administrador (PYX) | Tudo. Aprova propostas, contratos, repasses e saídas de clientes. |
| Vendedor / representante | Só a própria carteira: cadastra lead, envia conta de luz, acompanha etapa, vê comissão, recebido e a receber. Não vê margem dos geradores nem o financeiro da PYX. |
| Gerador | Só os clientes aprovados nas suas usinas e a energia a alocar. Não vê o desconto nem o boleto do cliente. |
| Cliente (portal) | Seus boletos, contrato, economia acumulada, pontos e indicações. Acesso por link, sem instalar app. |

## 4. Módulos

### 4.1 CRM
Funil único: Novo lead → Fatura recebida → Proposta enviada → Assinatura → Cliente ativo → Perdido (com motivo). Cada lead tem origem (anúncio, site, vendedor, indicação), responsável, próxima ação com data e histórico. Lead parado há 3 dias sobe para o topo.

### 4.2 Atendimento por WhatsApp
- Toda conversa do número da PYX entra no app e fica espelhada no cartão do lead.
- Assistente de IA atende, pede a conta de luz e responde dúvidas básicas.
- Conta mensal abaixo de R$ 5 mil: atendimento automático até a assinatura. Acima de R$ 10 mil: avisa o administrador na hora.
- O cliente só recebe o contato pessoal do administrador depois de receber a proposta.

### 4.3 Leitura da fatura
Entrada: foto ou PDF da conta de luz. Extrair: titular, CPF/CNPJ, distribuidora, UF, número da unidade consumidora, classe e subgrupo, consumo em kWh (últimos meses se houver), tarifa, bandeira, iluminação pública, impostos, valor total. Mostrar o resultado para conferência humana antes de gerar proposta quando a confiança for baixa.

### 4.4 Proposta
- Escolhe gerador e usina com energia disponível na distribuidora do cliente.
- Calcula o desconto e gera PDF com a marca PYX mostrando: valor atual, valor com a PYX, economia mensal e anual, e o que fica fora do desconto, discriminado.
- Propostas acima de R$ 5 mil de conta passam por aprovação do administrador antes de sair.

### 4.5 Adesão
Lista de etapas por cliente, cada uma com situação:
1. Conta de luz salva.
2. Documentos completos. PJ: contrato social, CNPJ, CNH de quem assina, conta de luz. PF: CNH e conta de luz.
3. Termo de adesão PYX assinado.
4. Procuração assinada.
5. Contrato de gestão assinado.
6. Adesão à associação do gerador (assinada pela PYX como procuradora).
7. Pedido à distribuidora: inclusão no rateio. Troca de titularidade só quando o gerador exigir, e sempre para a associação titular da usina, nunca para a PYX.
8. Primeiro crédito conferido na conta seguinte.

Todos os arquivos vão para o Drive: `PYX Energia / Clientes / <UF> / <Cliente>`, com nome padronizado. Envio ao gerador: um e-mail por cliente, com os arquivos anexados (nunca link).

### 4.6 Clientes e cobrança
- Emissão mensal do boleto/Pix do cliente.
- Régua de cobrança pelo WhatsApp: lembrete 3 dias antes, aviso no vencimento, segundo aviso 5 dias depois, alerta ao administrador 10 dias depois.
- Inadimplência além do prazo configurado: o app prepara o pedido de saída do cliente da usina e espera aprovação.
- Relatório mensal de economia ao cliente (WhatsApp e e-mail): quanto pagaria, quanto pagou, economia do mês e acumulada.

### 4.7 Cashback e indicação
Regras na seção 5.4. Tela com pontos, indicações, situação e custo por cliente, e custo total do programa em relação ao spread.

### 4.8 Usinas e rateio
- Cadastro de geradores, usinas, distribuidora, capacidade, geração prevista e energia ainda livre.
- Por cliente e por mês: kWh combinado, kWh creditado (lido da conta de luz do cliente), percentual de entrega.
- Entrega abaixo de 90%: alerta e chamado ao gerador.
- Geração da lista de rateio (percentual por unidade consumidora) a cada entrada ou saída de cliente.

### 4.9 Financeiro
- Por gerador e por cliente: faturado ao cliente, repasse ao gerador, spread da PYX, comissões, bônus de cashback.
- Conciliação: pagamentos recebidos x boletos emitidos x fatura consolidada do gerador.
- Repasse ao gerador somente do que foi recebido.

### 4.10 Portal do vendedor
Carteira, etapa dos leads, spread gerado, comissão do mês, recebido e a receber.

### 4.11 Relatórios
Economia do cliente; relatório dos sócios (carteira, receita, lucro, inadimplência, novos contratos); conciliação por gerador; geração x combinado; lista de rateio; comissões.

## 5. Regras de negócio

### 5.1 Base de cálculo
- O desconto incide sobre a **energia compensada**, com bandeira tarifária dentro da base.
- Ficam fora do desconto e continuam na conta da distribuidora: iluminação pública, ICMS não compensado (cerca de 20% quando a usina tem mais de 1 MW), taxas mínimas, juros e multas.
- Padrão: GD I (sem Fio B). GD II é exceção marcada na usina.

### 5.2 Margem, desconto e spread
- Cada gerador libera uma margem máxima, configurável por gerador e usina: Conecta até 30%; Joa até 25%; Altis até 40%.
- `desconto_cliente` ≤ `margem_gerador` − `piso_spread`.
- `spread_pontos = margem_gerador − desconto_cliente`.
- Exemplo de teste: energia compensada R$ 10.000, margem 40%, desconto 25%. Cliente paga R$ 7.500; gerador recebe R$ 6.000; PYX fica com R$ 1.500.

### 5.3 Cobrança e repasse
- `boleto_cliente = energia_compensada × (1 − desconto_efetivo) − créditos_de_indicação`, nunca abaixo de zero.
- `repasse_gerador = energia_compensada × (1 − margem_gerador)`, devido só quando o cliente paga.
- O boleto descreve participação na associação/cooperativa e serviço de gestão. Nunca "venda de energia" nem preço por kWh.
- Preferir pagamento com divisão automática (split) entre gerador, PYX e vendedor.

### 5.4 Cashback
- **Ponto anual:** +1 ponto percentual de desconto quando o cliente completa 12 meses e renova por mais 12.
- **Indicação:** quem indica recebe crédito mensal no boleto igual a 1% da energia compensada do indicado, enquanto os dois forem clientes. Começa quando o indicado paga o primeiro boleto. Abate a mensalidade até zerar; não vira dinheiro.
- **Boas-vindas ao indicado:** 5 pontos percentuais a mais de desconto no primeiro boleto, uma vez.
- **Piso de spread:** os pontos anuais param quando o spread no cliente chega ao piso: 3 pontos na Conecta e na Joa, 5 na Altis.
- **Atraso:** atraso de quem indicou ou do indicado suspende o bônus do mês. Cliente em atraso perde os pontos até 3 pagamentos em dia.
- Unidades do mesmo dono (mesmo CPF, CNPJ ou grupo) não contam como indicação.
- Venda por indicação de cliente não gera comissão de vendedor.
- Exemplo de teste: cliente A (R$ 18.400, Altis, 25%, 14 meses, renovou) indicou B (R$ 9.200, em dia). A tem desconto de 26% e crédito de R$ 92. Custo para a PYX: R$ 184 + R$ 92 = R$ 276.

### 5.5 Comissão do vendedor
- O vendedor recebe apenas um percentual da recorrência (o spread mensal do cliente), enquanto o cliente ficar. Não há comissão única nem pagamento na venda.
- O percentual ainda será definido pela PYX (decisão em aberto, seção 10). Construir como tabela de regras configurável: percentual por vendedor, com possibilidade de faixas por volume ou por tempo de carteira. Não fixar nenhum valor no código.
- Liberada só quando o cliente paga o boleto do mês.

### 5.6 Operação
- Estados atendidos: PE, CE, BA, RN, AL, PI, PA, GO.
- Prazo padrão de contrato: 24 meses. Renovação puxada 60 dias antes do fim.

## 6. Dados principais

`geradores`, `usinas` (gerador, distribuidora, UF, capacidade, GD I/II, margem, piso de spread, energia livre), `entidades_faturadoras` (PYX, cooperativa), `leads`, `clientes`, `unidades_consumidoras`, `faturas_lidas` (dados extraídos + arquivo), `propostas`, `contratos` (tipo, situação, arquivo, datas), `adesoes` (etapas), `rateios`, `cobrancas`, `pagamentos`, `repasses`, `vendedores`, `comissoes`, `indicacoes`, `pontos_cashback`, `mensagens` (WhatsApp), `tarefas`, `usuarios` e `perfis`, `auditoria` (quem fez o quê e quando).

## 7. Integrações

| Função | Observação |
|---|---|
| WhatsApp | Número exclusivo da PYX. Receber e enviar mensagens, arquivos e modelos. |
| IA | Leitura de fatura (imagem/PDF) e assistente de atendimento. |
| Assinatura digital | Termo de adesão, procuração e contrato, com validade jurídica. |
| Pagamentos | Boleto e Pix com split, webhooks de pagamento; Pix Automático depois. |
| Google Drive | Pasta por cliente, upload automático. |
| E-mail | Envio ao gerador pelo e-mail comercial da PYX. |

## 8. Segurança e LGPD

- Controle de acesso por perfil em todas as consultas (regras no banco, não só na tela).
- Documentos e contas de luz armazenados com acesso restrito; links com expiração.
- Registro de consentimento do cliente, política de privacidade e canal para exclusão de dados.
- Trilha de auditoria para aprovações, alterações de desconto, repasses e exclusões.
- Nenhuma ação financeira (emitir cobrança em lote, repassar, excluir cliente da usina) sem confirmação de um administrador.

## 9. Fases de entrega

1. **Base:** login, perfis, cadastro de geradores, usinas, clientes e CRM.
2. **Vendas:** leitura de fatura, cálculo e PDF da proposta, aprovação.
3. **Adesão:** documentos, assinatura digital, pasta no Drive, envio ao gerador.
4. **WhatsApp:** conversa espelhada e assistente de IA.
5. **Cobrança:** boletos, régua, conciliação, repasse, relatório de economia.
6. **Vendedores e cashback:** portal do vendedor, comissões, pontos e indicações.
7. **Usinas:** geração x combinado, rateio, alertas.
8. **Relatórios, portal do cliente e painel do gerador.**

Cada fase termina com: testes passando, dados de exemplo carregados e um roteiro curto de como conferir.

## 10. Decisões em aberto (perguntar antes de assumir)

- Tecnologia e hospedagem. Sugestão de partida: aplicação web com banco relacional gerenciado e autenticação pronta; confirmar com o dono do projeto.
- Fornecedor de WhatsApp (API oficial ou alternativa já avaliada pela PYX).
- Plataforma de pagamentos com split.
- Fornecedor de assinatura digital.
- Modelo de comissão do vendedor: percentual da recorrência e eventuais faixas.
- Planos e preço da assinatura do sistema para outras empresas.
- Tecnologia da versão para lojas (app nativo ou casca sobre o app web).
- Prazo de inadimplência que dispara a saída do cliente da usina.
- Modelo de fatura consolidada com cada gerador (formato e data).
- Regras específicas da cooperativa (taxa de gestão, rateio de sobras).

## 11. Fora do escopo por enquanto

- Movimentar dinheiro sem aprovação humana.
- Troca de titularidade para a PYX.
- Publicar nas lojas e cobrar outras empresas: só depois que o app estiver rodando na PYX. A arquitetura, porém, já nasce preparada (seção 12).

## 12. Preparado para crescer

### 12.1 Várias empresas (para vender o sistema)
A PYX é a primeira empresa do sistema, não a única. Construir desde a fase 1:

- **Isolamento total:** toda tabela de dados de negócio tem `empresa_id`. Regras de acesso no banco garantem que uma empresa nunca vê dados de outra, inclusive em relatórios, arquivos e buscas.
- **Usuários por empresa:** um usuário pertence a uma ou mais empresas, com perfil próprio em cada uma.
- **Super administrador:** só a PYX. Cria empresas, ativa e suspende acesso, vê uso e cobrança. Não lê dados de clientes das outras empresas sem autorização registrada.
- **Configuração por empresa:** geradores, usinas, margens, pisos de spread, cashback, comissões, régua de cobrança, modelos de documento e textos do WhatsApp. Nada da PYX fixo no código.
- **Integrações por empresa:** cada empresa usa as próprias contas de WhatsApp, pagamentos, assinatura digital e Drive, com credenciais guardadas de forma segura e separada.
- **Assinatura do sistema:** cadastro de planos e limites por empresa (usuários, clientes, mensagens), com bloqueio suave quando a assinatura vence. A cobrança automática da assinatura pode vir depois; a estrutura de planos, não.

### 12.2 Marca própria (white label)
- Cada empresa define nome, logo, cores, e-mail de envio e domínio próprio (ex.: app.empresa.com.br).
- PDFs, e-mails, mensagens de WhatsApp e portal do cliente saem com a marca da empresa, não da PYX.
- A marca PYX aparece só no painel do super administrador e, se a empresa contratar, como "feito com PYX" no rodapé.

### 12.3 Celular e lojas
- Todas as telas funcionam bem no celular desde a fase 1 (projetar primeiro para tela pequena).
- O app web pode ser instalado na tela inicial do celular, com ícone e nome da empresa (PWA).
- Manter a lógica separada das telas, para depois gerar a versão das lojas (App Store e Google Play) reaproveitando o mesmo sistema, sem reescrever regras.
- Prever notificações no celular (pagamento recebido, nova proposta, lead novo) para quando houver a versão das lojas.
