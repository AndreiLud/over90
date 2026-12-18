# Data dictionary

## Source columns used (SCR.data version 2)

| Column | Use |
|---|---|
| `data_base` | Month (last day of the month in the file; first day in the model) |
| `uf` | State, from the residence postal code (individuals) or head office (businesses) |
| `cliente` | `PF` individuals, `PJ` businesses |
| `modalidade` | Credit modality, 13 groups |
| `porte` | Income band for individuals (8 bands and "Indisponível") or size for businesses (4 sizes and "Indisponível") |
| `carteira_ativa` | Active portfolio, reais |
| `carteira_inadimplencia` | Balance of operations with an installment more than 90 days late, reais |
| `vencido_de_15_ate_90_dias` | Amount 15 to 90 days overdue, reais (leading signal) |
| `vencido_acima_de_90_dias` | Amount more than 90 days overdue, reais |
| `ativo_problematico` | Problem assets, reais (definition changed in January 2025; not used in the analysis) |
| The six `a_vencer_*` buckets, `carteira_a_vencer`, `carteira_vencida` | Identity checks only |
| `segmento`, `cnae_ocupacao`, `submodalidade`, `origem`, `indexador` | Summed away; checked for duplicates and spelling |
| `numero_de_operacoes` | Not used (masked as −1 in about a quarter of the rows) |

## Model tables (`powerbi/data/*.parquet`)

Names are in English; category values keep the SCR codes, and display labels come from the dimensions.

### fact_credit

One row per month, state, client type, modality and size band.

| Column | Type | Meaning | Source column |
|---|---|---|---|
| `month` | date | First day of the month | `data_base` |
| `uf` | text | State code (AC to TO) | `uf` |
| `client` | text | `PF` or `PJ` | `cliente` |
| `modality_id` | text | Modality code (see `dim_modality`) | `modalidade` |
| `size_id` | text | Business size or income band code (see `dim_size`) | `porte` |
| `portfolio` | double | Active portfolio, reais | `carteira_ativa` |
| `delinquent` | double | Delinquent portfolio (an installment 90+ days late), reais | `carteira_inadimplencia` |
| `overdue_15_90` | double | Overdue 15 to 90 days, reais | `vencido_de_15_ate_90_dias` |
| `overdue_90` | double | Overdue more than 90 days, reais | `vencido_acima_de_90_dias` |

### Dimensions

* `dim_date`: `month`, `year`, `month_num`, `month_key` (YYYY-MM), `after_break` (on or after January 2025), `has_yoy` (a month 12 months earlier exists), `band_valid` (the 12-month change ending in this month may enter a normal range).
* `dim_uf`: `uf`, `name`, `region_id`, `region_pt`, `grid_x`, `grid_y`.
* `dim_client`: `client`, `sort`, `label_pt`, `short_pt`.
* `dim_modality`: `modality_id`, `sort`, `label_pt`, `short_pt`.
* `dim_size`: `size_id`, `client`, `sort`, `unavailable` (income or size not reported), `label_pt`, `short_pt`.

### Side tables

* `attention_list`: cuts flagged in the latest month, in the order of the site (`position`, by money above the normal range), with portfolio, rate, rate a year before, change, normal range of the change, threshold and excess in points and in reais.
* `backtest_summary`: for each window (`main`, `recent_2024`, `recent_2025`) and method (`rule`, `baseline`, `leading`): months, eligible cuts, cuts without outcome, cuts that worsened, flagged, hits, precision, coverage, base rate and the portfolio-weighted versions.

## Site data (`site/data/`)

| File | Content |
|---|---|
| `facts.json` | Every number quoted in text, with `direction` fields (`up`, `down`, `flat`) for the rise and fall versions of each sentence, and comparison fields (`above`, `below`, `same`) for the backtest. Also `periods` (rate of each period, movers, index, watch list history, backtest by period), `associations` (summary of `lags.json`), `heatmap` (states where the main modality rose) and `national.*.record` (whether the last rate is the highest of the series) |
| `labels.json` | Display labels in Portuguese and English for client types, modalities, size bands and states |
| `national.json` | Last 36 months for Total, PF and PJ: rate, normal range of the level (`range_lo`, `range_hi`), 15-to-90-day ratio, portfolio |
| `history.json` | The whole window, month by month: rate and 15 to 90 day ratio for Total, PF and PJ (`national`), and the Selic target and unemployment rate (`macro`) |
| `periods.json` | Periods (from `data/periods.csv`), events (from `data/events.csv`), the rate of each period for Total, PF, PJ and the five largest modalities of each client type plus `other`, the monthly index with the rate before the pandemic = 100, the size of the watch list month by month, and the backtest inside each period |
| `lags.json` | Lagged association between the 12-month change of the rate and the 12-month change of the Selic target and of unemployment: correlation for each lag from 0 to 18 months, best lag, 90% interval, months used, sensitivity windows and the `stable` flag |
| `states.json` | Each state in the latest month: rate, rate a year before, change, normal range of the change (`band_lo_pp`, `band_hi_pp`), portfolio, share, rank and contribution to the national change |
| `heatmap.json` | State x modality for PF and PJ: rate, change, normal range of the change, portfolio and whether the cell is big enough to rank; the four largest modalities of each client type (`top`) and the rest summed as `other` |
| `decomposition.json` | Rate effect and mix effect in total and by modality, state and size band; size results with the `reclassified` mark |
| `attention.json` | The rule, its sensitivity and every flagged cut in `position` order |
| `backtest.json` | Backtest summary by window, sensitivity, results by year and by month, bootstrap intervals |
| `uf/XX.json` | One file per state for the "your state" section, loaded on demand: the rate over the whole window, change by modality and the state's cuts on the list |

Units: rates in percent; changes in percentage points (keys ending in `_pp`, or `d`); shares, precision, coverage and base rates as fractions from 0 to 1; amounts in reais.

## Periods and events (`data/`)

| File | Columns |
|---|---|
| `periods.csv` | `period_id`, `start_month`, `end_month` (empty for the open period), `label_pt`, `label_en`, `short_pt` and `short_en` (short names drawn on the chart axes and period bands), `starts_with_event` (the `event_id` in `events.csv` that opens the period) |
| `events.csv` | `event_id`, `start_date`, `end_date` (empty when the event has no defined end), `type` (`health`, `interest_rates`, `credit_program`, `regulation`, `market`), `label_pt` and `label_en` (up to four words), `detail_pt`, `detail_en`, `affects` (`PF`, `PJ`, `both`), `importance` (editorial weight: 3 main, 2 secondary, 1 context), `highlight` (1 for the up to five events drawn on the time charts), `source_url` (primary source or reference press) |

## Macro series (SGS, Banco Central)

| Code | Name checked against the SGS metadata service | Use |
|---|---|---|
| 432 | `Taxa de juros - Meta Selic definida pelo Copom` (% a.a., daily) | Value in force on the last day of each month |
| 24369 | `Taxa de desocupação - PNADC` (%, monthly, source IBGE) | PNAD Contínua, moving quarter ending in the month |

## Dictionaries (`data/dictionary/`)

`uf.csv`, `client.csv`, `modality.csv` and `size.csv` map each raw SCR label to a code, an order and display labels in Portuguese and English. `uf.csv` also holds the region, the SGS series codes and the tile-grid position.
