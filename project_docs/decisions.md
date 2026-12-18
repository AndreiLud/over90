# Decisions

Each entry gives the decision and the reason. Numbers that change every month live in
`quality_log.md` and `site/data/facts.json`, not here.

## Data

* **Source: SCR.data version 2 only.** Version 1 stopped at June 2025 and is no longer updated. Version 2 covers July 2012 to the latest month in one consistent format, so the two versions are never mixed.
* **Window starts in June 2016.** From that month the SCR identifies operations above R$ 200 (before, above R$ 1,000). Starting there keeps one threshold across the whole history used for the normal range and the backtest.
* **Raw files are read straight from the zips.** Each month is copied to `data/interim/current.csv`, read and deleted. The 11 zips take 1.65 GB; unpacked they would take about 11 GB.
* **Amounts are read as `DECIMAL(18,2)`, and an empty quoted amount is a read error.** The identities are computed exactly, then compared with a tolerance of 0.01% of the month's portfolio (`identity_tolerance` in `src/over90/config.py`). The model converts amounts to `DOUBLE`.
* **The history is the latest version of the files.** The Banco Central rewrites past zips, so the backtest uses revised data; a lender at the time saw earlier versions. `data/manifest.json` keeps the size, date and sha256 of every zip used.
* **`numero_de_operacoes` is not used.** It is −1 (masked) in about a quarter of the rows and is not documented in the methodology.
* **Every amount is in reais, as published.** No deflation. The minimum portfolio is nominal, so fewer cuts qualify in early years; the backtest reports how many cuts were eligible each year.

## Grain and labels

* **Names in English, values in Portuguese.** Tables and columns of the model are in English (`client`, `modality_id`, `size_id`, `portfolio`, `delinquent`); category values keep the SCR codes and Portuguese labels, and what the site shows comes from the dictionaries.
* **Grain: month x state x client type x modality x size band.** `segmento` (type of institution), `origem`, `indexador`, `submodalidade` and `cnae_ocupacao` are summed away. They would multiply the rows by 2 to 8 each without serving the six questions.
* **Size band "Indisponível" stays in the totals, the decomposition and the heat map, but never in rankings by size, the attention list or the backtest.** It is a residual (income or size not reported), not a group of clients a lender can act on.
* **Display labels come from `data/dictionary/`, in Portuguese and English.** The raw SCR label is kept only as `label_scr` for the join. A label that is not in the dictionary stops the run.
* **States on a tile grid.** `data/dictionary/uf.csv` stores one cell per state (columns `grid_x`, `grid_y`) so small states keep the same area as large ones.

## Measures

* **Rate = sum of `carteira_inadimplencia` / sum of `carteira_ativa`, in percent.** Always a ratio of sums, at every level.
* **Change = rate now minus rate in the same month a year earlier, in percentage points.** The earlier month is matched by date, never by row position, so a missing month gives no change instead of a wrong one.
* **Normal range of a series at month t = 10th and 90th percentiles of its own 12-month changes before t.** Linear interpolation (`quantile_cont`). At least 24 past changes are needed before a cut can be judged.
* **Threshold = the larger of the 90th percentile and zero.** A cut whose normal range sits below zero is flagged on any rise.
* **Minimum portfolio R$ 500 million, in the month and 12 months before.** It keeps about a third of the cuts and nearly all of the money (see the attention block of `quality_log.md`).
* **Stable portfolio.** A cut is judged only if its portfolio did not change by more than 1.5 times from one month to the next in the 12 months that lead to t. Reason: in São Paulo, a block of about R$ 36 to 46 billion of business loans with low delinquency moved in and out of the "Micro" band (September 2025, March, April and July 2026). The cut's rate then rose because the denominator shrank, not because loans worsened. The guard changes the backtest very little and keeps such cases off the list.
* **Size-band reclassification is marked, not hidden.** `05_reclassification.sql` finds months in which a size or income band gained or lost, beyond its group's own growth, at least R$ 1 billion and 20% of its portfolio. Size results touched by such moves (5% or more of their portfolio in 12 months) carry `reclassified = true`, and the site says so next to them. Income bands of individuals move often (for example when the minimum wage changes or a lender updates incomes), so their 12-month changes mix credit quality with relabelling.

## Accounting change of January 2025

