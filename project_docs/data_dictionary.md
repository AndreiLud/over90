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

## Model tables (`powerbi/data/*.parquet`, published in the release `dados`)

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
* `backtest_summary`: for each window (`main`, `recent_2024`, `recent_2025`) and method (`rule`, `baseline`, `leading`): months, eligible cuts, cuts without outcome, cuts that worsened, flagged, hits, precision, coverage, base rate and the portfolio-weighted versions. The same-month draw of each method, which the site compares with, is in `backtest.json` and `facts.json` (see "Backtest" below), not in this table.

### Context tables

* `dim_period`: the periods of `data/periods.csv` in order (`sort`): `period_id`, `start_month`, `end_month` (for the open period, the last month of the data), `is_open`, `label_pt`, `short_pt`, `short_unique_pt`, `starts_with_event`. `label_pt` and `short_unique_pt` are unique; `short_pt` is the short name of the site and repeats ("Juros ↑" and "Juros ↓" twice each), so a visual must not use it as an axis. `short_unique_pt` adds the start year to the repeated names ("Juros ↑ 2021", "Juros ↑ 2024"). Sort the labels by `sort`.
* `dim_month_period`: one row per month of `dim_date`: `month`, `period_id`, `period_sort`. Relate `dim_date[month]` to `dim_month_period[month]` (one to one) and `dim_period[period_id]` to `dim_month_period[period_id]` (one to many), so a period filters the months and, through `dim_date`, the facts.
* `dim_event`: the events of `data/events.csv`: `event_id`, `start_date`, `end_date` (empty when the event has no defined end), `start_month` (first day of the start month, to relate with `dim_date`), `type`, `label_pt`, `detail_pt`, `affects`, `importance`, `highlight`, `source_url`.
* `fact_macro`: one row per month from January 2014 (`macro_start` in `src/over90/config.py`) to the last month of SCR.data: `month`, `selic` (Selic target in force on the last day of the month, % a year, SGS 432), `unemployment` (unemployment rate, %, SGS 24369). The months before June 2016 have no row in `dim_date`; they are there so that 12-month changes and lags of the first months can be computed.
* `dim_modality_group`: the modality groups of the site (see below): `client_modality` (key, for example `PF|emprestimos`), `client`, `modality_id`, `group_id`, `group_sort`, `group_label_pt`, `group_short_pt`. Every modality of each client type belongs to one group, and each `client_modality` appears once. `fact_credit` has no such column: add it in Power Query (`Table.AddColumn(fact_credit, "client_modality", each [client] & "|" & [modality_id], type text)`) or as a calculated column (`client_modality = fact_credit[client] & "|" & fact_credit[modality_id]`), then relate `dim_modality_group[client_modality]` to `fact_credit[client_modality]` (one to many).

## Site data (`site/data/`)

