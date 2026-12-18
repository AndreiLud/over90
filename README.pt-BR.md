# Over90

Monitor da inadimplência do crédito no Brasil. Mostra onde sobem as operações com atraso acima de 90 dias, por estado, tipo de cliente, modalidade e porte, com dados abertos mensais do Banco Central (SCR.data).

**Site:** [over90.andreiludescher.com](https://over90.andreiludescher.com) · [Read in English](README.md)

![Gráfico de abertura do site: a inadimplência do Brasil, das pessoas físicas e das empresas desde 2016, com os períodos, os principais eventos, a Selic e a desocupação](project_docs/img/over90-pt.gif)

## Pergunta e resposta

**Onde a inadimplência do crédito está subindo além do normal no Brasil?** Em outubro de 2026, 5,1% do crédito tinha parcela com mais de 90 dias de atraso, o maior nível de uma série que começa em 2016: +0,9 p.p. em 12 meses, acima da faixa normal. A taxa subiu nos 27 estados.
## Três achados

* **As pessoas físicas puxam a variação.** Pessoas físicas: 6,3% (+1,2 p.p.), acima da faixa normal. Empresas: 3,1% (+0,4 p.p.), dentro da faixa normal.
* **Mudou a taxa, não a mistura.** Da variação nacional de +0,9 p.p., +1,04 p.p. vêm da taxa dentro dos recortes e −0,10 p.p. da composição da carteira.
* **Onde.** Tocantins (+2,3 p.p.), Maranhão (+2,2 p.p.) e Acre (+2,1 p.p.) tiveram as maiores altas. São Paulo, com 30% do crédito, responde por 22% da variação nacional.

## Regra de alerta e teste com o passado

Um recorte (estado, tipo de cliente, modalidade e porte) entra na lista de atenção quando tem pelo menos R$ 500 mi de carteira estável e variação em 12 meses acima do percentil 90 das suas próprias variações passadas (e acima de zero), usando só meses anteriores. Em outubro de 2026: 275 de 1.015 recortes elegíveis, com R$ 2,23 tri de carteira.

Teste com sinais mensais de jun/2019 a dez/2023 (46.375 recortes-mês). Acerto é taxa maior 12 meses depois.

| Sinal | Precisão | Intervalo de 90% |
|---|---:|---|
| Todos os recortes elegíveis (taxa base) | 48,3% | 37,0% a 61,9% |
| Regra do over 90 | 51,1% | 24,8% a 72,3% |
| Maiores taxas, mesmo tamanho de lista | 45,5% | 23,1% a 75,3% |
| Mesma regra no atraso de 15 a 90 dias | 65,1% | 41,5% a 80,7% |

A regra do over 90 não supera a taxa base: diferença de +2,8 p.p. (intervalo de −13,2 a +10,5 p.p.).
A mesma regra no atraso de 15 a 90 dias acerta mais, +14,1 p.p. acima da regra do over 90 (intervalo de +7,6 a +19,8 p.p.).
Os intervalos vêm de um bootstrap de blocos móveis de 12 meses.

## Como funciona

```mermaid
flowchart LR
  zip[Zips do SCR.data] --> duck[DuckDB: checagens, modelo, regra, teste]
  sgs[Séries do SGS] --> duck
  duck --> json[JSON em site/data]
  duck --> pq[Parquet em powerbi/data]
  json --> site[Site estático no Cloudflare Workers]
  pq --> pbi[Projeto do Power BI]
```

Mais: [modelo](project_docs/model.md), [decisões](project_docs/decisions.md), [registro de qualidade](project_docs/quality_log.md), [dicionário de dados](project_docs/data_dictionary.md), [credit memo](project_docs/credit_memo.md) (documentos em inglês).

## Como reproduzir

Python 3.14 e Node 22.19 ou mais novo.

```sh
python -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/python run_all.py      # baixa 1,7 GB de zips e refaz todas as saídas
.venv/bin/python -m pytest -q    # CSV sintético, sem download
npm ci
npx playwright install chromium  # navegador dos testes do site
npx wrangler dev                 # site em http://127.0.0.1:8787
npx playwright test              # testes no navegador, com o wrangler dev rodando
```

## Limites

* Os números mostram associação, não causa.
* Desde janeiro de 2025, uma regra contábil nova (Res. CMN 4.966) mantém as operações atrasadas mais tempo na carteira. O Banco Central atribui a ela 51% da alta de 2025. Variações que cruzam esse mês ficam fora do cálculo da faixa normal e do teste principal.
* O SCR.data conta operações acima de R$ 200 e localiza cada uma pelo endereço do cliente. A série 21082 do SGS usa outros critérios: a diferença média é de −0,10 p.p. e varia 0,37 p.p. ao longo do período (acima do alerta de 0,3 p.p., ver o registro de qualidade).
* Faixas de renda e de porte são reclassificadas: 118 mudanças grandes nos últimos 12 meses. Os recortes afetados ficam marcados, não escondidos.
* O Banco Central revisa meses passados, então cada atualização refaz tudo.

## Licença e crédito

Código sob a [licença MIT](LICENSE). Dados do SCR.data, Banco Central do Brasil, sob a Open Database License (ODbL) 1.0. Os dados derivados em `site/data/` e `powerbi/data/` ficam sob a mesma licença (ver o `LICENSE.txt` de cada pasta).
