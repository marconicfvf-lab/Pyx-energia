# Tributação da GD na simulação e no desconto PYX

Regras verificadas em 30/11/2026 — usar em qualquer conta de economia, simulação ou fala da Sofia.

## Fatos legais

1. **ICMS**: a isenção sobre a energia compensada no SCEE só vale para microgeração (≤75 kW) e minigeração (>75 kW e ≤1 MW) — Convênio ICMS 16/15 com redação do Convênio ICMS 18/18. **Usina acima de 1 MW: o cliente continua pagando ICMS sobre a energia compensada.**
   - Fonte: https://www.confaz.fazenda.gov.br/legislacao/convenios/2018/CV018_18
2. **Alíquotas de ICMS por estado** (energia residencial, 2026): Pernambuco 20,5% (Lei 15.730/2016, a de 25% foi revogada em 2024). Tabela por estado: https://wattcerto.com.br/icms-na-conta-de-luz/
   - ICMS é "por dentro": o imposto embutido em R$ 100 de tarifa é alíquota × 100 (ex.: 20,5% → R$ 20,50).
3. **PIS/COFINS**: alíquota zero na energia compensada em geração compartilhada foi reconhecida pela Receita (Solução de Consulta COSIT 168/2026), mas depende de requisitos de titularidade das unidades. Tratar como zero, com ressalva.
   - Fonte: https://oliveiraerohr.com.br/blog/pis-cofins-na-geracao-compartilhada-receita-federal-reconhece-aliquota-zero-mas-aplicacao-exige-requisitos-especificos/
4. **Reforma tributária (CBS/IBS, transição 2026+)**: a exclusão da base para energia compensada tem limite de 1 MW e a LC 214/25 veda a exclusão para geração compartilhada em várias modalidades — ponto de atenção crescente. Acompanhar.

## Modelo de desconto líquido

Para cada R$ 100 de energia compensada (tarifa com impostos):

- **Usina ≤1 MW (isenta)**: cliente paga (1−d)×100 à PYX. Desconto líquido = d (cheio).
- **Usina >1 MW (sem isenção de ICMS)**: o ICMS embutido segue devido à distribuidora. Desconto líquido ≈ d − alíquota do ICMS do estado, em pontos percentuais.

### Desconto líquido por faixa em Pernambuco (ICMS 20,5%)

| Contrato | Nominal | Líquido se usina ≤1MW | Líquido se usina >1MW |
|---|---|---|---|
| 1 ano | 25% | 25% | ~4,5% |
| 2 anos | 30% | 30% | ~9,5% |
| 3 anos | 35% | 35% | ~14,5% |
| +3 anos | 40% | 40% | ~19,5% |

Em estados com ICMS maior (25-27%), a faixa de 1 ano pode ficar próxima de zero ou negativa com usina >1 MW.

## Implicação operacional

- A simulação atual do site assume compensação integral (correta para usinas ≤1 MW).
- Se alguma usina parceira tiver potência >1 MW, a simulação precisa reduzir o desconto líquido pela alíquota de ICMS do estado do cliente — ou a PYX promete o que não entrega.
- Pergunta aberta para o Marconi (30/11/2026): as usinas parceiras são ≤1 MW? A estrutura padrão do setor é fatiar usinas em unidades de até 1 MW justamente para preservar a isenção.

## Modelo comercial final por usina (Marconi, 30/11/2026)

O contrato sempre declara o desconto NOMINAL sobre a tarifa compensável. O ICMS não compensável (usinas >1 MW) não é explicado ao cliente na calculadora nem pela Sofia — é mecânica interna; na fatura ele simplesmente vem como linha separada da distribuidora.

| Usina | Onde | Nominal | ICMS na conta do associado |
|---|---|---|---|
| Conecta Energia | só PE | 20% sem fidelidade / 25% com fidelidade de 1 ano | não — única isenta (≤1 MW) |
| Joa Energia | BA/CE/RN + AL/SE/PI/GO/PA | 20% sem fidelidade / 25% com fidelidade | sim |
| Altis Energia | PE/BA/CE/RN | 25/30/35/40% por tempo de contrato | sim |

- Se o cliente não quiser fechar por causa da fidelidade, fecha nos 20% sem fidelidade em vez de perder a venda.
- A economia líquida real do cliente (nominal menos ICMS, quando aplicável) aparece apenas como estimativa de economia na simulação — nunca como explicação tributária.