| File | Content |
|---|---|
| `facts.json` | Every number quoted in text, with `direction` fields (`up`, `down`, `flat`) for the rise and fall versions of each sentence, and comparison fields (`above`, `below`, `same`) for the backtest. Also `periods` (rate of each period, movers, index, watch list history, backtest by period), `associations` (summary of `lags.json`), `heatmap` (states where each modality group rose or fell, read by the heat map detail of chapter 5, "Onde?", and the main modality of the older keys), `national.*.record` (whether the last rate is the highest of the series), `modality_groups` and the keys listed under "Modality groups" and "Other derived numbers" below |
| `labels.json` | Display labels in Portuguese and English for client types, modalities, size bands and states, and `modality_groups` |
| `national.json` | Last 36 months for Total, PF and PJ: rate, normal range of the level (`range_lo`, `range_hi`), 15-to-90-day ratio, portfolio |
| `history.json` | Month by month: rate and 15 to 90 day ratio for Total, PF and PJ over the whole window (`national`), and the Selic target and unemployment rate from `macro_first_month` (January 2014) to the last month of SCR.data (`macro`); `excluded_first` and `excluded_last` are the first and last month of the 12-month changes that compare two accounting rules (left out of the normal ranges, the lags and the backtest) |
| `periods.json` | Periods (from `data/periods.csv`), events (from `data/events.csv`), the rate of each period for Total, PF, PJ and the five largest modalities of each client type plus `other` (`groups`, `rates`, `index`, kept as they were), the same by modality group (`group_rates`, `group_index`), the monthly index with the rate before the pandemic = 100, the size of the watch list month by month, and the backtest inside each period |
| `lags.json` | Lagged association between the 12-month change of the rate and the 12-month change of the Selic target and of unemployment: correlation for each lag from 0 to 18 months, best lag, 90% interval, months used, test against chance (`p_value`, `shifts`, `n_as_strong`), sensitivity windows (each with `n_as_strong` and `shifts`), the `stable` flag, the checks without the pandemic `no_pandemic` and `no_pandemic_full`, and the check without the changes under the new accounting rule `no_new_rule` (see "Other derived numbers") |
| `states.json` | Each state in the latest month: rate, rate a year before, change, normal range of the change (`band_lo_pp`, `band_hi_pp`), portfolio, share, rank among the states big enough to rank (`rank`) and contribution to the national change; also `pre_pandemic_rate`, `rank_change` and `n_ranked` (see below) and the base period (`pre_pandemic.start`, `pre_pandemic.end`) |
| `heatmap.json` | State x modality for PF and PJ: rate, change, normal range of the change, portfolio and whether the cell is big enough to rank; the four largest modalities of each client type (`top`) and the rest summed as `other`; the same columns by modality group (`groups`, `group_cells`, `group_national`) |
| `decomposition.json` | Rate effect and mix effect in total and by modality, state and size band; size results with the `reclassified` mark; the same by modality group (`by_group`) |
| `attention.json` | The rule, its sensitivity and every flagged cut in `position` order; each cut also carries its modality group (`group`) |
| `backtest.json` | Backtest summary by window (with the same-month draw of each method, `draw`, and `precision_minus_draw`), sensitivity, results by year and by month, intervals from the moving block bootstrap over signal months (`ci_main`) |
| `uf/XX.json` | One file per state for chapter 6, "E no seu estado?" ("And in your state?"), loaded on demand: the rate over the whole window, change by modality and by modality group (`groups`), the state's cuts on the list, and `meta` (see below) |

Units: rates in percent; changes in percentage points (keys ending in `_pp`, or `d`); shares, precision, coverage and base rates as fractions from 0 to 1; amounts in reais. Floats keep 4 decimals, except these, which keep 8 so that the number on screen is rounded once, from the exact value: every fraction from 0 to 1 that is shown as a percent (any key named `share`, `precision`, `coverage`, `base_rate` or `draw`, alone or as part of a name such as `share_of_client`, `typical_share`, `precision_weighted` or `draw_leading`, at any depth; the share column of `heatmap.json` `national` and `group_national`; the share column of `periods.json` `watch_list`); `facts.backtest` (with `facts.backtest.main.ci` and its copy `backtest.json` `ci_main`) and `facts.periods.backtest_by_period` (also `periods.json` `backtest`); and the correlations and p-values of `lags.json` and `facts.associations`. With 4 decimals a share of 0.3294646 would be written 0.3295 and shown as 33,0% instead of 32,9%.

### Modality groups

One set, names and order of modalities for every screen. For each client type: the four largest modalities by portfolio in the last month, in that order, leaving out the SCR modality "Outros créditos" (`outros`), and then one group `outras` ("Outras", "Other") with every other modality, "Outros créditos" included. Settings: `modality_named_groups`, `modality_other_id`, `modality_rest_id` in `src/over90/config.py`; code in `src/over90/groups.py`. A group's numbers are ratios of sums over its members; a named group has one member, so its numbers are those of the modality. The rule reads the last month, so an update can change the set: each full run compares the new groups with those in the `labels.json` of the previous run and records the check `modality_groups_same` in `quality_log.md` (`alert` when ids or order changed; the run is not stopped).