* **Treated as a break.** The Banco Central explains that, under Res. CMN 4.966/2021 and Res. BCB 352/2023, loans in default stay longer in the portfolio before being written off, which raises the share of loans 90+ days late gradually rather than in one month ([monetary policy report, September 2025, box](https://www.bcb.gov.br/content/ri/relatorioinflacao/202509/rpm202509b6p.pdf); [Boletim Regional 2025, note 23](https://www.bcb.gov.br/content/publicacoes/boletimregional/202512/br202512c3p.pdf)).
* **What it changes.** Twelve-month changes ending from January to December 2025 compare months under different rules, so they never enter a normal range. The main backtest ends its signals in December 2023 so that no outcome falls after the change. Signals of 2024 (outcomes under the new rules) and of 2025 (flagged on changes that cross the break) are reported apart and only as description. Charts mark January 2025. The 15-to-90-day ratio is shown next to the 90-day rate because the write-off rule does not touch it directly. The official source calls the effect gradual, so changes ending in 2026 may still carry part of it; the site says so.
* **Jump check.** `13_break_check.sql` compares the December to January change of 2025 with the same change in other years (see `quality_log.md`).

## Attention list and backtest

* **Cards and the Power BI list are ordered by money above the normal range**: (change minus threshold) x portfolio, the same `position` everywhere. Ordering by points alone puts small rural cells with large swings first; ordering by money shows a lender where the excess delinquency is.
* **Exit trigger.** A cut leaves the list when its 12-month change falls back to its threshold, that is, when its rate is at or below the rate of a year before plus the threshold (`exit_rate` in `facts.json`).
* **"Kept worsening" = rate 12 months after the signal higher than at the signal.** Precision, coverage and the base rate (share of all eligible cuts that worsened) are shown together on the site and in `backtest.json`; the READMEs and the credit memo give precision against the base rate.
* **Baseline: the N eligible cuts with the highest rate in the month**, N equal to the size of the rule's list that month.
* **Leading variant: the same rule on the 15-to-90-day overdue ratio.**
* **Pooled metrics.** Counts are added over all signal months before dividing. Metrics weighted by portfolio are reported as a complement. An eligible cut that no longer exists 12 months later has no outcome and is counted apart (`without_outcome`).
* **Uncertainty: moving block bootstrap over signal months**, blocks of 12 months, 2,000 draws, seed 90, 90% intervals. Outcomes of consecutive months overlap, so months are not independent.
* **Sensitivity.** Minimum portfolio and threshold 50% lower and 50% higher, for the current list and for the backtest.

## Decomposition

* **Symmetric shift-share over the finest cells.** Rate effect = sum of (r1 − r0) x (w0 + w1) / 2; mix effect = sum of (w1 − w0) x (r0 + r1) / 2. The two add up exactly to the national change. A cell present in only one of the two months takes the other month's rate, so all of its effect is mix.

## Validation against the SGS

* **Series 21082 (total), 21084 (PF) and 21083 (PJ).** They come from Documento 3050 (aggregated accounting data, written-off loans excluded) and SCR.data from Documento 3040 (loan level), so the levels differ.
* **Gate.** For the newest SCR.data month, each of Total, PF and PJ must have an SGS value, and its gap may not move more than 0.3 p.p. from the mean gap of the previous 12 months, or the update stops (it tries again the next week). The range of the gap over the whole period is recorded and flagged as an alert when above 0.3 p.p.
* **State series 15861 to 15951 are informative only** (27 codes each for PF, PJ and total; see `data/dictionary/uf.csv`). They use clients with at least R$ 1,000 of exposure and the fiscal address.

## Quality gate

* **A failed check writes nothing.** The site and Power BI data are built in a temporary folder and moved into place only after the whole export succeeds; only `quality_log.md` is rewritten when a check fails.
* **New labels.** A label that is not in `data/dictionary/` stops the run. A known label that exists only in part of the window is an alert, so a category the Banco Central opens or closes can be accepted by editing the dictionary.
* **Continuity.** The national portfolio may not move more than 5% from one month to the next (the largest move since 2016 is 2.56%, in March 2020), and a new run may not end in an earlier month than the previous one.
* **Facts follow the sign of the change.** Contributions are ordered in the direction of the national change, so the first state or modality is always the one that pushed the most toward it, whether the rate rises or falls.

## Tools

* **DuckDB 1.5.6, not 2.0.** DuckDB 2.0 needs a CPU with AVX2 (x86-64-v3); 1.5 also runs on older CPUs and is supported until March 2027. The same version runs in the GitHub Actions.
* **Python 3.14.** The newest version with wheels for DuckDB 1.5.6.
* **Parquet with Snappy compression** for Power BI.

## Monthly update

* **A scheduled GitHub Actions run checks the Banco Central server every Monday.** If a zip changed, it rebuilds, runs the tests and the gates and commits to `main`, which publishes the site. Any failed check stops it before the commit. `run_all.py --check-remote` exits with 0 when something changed, 3 when nothing changed and 1 on an error; the workflow treats 3 as a quiet success.
* **The zips are cached between runs** (`actions/cache`, about 1.7 GB). GitHub drops a cache that goes unused for a week, so a run usually downloads every zip again; the cache helps when the Banco Central republishes within a few days.
* **Documents with numbers are templates.** Both READMEs, `credit_memo.md` and the site pages are rendered from `facts.json` by `src/over90/render.py` and `src/over90/docs.py`, with a rise and a fall version of each sentence. The tests render them again and compare with the committed files, so a stale number fails the run.

## Site

* **Static pages rendered in Python.** Jinja2 fills the two pages (Portuguese at `/`, English at `/en/`) from `site/locales/` and `facts.json`; the charts read the JSON files in `site/data/` and draw with D3 7.9.2, loaded only when a chart comes near the screen. No build step, so `site/` is published as it is.
* **Map as a tile grid,** one square per state, so small states such as Sergipe and the Distrito Federal are as easy to read as large ones. The IBGE map mesh was left out.
* **Colours.** A diverging scale with five steps of 0.5 pp on each side, checked for contrast and colour-blind separation; values are always printed next to the colour.
* **Accessibility.** Every chart has a table with the same numbers, tooltips open on keyboard focus, the tile map is one tab stop with arrow keys, and animation runs only when the reader has not asked for reduced motion.

## Licenses

* **Code: MIT** (`LICENSE`).
* **Data: ODbL 1.0.** SCR.data is published under the Open Database License. The files in `site/data/` and `powerbi/data/` are a derived database that is used publicly, so they carry the same license: each folder has a `LICENSE.txt` written by the export, the site footer and both READMEs credit the source, and the code that rebuilds the data from the source is public in the same repository.

## Periods and events

* **Periods change at the start of the pandemic and, since then, at each turn of the Selic cycle** (the first hike after cuts or the first cut after hikes). The pandemic period starts in March 2020, the month of the first credit measures (CMN Resolution 4,782, 17 March 2020), and runs to the first Selic hike; the health emergency itself lasts until May 2022. Every later boundary is a turn read from SGS series 432: March 2021, August 2023, September 2024 and March 2026. The easing cycle that began in October 2016 stays inside "Before the pandemic", so the index base covers every month before the first pandemic measures. Turning points of monetary policy are objective and dated by the Banco Central, so the periods do not depend on the data they describe. A test stops the update when the Selic turns after the start of the last period.
* **The accounting change of January 2025 is an event, not a period.** It falls inside the period of new rate hikes. The last two periods are partly or wholly under the new rule, so the period chart, the index and the "Before the pandemic" support line say so, and the title "rose in each period" is only used when no compared period reaches the change.
* **The rate of a period is a ratio of sums** over all its months (the portfolio-weighted mean of the monthly rates), like every other rate in the project.
* **The index divides each month's rate by the rate before the pandemic** and multiplies by 100, so modalities with very different levels share one scale.
* **Events need a primary source or reference press.** Each date in `data/events.csv` was read on the cited page and checked by a second reading; the detail of each event keeps only what that page says, in the same words in both languages. Labels have up to four words. At most five events are drawn on a time chart (`highlight`); the others appear in the tooltip of their start month and in the method section.
* **Court reorganisations of large firms are context only.** The Banco Central notes ([Relatório de Estabilidade Financeira, September 2016](https://www.bcb.gov.br/content/publicacoes/ref/201609/RELESTAB201609-refPub.pdf)) that loans to firms in court reorganisation are not counted as overdue by law, so cases such as Oi, Odebrecht or Americanas barely show in the over 90 rate of businesses; they move provisions and problem assets instead.

## Rates and jobs

* **12-month changes, never levels.** Two series that both drift up over ten years correlate in levels without any link.
* **Lags from 0 to 18 months.** For each lag, the 12-month change of the over 90 rate in month t is paired with the 12-month change of the Selic target or of unemployment in month t minus the lag. The lag with the largest absolute correlation is reported with the number of months used and a 90% interval from a circular block bootstrap (12-month blocks that wrap from the end to the start, 2,000 draws, seed 90). Each draw repeats the choice of lag, so the interval includes that choice.
* **Test against chance.** 12-month changes are very persistent, so even unrelated series correlate. The macro change series is shifted in a circle by every offset of at least 24 months, which keeps its persistence but breaks its timing, and the whole lag search is repeated; p is the share of shifts that reach the observed largest correlation. The site calls a result an association only when p is at most 0.10 and the interval does not cross zero. On 60 pairs of unrelated random walks, 8 passed, close to the 10% level.
* **Changes that cross January 2025 are left out**, as in the normal range.
* **Stability check.** The same analysis runs on the changes that end before the pandemic and on the changes that start after it ends (and end before 2025), each on its own months only. An association is called stable only if it passes the test against chance and, in both windows, the correlation at the main lag has the same sign with |r| of at least 0.3. The site says when it is not stable.
* **Words.** The site says "coincide with" or "came after", never "because of": an association in time is not evidence of cause.
* **Macro series names are checked on every run** against the SGS metadata service (codes 432 and 24369). A code that starts to mean something else stops the update.
