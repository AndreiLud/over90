# Quality log

Every run of `run_all.py` rewrites the block between the two markers. Status `fail` stops the
run before the site and Power BI data are written (only this file is rewritten), and the
monthly update publishes nothing. Status `alert` and
`info` are recorded and explained in the notes below the block.

<!-- auto:start -->
## Last run: data through 2026-10

| Check | Status | Count | Detail |
|---|---|---|---|
| `rows_read` | pass | 0 | 125 files, 33985454 rows read |
| `no_missing_values` | pass | 0 | rows with an empty date or amount |
| `identities` | pass | 0 | largest monthly gap as share of the portfolio: maturity buckets 0.00e+00, overdue buckets 0.00e+00, a vencer plus vencida 6.47e-07 (tolerance 1e-04) |
| `delinquent_not_above_portfolio` | pass | 0 | rows where carteira_inadimplencia > carteira_ativa |
| `no_negative_values` | pass | 0 | rows with any negative amount |
| `no_empty_categories` | pass | 0 | rows with an empty category |
| `no_duplicates_raw_grain` | pass | 0 | repeated rows on the nine category columns within a month |
| `operations_count` | info | 0 | numero_de_operacoes is −1 (masked) in 9402380 of 33985454 rows; not used by the project |
| `month_matches_file` | pass | 0 | months whose data_base differs from the month in the file name |
| `all_months_present` | pass | 0 | 125 months, 2016-06 to 2026-10 |
| `portfolio_continuity` | pass | 0 | largest month-to-month change of the national portfolio: +2.56% in 2020-03 (limit 5%) |
| `states_all` | pass | 0 | the 27 states of the dictionary in every month and no other value |
| `labels_in_dictionary` | pass | 0 | every client type, modality and size label is known |
| `labels_stable_model` | pass | 0 | state, client type, modality and size labels are spelled the same in every month |
| `labels_stable_other` | info | 10 | indexador: `TCR/TRFC` (87 months) / segmento: `Fintech` (90 months) / segmento: `Instituição de pagamento` (106 months) / submodalidade: `ARO - adiantamento de receitas orçamentárias` (9 months) / submodalidade: `Aquisição de bens com interveniência - veículos autom.` (70 months) / submodalidade: `Capital de giro com teto rotativo` (114 months) / submodalidade: `Cartão de crédito - não migrado` (114 months) / submodalidade: `Financiamentos agroindustriais` (112 months) / submodalidade: `Industrialização` (112 months) / submodalidade: `Outros direitos creditórios descontados` (122 months) |
| `no_duplicates_model_grain` | pass | 0 | 416615 rows in fact_credit |
| `model_keeps_all_amounts` | pass | 10 | portfolio summed over the panel: staged R$ 606416028391806.50, model R$ 606416028391816.88; rows without a month: 0 |
| `sgs_gap_range` | alert | 3 | PF: mean +0.05 p.p., from −0.09 to +0.32 (range 0.42) / PJ: mean −0.25 p.p., from −0.60 to +0.00 (range 0.60) / Total: mean −0.10 p.p., from −0.26 to +0.11 (range 0.37) |
| `sgs_gap_latest` | pass | 0 | PF 2026-10: +0.21 p.p. against +0.18 in the previous 12 months / PJ 2026-10: −0.21 p.p. against −0.20 in the previous 12 months / Total 2026-10: +0.00 p.p. against +0.00 in the previous 12 months |
| `decomposition_adds_up` | pass | 0 | rate effect plus mix effect against the national change: largest gap 4.1e-15 p.p. |
| `modality_groups_same` | pass | 0 | same groups and order as the previous run: PF: emprestimos, imobiliario, rural, financiamentos, outras; PJ: emprestimos, financiamentos, exportacao, rural, outras |

### National rate against the SGS (SCR.data minus SGS, p.p.)

