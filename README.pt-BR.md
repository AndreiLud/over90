# Over90

Monitor da inadimplência do crédito no Brasil. Mostra onde sobe a parcela das operações com atraso acima de 90 dias, por estado, tipo de cliente, modalidade e faixa de renda ou porte, com dados abertos mensais do Banco Central (SCR.data).

**Site:** [over90.andreiludescher.com](https://over90.andreiludescher.com) · [Read in English](README.md)

![Gráfico de abertura do site: a inadimplência do Brasil desde junho de 2016 em linha vermelha, as pessoas físicas em traços azuis e as empresas em pontos pretos, os períodos sob os anos e, embaixo, para comparar, a Selic em degraus e o desemprego na mesma escala em %; a caixa e a leitura abaixo do gráfico acompanham o mouse](project_docs/img/over90-pt.gif)

## Pergunta e resposta

**Onde a inadimplência do crédito está subindo além do normal no Brasil?** Em outubro de 2026, 5,1% da carteira de crédito estava em contratos com parcela atrasada há mais de 90 dias, o maior nível de uma série que começa em junho de 2016: +0,9 ponto em 12 meses, acima da faixa normal. Parte da alta desde janeiro de 2025 vem de uma regra contábil nova, que eleva a taxa medida; antes dela, o maior nível da série tinha sido 4,1%, em maio de 2017. A taxa subiu nos 27 estados.

## Três achados

* **As pessoas físicas puxam a variação.** Pessoas físicas: 6,3% (+1,2 ponto em 12 meses), acima da faixa normal. Empresas: 3,1% (+0,4 ponto), dentro da faixa normal.
* **Mudou a taxa, não a composição da carteira.** Da variação nacional de +0,9 ponto, +1,0 ponto vem da taxa dentro dos grupos de crédito e −0,1 ponto da composição da carteira.
* **Onde.** Tocantins (+2,3 pontos), Maranhão (+2,2 pontos) e Acre (+2,1 pontos) tiveram as maiores altas. São Paulo foi quem mais pesou na variação nacional: 22,2% dela.

## O que o site mostra

Uma pergunta por capítulo, na ordem de leitura. Cada capítulo tem um título com um achado, um gráfico e detalhes fechados (como ler, os dados em tabela, a fonte).

* **1. Quanto?** A taxa do Brasil desde junho de 2016 em vermelho, as pessoas físicas em traços azuis, as empresas em pontos pretos, a média de antes da pandemia, os períodos e os principais eventos; embaixo, para comparar, a Selic e o desemprego na mesma escala em %.
* **2. Quem piorou mais?** A inadimplência média das pessoas físicas e das empresas antes da pandemia e no período atual; os períodos do meio ficam na tabela.
* **3. Que crédito piorou mais?** Cada tipo de crédito mês a mês, como múltiplo da própria média de antes da pandemia.
* **4. O que puxou a alta?** Quanto cada tipo de crédito somou à variação da taxa em 12 meses. O detalhe “Ver de onde vem a alta” separa a variação em taxa dentro dos grupos de crédito e composição da carteira.
* **5. Onde?** A variação em 12 meses de cada estado, num mapa de quadrados. O detalhe “Ver por tipo de crédito” mostra a variação por estado e tipo de crédito.
* **6. E no seu estado?** A taxa de qualquer estado desde junho de 2016, comparada com a do Brasil.
* **7. Os juros explicam?** As variações em 12 meses da inadimplência e da Selic, com a Selic deslocada pela defasagem em que as duas mais se encaixam, e o mesmo teste para o desemprego.
* **8. Quem olhar agora?** A lista de atenção: a parcela dos grupos de crédito acompanhados que está nela mês a mês, os grupos com mais saldo atrasado acima do normal e a lista completa.
* **9. A lista funciona?** O teste com o passado: dos grupos de crédito que cada critério apontou, quantos pioraram no ano seguinte, contra um sorteio nos mesmos meses.
* **Como fizemos.** O glossário, os períodos e seus eventos, os limites dos números e o método passo a passo.

## Lista de atenção e teste com o passado

Um grupo de crédito junta estado, tipo de cliente, modalidade e faixa de renda ou porte. Ele é acompanhado quando tem pelo menos R$ 500 mi emprestados no mês e um ano antes, faixa de renda ou porte conhecida, pelo menos 24 variações de 12 meses no passado e carteira estável, que não muda mais de 1,5 vez de um mês para o outro em 12 meses. Entra na lista de atenção quando a variação em 12 meses fica acima de zero e acima do percentil 90 das suas próprias variações passadas, usando só meses anteriores. Em outubro de 2026: 275 dos 1.015 grupos de crédito acompanhados, com R$ 2,2 tri de carteira.

Teste com sinais mensais de jun/2019 a dez/2023 (46.375 pares de grupo de crédito acompanhado e mês). Um grupo de crédito piorou se a taxa estava maior 12 meses depois. Cada critério é comparado com o seu sorteio nos mesmos meses: a parcela de todos os grupos de crédito acompanhados que piorou nos meses em que o critério apontou, pesada por quantos grupos ele apontou em cada mês. Os sinais depois de dez/2023 ficam fora deste teste, porque o ano seguinte deles já cai na regra contábil nova.

| Critério | Pioraram, de cada 100 apontados | Sorteio nos mesmos meses | Diferença | Intervalo de 90% da diferença | Veredito |
|---|---:|---:|---:|---|---|
| Atraso de 15 a 90 dias | 65,1 | 53,0 | +12,1 pontos | +4,5 a +15,8 pontos | acima do sorteio |
| Regra da lista | 51,1 | 46,5 | +4,6 pontos | −3,6 a +9,0 pontos | não se separa do sorteio |
| Maiores taxas do mês | 45,5 | 46,5 | −1,0 ponto | −9,3 a +13,7 pontos | não se separa do sorteio |

Regra da lista: a regra da lista de atenção. Atraso de 15 a 90 dias: a mesma regra aplicada à fatia com atraso de 15 a 90 dias. Maiores taxas do mês: os grupos de crédito acompanhados com a maior taxa no mês, na mesma quantidade que a regra da lista apontou. Um critério fica acima do sorteio quando todo o intervalo da diferença fica acima de zero.

## Como funciona

```mermaid
flowchart LR
  zip[Zips do SCR.data] --> duck[DuckDB: checagens, modelo, regra, teste]
  sgs[Séries do SGS] --> duck
  duck --> json[JSON em site/data]
  duck --> pq[Parquet no release dados do GitHub]
  json --> site[Site estático no Cloudflare Workers]
  pq --> pbi[Projeto do Power BI]
```

Toda taxa é uma razão de somas: o saldo em atraso sobre a carteira ativa, somados antes da divisão em qualquer nível. Os números dos dados neste README são preenchidos a partir de `site/data/facts.json` por `src/over90/docs.py` (o tamanho do download, a partir de `data/manifest.json`), e um teste falha quando o arquivo publicado deixa de bater com os dados.

Duas análises dão intervalos, e as duas reamostram blocos de meses, porque meses vizinhos se sobrepõem. O teste com o passado usa um bootstrap de blocos móveis sobre os meses de sinal: blocos de 12 meses seguidos que nunca dão a volta, 2.000 reamostragens, com o sorteio refeito em cada uma, de modo que cada intervalo é o da própria diferença. As defasagens entre a inadimplência e a Selic (de zero a 18 meses, sobre variações em 12 meses, nunca sobre níveis) usam um bootstrap circular em blocos: blocos de 12 meses que dão a volta do fim da série ao começo, 2.000 reamostragens, refazendo a escolha da defasagem em cada uma; um teste à parte desloca a Selic no tempo para desfazer o encaixe de propósito e ver com que frequência aparece um tão forte quanto o real.

**Power BI.** A pasta `powerbi/` traz um projeto do Power BI (PBIP) com os mesmos dados. O modelo semântico lê os arquivos Parquet do release `dados` deste repositório no GitHub, que a atualização mensal reescreve, e duas tabelas pequenas de `site/data/facts.json`, e a página Checagem do relatório compara o modelo com os números do site. Ver [powerbi/README.md](powerbi/README.md) (em inglês).

Mais: [modelo](project_docs/model.md), [decisões](project_docs/decisions.md), [registro de qualidade](project_docs/quality_log.md), [dicionário de dados](project_docs/data_dictionary.md), [credit memo](project_docs/credit_memo.md), [publicação](DEPLOY.md) (documentos em inglês).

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
npx playwright test              # testes no navegador; sobe o wrangler dev sozinho se a porta 8787 estiver livre
```

## Limites

* Os números mostram associação, não causa.
* Desde janeiro de 2025, uma regra contábil nova (Res. CMN 4.966) mantém as operações atrasadas mais tempo na carteira, o que eleva a taxa medida aos poucos. O Banco Central associa a ela cerca de 70% da alta do primeiro semestre de 2025 e cerca de 51% da alta de dezembro de 2024 a dezembro de 2025. Variações em 12 meses que cruzam esse mês ficam fora das faixas normais, das defasagens e do teste principal.
* O SCR.data conta as operações informadas uma a uma e localiza cada cliente pelo endereço de moradia (pessoas físicas) ou da sede (empresas). As séries oficiais 21082 (Brasil), 21084 (pessoas físicas) e 21083 (empresas) do SGS vêm da contabilidade dos bancos, sem as operações já baixadas. Mês a mês, a taxa do Brasil calculada aqui menos a série 21082 ficou de −0,3 a +0,1 ponto; nas empresas, a distância chegou a 0,6 ponto abaixo da série oficial, em novembro de 2023. A diferença entre o mês em que a taxa daqui ficou mais acima da série oficial e o mês em que ficou mais abaixo foi de 0,4 ponto no Brasil, 0,4 ponto nas pessoas físicas e 0,6 ponto nas empresas, acima do alerta de 0,3 ponto nos três (ver o registro de qualidade).
* Faixas de renda e de porte são reclassificadas: 118 mudanças grandes nos últimos 12 meses. Os grupos de crédito afetados ficam marcados na lista completa, não escondidos; os cartões da lista de atenção os deixam de fora.
* O Banco Central revisa meses passados, então cada atualização refaz tudo, e o teste com o passado usa os dados de hoje, já revisados, e não os que um banco via na época.

## Licença e crédito

Código sob a [licença MIT](LICENSE). Dados do SCR.data, Banco Central do Brasil, sob a Open Database License (ODbL) 1.0. Os dados derivados em `site/data/` e no release `dados` ficam sob a mesma licença (ver o `LICENSE.txt` de `site/data/` e o do release).