| Key | Meaning |
|---|---|
| `labels.json` `modality_groups.{PF,PJ}` | Ordered list of groups: `id`, `sort`, `label_pt`, `label_en`, `short_pt`, `short_en`, `members` (modality ids) |
| `facts.modality_groups` | `month`; per client type (`pf`, `pj`): `order` (group ids), `portfolio` and `share` of each group in the client type's portfolio (by id), `rest_share` (share of `outras`), `other_credit_share` (share of "Outros créditos" alone) and `other_credit_above_fourth` (true when "Outros créditos" alone is larger than the fourth named group) |
| `facts.modalities.{pf,pj}.groups` | Each group in order: `group`, `rate`, `prev_rate`, `change_pp`, `direction`, `share`, `contribution_pp` (rate effect plus mix effect, the group's part of the client type's 12-month change), `contribution_direction`, `rate_effect_pp`, `mix_effect_pp`, `above_range`, `big_enough` |
| `facts.modalities.{pf,pj}.groups_by_contribution`, `groups_by_contribution_named` | Group ids from the largest contribution in the direction of the client type's change; the second list without `outras` |
| `facts.modalities.{pf,pj}.n_groups`, `n_groups_up`, `n_groups_down`, `n_groups_flat` | Number of groups, and of groups whose own rate rose, fell or stayed the same in 12 months as the change reads on screen with one decimal (a change shown as 0,0 counts as the same; up + down + flat = `n_groups`) |
| `facts.heatmap.{pf,pj}.lead_group` | The named group with the largest contribution in the direction of the client type's change |
| `facts.heatmap.{pf,pj}.by_group.<group>` | `n_states` (states big enough to rank: portfolio of at least R$ 500 million now and a year before), `n_up`, `n_down`, `n_flat` (among them, the 12-month change rose, fell or stayed the same as it reads on the heat map, with one decimal: a change shown as 0,0, including an exact zero, counts in `n_flat`; up + down + flat = `n_states`); `n_states_all`, `n_up_all`, `n_down_all`, `n_flat_all` (the same over every state with a change) |
| `facts.periods.movers_by_group.{pf,pj}` | `groups` (each group: rate of the first and last period, `change_pp`, `ratio`), `worst` and `best` (largest and smallest change, among all groups), `worst_named` and `best_named` (the same without `outras`), `n_worse`, `n` |
| `facts.periods.index_by_group` | `month`, `base_period_id` (id of the period whose rate is the base of the index, 100; `base_period_id` in `src/over90/config.py`), `groups` (client, group, index and rate in the last month, from the highest index), `n_above_100`, `n_above_shown`, `n_groups`, and `by_client.{PF,PJ}` with `n_above_100`, `n_above_shown`, `n_groups`, `top` and `top_named`. `n_above_shown` counts the groups whose index reads above 1,0 times on screen (index / 100 with one decimal, half away from zero: 101.03 reads 1,0 and does not count) |
| `periods.json` `group_rates` | Rows `[client, group, period, rate, rate_1590, months]`; group `""` is the client type (or `Total`) as a whole |
| `periods.json` `group_index` | Rows `[client, group, month, index, rate]`, index with the rate before the pandemic = 100 |
| `heatmap.json` `groups`, `group_cells`, `group_national` | Group ids in order per client type; per client type, state and group the cell `[rate, d, band_lo_pp, band_hi_pp, portfolio, big_enough, above_range]` (normal range from the group's own past changes, as for any series); per `client\|group` the country `[rate, d, share, big_enough]` |
| `decomposition.json` `by_group` | Per client type and group, in order: `rate_effect`, `mix_effect`, `total_effect`, `rate`, `prev_rate`, `d_rate`, `portfolio`, `share` |
| `uf/XX.json` `groups` | The state's groups: `client`, `group`, `rate`, `d`, `band_lo_pp`, `band_hi_pp`, `portfolio`, `big_enough`, `above_range` |
| `attention.json` `cuts[].group` | The modality group of the cut's modality |

### Other derived numbers

| Key | Meaning |
|---|---|
| `facts.national.{total,pf,pj}.pre_rule_max` | `rate`, `month`: the highest monthly rate before the accounting change month (January 2025) |
| `facts.national.{total,pf,pj}.record_1590` | `rate`, `month`: the highest 15 to 90 day ratio of the series; `is_series_high`: whether the last month is that high |
| `facts.periods.watch_list_history.typical_share`, `typical_n_months` | Median of the monthly share of eligible cuts on the list, and the number of months in it, leaving out the months whose 12-month change crosses the accounting change (as for the peak) |
| `facts.periods.watch_list_history.low_month`, `low_share` | The lowest monthly share of eligible cuts on the list after the peak month (same months as the peak: without those whose 12-month change crosses the accounting change; the first month on a tie) |
| `facts.periods.backtest_by_period[].precision_baseline` | Share of the groups with the highest rates of the month (as many as the rule flagged) that got worse in the following 12 months, for the signal months of the period |
| `facts.states` `n_flat`; `facts.states.pf`, `facts.states.pj` | The total keeps its keys at the top level (`n`, `n_up`, `n_down`, `n_above_range`, `top`, `bottom`, `largest_contribution`); `pf` and `pj` have the same keys for individuals and businesses. `n_up`, `n_down` and `n_flat` count the states big enough to rank whose 12-month change rose, fell or stayed the same as it reads on the map with one decimal (up + down + flat = `n`). `top` and `bottom` are the three largest and smallest changes; `largest_contribution` is the state that pushed most toward that client type's change, with `share_of_change` = its contribution over the client type's change |
| `facts.associations.bootstrap` | Settings of the circular block bootstrap (blocks of consecutive months that wrap from the end of the series to its start) behind every interval of the lags (`ci_low`, `ci_high`, `lag_low`, `lag_high`): `level` (share of replications inside the interval, 0.9), `replications` (2,000) and `block_months` (12); from `lag_level`, `lag_reps` and `lag_block` in `src/over90/config.py`. Also in `lags.json` |
| `facts.meta.source_published` | Day the Banco Central last changed a SCR.data file used by the run: the newest `Last-Modified` among the yearly zips of `data/manifest.json` that reach the site window, `YYYY-MM-DD` in UTC; `null` without a manifest |
| `facts.sgs.codes` | Codes of the official SGS series the national rate is checked against: `total` 21082, `pf` 21084, `pj` 21083 (`SGS_NATIONAL` in `src/over90/config.py`) |
| `facts.attention.share_of_all` | Flagged cuts over all cuts with a portfolio in the last month (also in `attention.json` `rule`) |
| `facts.associations.<series>.<group>.n_as_strong` | How many circular shifts of the macro series reached the observed largest absolute correlation in the test against chance (`p_value` = (`n_as_strong` + 1) / (`shifts` + 1)); also in each `sensitivity` window, with its `shifts` |
| `facts.associations.<series>.<group>.no_pandemic` | The same lag search without the 12-month changes of the rate that end in the pandemic period (`excluded_first`, `excluded_last`, from `data/periods.csv`), and without those that cross the accounting change as always: `r` and `best_lag` (best lag of the cut), `n_months`, `r_at_main_lag` (r of the cut at the main lag). No interval or test against chance. Also in `lags.json` `groups.<series>.<group>` |
| `facts.associations.<series>.<group>.no_pandemic_full` | The stricter check: the same lag search without every 12-month change of the rate that has a pandemic month at either end, that is, the changes that end from the first month of the pandemic period to 12 months after its last month (`excluded_first`, `excluded_last`), and without those that cross the accounting change. Same keys as `no_pandemic`; also in `lags.json` |
| `facts.associations.<series>.<group>.no_new_rule` | The same lag search without the 12-month changes of the rate that end from 12 months after the accounting change to the last month (`excluded_first`, January 2026; `excluded_last`, the last month), on top of those that cross the change, which are always left out; so only changes that end before January 2025 remain. Keys as in `no_pandemic`; also in `lags.json`. Absent while the data end less than a year after the change |
| `states.json` `states.<UF>.<Total,PF,PJ>.pre_pandemic_rate` | Rate of the state over the period before the pandemic (June 2016 to February 2020, the period `pre_pandemic` of `data/periods.csv`, found by its id, `base_period_id` in `src/over90/config.py`; the same base as the index), ratio of sums |
| `states.json` `states.<UF>.<Total,PF,PJ>.rank_change`, `n_ranked` | Rank of the state's 12-month change among all states with a change (1 = largest rise; ties share a rank), and how many were ranked |
| `uf/XX.json` `meta` | Per group (`Total`, `PF`, `PJ`): `rate`, `prev_rate`, `d`, `rank`, `rank_change`, `n_ranked`, `pre_pandemic_rate`; and `pre_pandemic` (`start`, `end`) |

### Backtest

The site compares each criterion (`rule`, the list's rule; `baseline`, the cuts with the highest rates of the month, as many as the rule flagged; `leading`, the same rule on the 15 to 90 day ratio) with its own same-month draw: the sum over signal months of flagged × worsened / eligible, divided by the sum of flagged. It is the hit rate of a choice at random made in the same months and in the same numbers as the criterion; the rule and the baseline flag the same number of cuts each month, so they share one draw. The pooled base rate (`base_rate`, worsened over eligible with every month added together) keeps its keys. Code in `src/over90/backtest_ci.py`; the reason is in `decisions.md`. Fractions from 0 to 1, with 8 decimals.

| Key | Meaning |
|---|---|
| `facts.backtest.<window>.draw_rule`, `draw_baseline`, `draw_leading` | Same-month draw of each criterion in the window (`main`, `recent_2024`, `recent_2025`), next to the pooled `base_rate`; `null` when the criterion flagged nothing |
| `facts.backtest.<window>.rule_vs_draw`, `baseline_vs_draw`, `leading_vs_draw` | `above`, `below` or `same`: the criterion's precision against its draw, `same` within 0.005 (half a point), as the `*_vs_base` keys |
| `facts.backtest.main.rule_minus_draw`, `baseline_minus_draw`, `leading_minus_draw` | Verdict from the 90% interval of the difference to the draw: `above_zero` (the whole interval above zero), `below_zero` or `includes_zero`, as `rule_minus_base` |
| `facts.backtest.main.ci.metrics.draw_rule`, `draw_baseline`, `draw_leading`, `rule_minus_draw`, `baseline_minus_draw`, `leading_minus_draw` | `estimate`, `low`, `high`: the draws and the differences precision minus draw with their 90% intervals, from the same moving block bootstrap as the other metrics (12-month blocks, 2,000 replications, seed 90; the draw is recomputed in each replication, so the interval is that of the paired difference). Also in `backtest.json` `ci_main` |
| `backtest.json` `summary[].draw`, `precision_minus_draw` | For each window and method, the method's same-month draw (the value of `facts.backtest.<window>.draw_<method>`) and the precision minus it, next to `base_rate` |
| `facts.periods.backtest_by_period[]` `draw_rule`, `draw_baseline`, `draw_leading`, `rule_minus_draw`, `baseline_minus_draw`, `leading_minus_draw` | The same for the signal months of each period inside the main window (estimates). Also in `periods.json` `backtest` |
| `facts.periods.backtest_by_period[].ci` | The moving block bootstrap of the period: `level`, `block_months` (12, or the number of months when fewer), `replications`, `resampled` and `metrics` (every metric of `facts.backtest.main.ci.metrics`, with `estimate`, `low`, `high`). A period with 12 signal months or fewer fits a single block, so every replication repeats it: `resampled` is false and `low` and `high` are `null` |

## Periods and events (`data/`)

| File | Columns |
|---|---|
| `periods.csv` | `period_id`, `start_month`, `end_month` (empty for the open period), `label_pt`, `label_en` (the names on every screen), `short_pt` and `short_en` (short names for narrow screens), `starts_with_event` (the `event_id` in `events.csv` that opens the period) |
| `events.csv` | `event_id`, `start_date`, `end_date` (empty when the event has no defined end), `type` (`health`, `interest_rates`, `credit_program`, `regulation`, `market`), `label_pt` and `label_en` (up to four words), `detail_pt`, `detail_en`, `affects` (`PF`, `PJ`, `both`), `importance` (editorial weight: 3 main, 2 secondary, 1 context), `highlight` (1 for the up to five events drawn on the time charts), `source_url` (primary source or reference press) |

## Macro series (SGS, Banco Central)

| Code | Name checked against the SGS metadata service | Use |
|---|---|---|
| 432 | `Taxa de juros - Meta Selic definida pelo Copom` (% a.a., daily) | Value in force on the last day of each month |
| 24369 | `Taxa de desocupação - PNADC` (%, monthly, source IBGE) | PNAD Contínua, moving quarter ending in the month |

## Dictionaries (`data/dictionary/`)

`uf.csv`, `client.csv`, `modality.csv` and `size.csv` map each raw SCR label to a code, an order and display labels in Portuguese and English. `uf.csv` also holds the region, the SGS series codes and the tile-grid position.