| Group | Months | Mean | Lowest (month) | Highest (month) | Range | Range above 0.3 p.p. |
|---|---|---|---|---|---|---|
| PF | 125 | +0.05 | −0.09 (2020-10) | +0.32 (2026-05) | 0.42 | yes |
| PJ | 125 | −0.25 | −0.60 (2023-11) | +0.00 (2018-03) | 0.60 | yes |
| Total | 125 | −0.10 | −0.26 (2023-11) | +0.11 (2026-04) | 0.37 | yes |

Yearly mean of the gap (p.p.):

| Year | Total | PF | PJ |
|---|---|---|---|
| 2016 | −0.08 | +0.14 | −0.27 |
| 2017 | −0.07 | +0.06 | −0.21 |
| 2018 | +0.01 | +0.08 | −0.07 |
| 2019 | −0.12 | +0.06 | −0.30 |
| 2020 | −0.14 | +0.01 | −0.24 |
| 2021 | −0.11 | −0.01 | −0.18 |
| 2022 | −0.14 | −0.01 | −0.28 |
| 2023 | −0.17 | −0.01 | −0.39 |
| 2024 | −0.18 | +0.00 | −0.44 |
| 2025 | −0.04 | +0.07 | −0.15 |
| 2026 | +0.02 | +0.21 | −0.21 |

### Attention rule in the latest month

3421 cuts with portfolio; 1015 eligible (91.5% of the portfolio); 90 left out for an unstable portfolio; 275 flagged (28.6% of the portfolio).

### Size-band reclassification events (moves between size bands inside one state, client type and modality)

| Month | State | Client | Modality | Moved (R$ billion) | Share of the group |
|---|---|---|---|---|---|
| 2026-10 | DF | PF | `emprestimos` | 7.8 | 18% |
| 2026-10 | SP | PJ | `emprestimos` | 7.0 | 2% |
| 2026-10 | DF | PF | `imobiliario` | 4.6 | 12% |
| 2026-10 | SP | PF | `emprestimos` | 1.7 | 0% |
| 2026-10 | GO | PF | `emprestimos` | 1.3 | 2% |
| 2026-10 | DF | PJ | `emprestimos` | 1.0 | 4% |
| 2026-09 | SP | PF | `emprestimos` | 3.4 | 1% |
| 2026-09 | SP | PJ | `outros` | 2.5 | 2% |
| 2026-09 | SP | PF | `financiamentos` | 2.0 | 2% |
| 2026-09 | DF | PF | `emprestimos` | 1.2 | 3% |
| 2026-08 | SP | PF | `emprestimos` | 4.8 | 1% |
| 2026-08 | SP | PF | `financiamentos` | 2.5 | 2% |
| 2026-08 | RS | PF | `rural` | 1.6 | 2% |
| 2026-08 | DF | PF | `emprestimos` | 1.1 | 3% |
| 2026-07 | SP | PJ | `emprestimos` | 43.4 | 9% |

685 events since the start of the window (the 15 most recent are listed).

### December to January change of the national rate (p.p.)

| Year | Total | PF | PJ |
|---|---|---|---|
| 2017 | +0.03 | +0.04 | +0.00 |
| 2018 | +0.17 | +0.19 | +0.13 |
| 2019 | +0.07 | +0.09 | +0.03 |
| 2020 | +0.13 | +0.13 | +0.11 |
| 2021 | +0.05 | +0.06 | +0.02 |
| 2022 | +0.16 | +0.22 | +0.05 |
| 2023 | +0.16 | +0.15 | +0.13 |
| 2024 | +0.08 | +0.03 | +0.12 |
| 2025 (first month of the new accounting rules) | +0.30 | +0.31 | +0.25 |
| 2026 (new rules) | +0.32 | +0.37 | +0.20 |

### State series against the SGS regional series (informative)

Different scope: the regional series count clients with at least R$ 1,000 of exposure and use the fiscal address; SCR.data counts operations above R$ 200 and uses the residence or head office.

| Group | States | Mean gap | Smallest state mean | Largest state mean |
|---|---|---|---|---|
| PF | 27 | +0.33 | +0.11 | +0.66 |
| PJ | 27 | +0.01 | −0.24 | +0.52 |
| Total | 27 | +0.20 | +0.05 | +0.39 |
<!-- auto:end -->

