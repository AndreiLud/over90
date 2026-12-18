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
| `facts.json` | Every number quoted in text, with `direction` fields (`up`, `down`, `flat`) for the rise and fall versions of each sentence, and comparison fields (`above`, `below`, `same`) for the backtest |
| `labels.json` | Display labels in Portuguese and English for client types, modalities, size bands and states |
| `national.json` | Last 36 months for Total, PF and PJ: rate, normal range of the level (`range_lo`, `range_hi`), 15-to-90-day ratio, portfolio |
| `states.json` | Each state in the latest month: rate, rate a year before, change, normal range of the change (`band_lo_pp`, `band_hi_pp`), portfolio, share, rank and contribution to the national change |
| `heatmap.json` | State x modality for PF and PJ: rate, change, normal range of the change, portfolio and whether the cell is big enough to rank |
| `decomposition.json` | Rate effect and mix effect in total and by modality, state and size band; size results with the `reclassified` mark |
| `attention.json` | The rule, its sensitivity and every flagged cut in `position` order |
| `backtest.json` | Backtest summary by window, sensitivity, results by year and by month, bootstrap intervals |
| `uf/XX.json` | One file per state for the "your state" section, loaded on demand |

Units: rates in percent; changes in percentage points (keys ending in `_pp`, or `d`); shares, precision, coverage and base rates as fractions from 0 to 1; amounts in reais.

## Dictionaries (`data/dictionary/`)

`uf.csv`, `client.csv`, `modality.csv` and `size.csv` map each raw SCR label to a code, an order and display labels in Portuguese and English. `uf.csv` also holds the region, the SGS series codes and the tile-grid position.
