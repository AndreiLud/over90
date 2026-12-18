# Over90 in Power BI

A Power BI companion to the Over90 site: the same SCR.data numbers (Banco Central do Brasil) in a semantic model that anyone can open, refresh and extend. It is saved as a Power BI project (PBIP): the model in TMDL, the report in PBIR, both as plain text so every change can be reviewed in Git.

## Files

* `Over90.pbip`: the project file. Open this one.
* `Over90.SemanticModel/`: the semantic model (tables, relationships, measures and Power Query in TMDL).
* `Over90.Report/`: the report (PBIR) with the Over90 theme and the Checagem page.
* `theme.json`: the Over90 report theme (the same file is registered inside the report).
* The Parquet files the model reads are not in Git: `run_all.py` writes them to `data/` (ignored by Git) and the monthly update publishes them as the files of the GitHub release [`dados`](https://github.com/AndreiLud/over90/releases/tag/dados) (see [`project_docs/data_dictionary.md`](../project_docs/data_dictionary.md)). Under the ODbL 1.0, like the source (see `LICENSE.txt` in the release).

## Open and refresh

1. Install Power BI Desktop (the project was written for the December 2026 release, version 2.161).
2. Open `Over90.pbip`.
3. On the first refresh, allow anonymous access to `https://github.com/` (the Parquet files) and to `https://raw.githubusercontent.com/` (`facts.json`).
4. Click Refresh. The model reads the Parquet files from the release `dados` and `facts.json` from this repository on GitHub, so nothing has to be downloaded first. GitHub redirects release downloads to another address; Power BI follows the redirect.

Refresh is meant for Power BI Desktop. Each query reads its file with `Web.Contents(BaseUrl, [RelativePath = "file.parquet"])`, the form the Power BI documentation lists as refreshable in the service for dynamic web sources. Before publishing, check Data source settings for a dynamic data source warning. In the service, set the BaseUrl source to Anonymous with **Skip test connection** ticked: the address of the release without a file name answers 404, so the connection test would fail.

### Parameters

* `BaseUrl`: where the Parquet files are, by default `https://github.com/AndreiLud/over90/releases/download/dados/` (the release). To read a local copy, serve `powerbi/data/` over HTTP after `run_all.py` and point `BaseUrl` to it.
* `FactsUrl`: the site's `facts.json`, by default `https://raw.githubusercontent.com/AndreiLud/over90/main/site/data/facts.json`.

To read a fork, change both under Transform data, Edit parameters, then refresh.

## Model

Every relationship is many to one, with filters flowing one way, from the one side to the many side. Names in the model are in Portuguese, like the site.

| Table | Source | Role |
|---|---|---|
| Crédito | `fact_credit` | Fact: one row per month, state, client type, modality and size band, amounts in reais |
| Calendário | `dim_date` | Daily date table from the first to the last month of the data, marked as date table |
| Período | `dim_period` | The site's periods (before the pandemic, pandemic, then each turn of the Selic) |
| Mês e período | `dim_month_period` | Hidden bridge: month to period |
| Estado | `dim_uf` | States |
| Tipo de cliente | `dim_client` | Individuals (PF) and businesses (PJ) |
| Modalidade | `dim_modality` | The SCR modalities |
| Tipo de crédito | `dim_modality_group` | The site's modality groups: for each client type, the four largest modalities and Outras |
| Porte ou renda | `dim_size` | Business size or income band |
| Selic e desemprego | `fact_macro` | Selic target and unemployment rate by month |
| Evento | `dim_event` | Dated events with sources |
| Lista de atenção | `attention_list` | The pipeline's attention list for the latest month (no relationships) |
| Resumo do backtest | `backtest_summary` | Backtest results by window and method (no relationships) |
| Checagem | `facts.json` | Expected values for the Checagem page (no relationships) |
| Regra da lista | `facts.json` | Parameters of the attention rule (one row) |

Relationships (many side to one side):

* Crédito[Mês] to Calendário[Data]
* Crédito[UF] to Estado[UF]
* Crédito[Código do cliente] to Tipo de cliente[Código do cliente]
* Crédito[Código da modalidade] to Modalidade[Código da modalidade]
* Crédito[Código do porte] to Porte ou renda[Código do porte]
* Crédito[Código do cliente e modalidade] to Tipo de crédito[Código do cliente e modalidade] (the key is built in Power Query, client and modality joined by `|`)
* Calendário[Início do mês] to Mês e período[Mês]
* Mês e período[Código do período] to Período[Código do período]
* Selic e desemprego[Mês] to Calendário[Data]
* Evento[Mês de início] to Calendário[Data] (lets date and period filters pick events; no measure uses it)

A period filter therefore reaches the facts through Mês e período and Calendário. The calendar covers only the months of the data, so every month has a period. `fact_macro` starts earlier (the site uses those months for 12-month changes and lags); its months before the first SCR.data month fall outside the calendar, and the macro measures leave them out. Because of those months, Power BI adds a blank row to Calendário that follows the chain to Mês e período and Período: a slicer on Período needs the visual filter "is not blank".

The column Tipo de crédito sorts names across both client types (the order differs between PF and PJ); Tipo de crédito (com PF ou PJ) keeps the site's order inside each client type and is the one to use on matrix columns and axes.

## Measures

Every measure has a description in the model. Rates are ratios of sums, never averages of rates. Changes in points show a sign and one decimal, with the minus sign U+2212, as on the site.

Crédito:

* Carteira ativa, Carteira inadimplente
* Taxa de inadimplência: delinquent portfolio (an instalment more than 90 days late) over the active portfolio
* Mês de referência: the latest month with data in the current selection
* Taxa no mês de referência, Carteira no mês de referência
* Taxa 12 meses antes, Variação em 12 meses (pontos): the same month a year earlier, matched by date
* Atraso de 15 a 90 dias
* Taxa do período: the rate over all months of the period of the reference month, as on the site
* Variação desde antes da pandemia (pontos): Taxa do período minus the rate of the first period
* Cor da variação em 12 meses, Cor do texto da variação em 12 meses: colour codes for conditional formatting (Field value) that paint a matrix of 12-month changes with the site's map scale: steps of half a point that stop getting darker at 2 points, warm for rises, blue only for falls, neutral when the change rounds to zero, and no colour when the portfolio is below the attention list minimum in either month
* Na lista de atenção: the site's attention rule in DAX (normal range from each group's own past 12-month changes, stable portfolio, minimum portfolio), with its parameters read from `facts.json`

Selic e desemprego:

* Selic (fim do mês): the Selic target in force at the end of the last month in the selection (SGS 432)
* Desemprego: the unemployment rate of the last month in the selection (SGS 24369)

Checagem: expected and model values and their differences for each check below.

## Checagem page

The report opens on a page that compares the model with the site's `facts.json`, the file every number on the site comes from:

* the latest month in the data;
* the national rate in the latest month for the whole country, individuals and businesses;
* the number of credit groups on the attention list, computed by the DAX measure;
* the rate of each period for individuals and businesses;
* the change from the first period to the current one.

Each difference should be zero, apart from rounding in the last decimal of `facts.json`. A non-zero difference means the Parquet files and `facts.json` come from different updates, or a measure no longer follows the site's rule.