## Notes and decisions

* `rows_read`: every line of every file becomes a row. Required. Reason: a silent parsing loss would change every total.
* `no_missing_values`: no empty date or amount. Required. An empty quoted amount already stops the read; this catches unquoted empty values, which would otherwise be skipped by the sums.
* `identities`: maturity buckets add up to `carteira_a_vencer`, the two overdue buckets to `carteira_vencida`, and both to `carteira_ativa`, within 0.01% of the month's portfolio. Required. Reason: it is the methodology's own definition; a break means the file changed. In practice the maturity and overdue buckets add up exactly; a vencer plus vencida differs from `carteira_ativa` in 8 months, by at most R$ 2.1 million (September 2016, 6.5e-07 of that month's portfolio), far below the tolerance.
* `delinquent_not_above_portfolio`, `no_negative_values`, `no_empty_categories`: required. Reason: impossible values.
* `no_duplicates_raw_grain`: no two rows share the nine category columns in a month. `no_duplicates_model_grain`: one row per key after the mapping. Required.
* `operations_count`: `numero_de_operacoes` is −1 in about a quarter of the rows. Not used, recorded as info. Reason: the methodology does not document the mask and the project needs only amounts.
* `month_matches_file`, `all_months_present`: required. Reason: the 12-month change and the normal range need every month.
* `portfolio_continuity`: the national portfolio may not move more than 5% from one month to the next. Required. Reason: a partly published month or a file that lost rows would show up here first.
* `states_all`: the 27 states of `data/dictionary/uf.csv` in every month and no other value. No other value has ever appeared.
* `labels_in_dictionary`: every state, client type, modality and size label is known, spelled exactly as in the dictionary. Required. A new spelling stops the monthly update until the dictionary is updated.
* `labels_stable_model`: known labels that exist only in part of the window. Alert. Reason: a category the Banco Central opens or closes should be reviewed, not block every run.
* `labels_stable_other`: labels of the columns the model sums away (segment, sub-modality, indexer) that appear only in part of the window. Info. New institution types (Fintech, Instituição de pagamento) and new sub-modalities appear over time; they do not split any series of the model.
* `model_keeps_all_amounts`: the portfolio summed over the whole panel is the same before and after the label joins (within R$ 1,000 of rounding on more than R$ 600 trillion summed) and no row lost its month. Required. The count column shows the gap in reais.
* `sgs_gap_range`: alert, documented, does not stop the update. The two sources differ by design (Documento 3050 aggregated accounting data without written-off loans, against Documento 3040 loan-level data above R$ 200). The yearly table shows the PJ gap widening from 2021 to 2024 and narrowing in 2025, and the PF gap rising in 2026. The alert reads the range of the gap (largest minus smallest month) against 0.3 points; it is a different measure from the gate of `sgs_gap_latest`, which uses the same 0.3 points. The method chapter of the site gives the lowest and highest gap of each group and says that the difference between them passed the alert level; the READMEs give the same numbers.
* `sgs_gap_latest`: for the newest month, each group must have an SGS value and its gap may not move more than 0.3 points from the mean of the previous 12 months. Required. Reason: a sudden change points to a problem in the new file; a missing SGS value means the comparison cannot be made yet.
* `decomposition_adds_up`: rate effect plus mix effect, computed over the cells, equals the national change computed separately in `q1_national`. Required.
* December to January table: the change from December 2024 to January 2025 is larger than in any year from 2017 to 2024, and January 2026 shows a similar change. Decision: treat January 2025 as a break, as the Banco Central's own analysis does (see `decisions.md`). Reason: the official source describes a gradual effect, and the jump test alone cannot separate it from a new seasonal pattern.
* Size-band reclassification events: moves of borrowers between size or income bands inside a state, client type and modality. They are frequent among individuals' income bands in 2025 and 2026. Size results touched by them are marked on the site and in `facts.json`: the full watch list marks the credit groups touched, and its cards leave them out. The attention rule also leaves out cuts with an unstable portfolio.
