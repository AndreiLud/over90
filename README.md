# Over90

Brazil credit delinquency monitor. It shows where the share of loans more than 90 days late is rising, by state, client type, modality and income or size band, with monthly open data from the Banco Central do Brasil (SCR.data).

**Site:** [over90.andreiludescher.com](https://over90.andreiludescher.com) · [Leia em português](README.pt-BR.md)

![The site's opening chart: the over 90 rate of Brazil since June 2016 as a red line, individuals in blue dashes and businesses in black dots, the periods under the years and, below, for comparison, the Selic rate in steps and unemployment on the same % scale; the tip and the reading under the chart follow the mouse](project_docs/img/over90-en.gif)

## Question and answer

**Where is credit delinquency in Brazil rising faster than normal?** In October 2026, 5.1% of the credit portfolio was in loans with an instalment more than 90 days late, the highest level of a series that starts in June 2016: +0.9 points in 12 months, above its normal range. Part of the rise since January 2025 comes from a new accounting rule, which raises the measured rate; before it, the series high was 4.1%, in May 2017. The rate rose in all 27 states.

## Three findings

* **Individuals drive the change.** Individuals: 6.3% (+1.2 points in 12 months), above their normal range. Businesses: 3.1% (+0.4 points), within their normal range.
* **The rate moved, not the make-up of the portfolio.** Of the national change of +0.9 points, +1.0 point comes from the rate within credit groups and −0.1 points from the make-up of the portfolio.
* **Where.** Tocantins (+2.3 points), Maranhão (+2.2 points) and Acre (+2.1 points) had the largest rises. São Paulo weighed most in the national change: 22.2% of it.

## What the site shows

One question per chapter, in reading order. Each chapter has a title with one finding, one chart and closed details (how to read it, the data as a table, the source).

* **1. How much?** The national rate since June 2016 in red, individuals in blue dashes, businesses in black dots, the average before the pandemic, the periods and the main events; below, for comparison, the Selic rate and unemployment on the same % scale.
* **2. Who got worse?** The average rate of individuals and businesses before the pandemic and in the current period; the periods in between are in the table.
* **3. Which credit got worse?** Each type of credit month by month, as a multiple of its own average before the pandemic.
* **4. What drove the rise?** How much each type of credit added to the 12-month change of the rate. The detail “See where the rise comes from” splits the change into the rate within credit groups and the make-up of the portfolio.
* **5. Where?** The 12-month change of each state on a tile map. The detail “See by type of credit” shows the change by state and type of credit.
* **6. And in your state?** The rate of any state since June 2016, against Brazil.
* **7. Do interest rates explain it?** The 12-month changes of the rate and of the Selic rate, with the Selic shifted by the lag at which the two match best, and the same test for unemployment.
* **8. Who to watch now?** The watch list: the share of tracked credit groups on it month by month, the groups with the most overdue balance above their normal, and the full list.
* **9. Does the list work?** The backtest: of the credit groups each criterion flagged, how many got worse the following year, against a draw in the same months.
* **How we did it.** The glossary, the periods and their events, the limits of the numbers and the method step by step.

## Watch list and backtest

A credit group is a state, a client type, a modality and an income or size band. It is tracked when it has at least R$ 500 mn lent in the month and a year earlier, a known income or size band, at least 24 past 12-month changes and a stable portfolio, which does not change more than 1.5 times from one month to the next in 12 months. It goes on the watch list when its 12-month change is above zero and above the 90th percentile of its own past 12-month changes, using only earlier months. In October 2026: 275 of the 1,015 tracked credit groups, with R$ 2.2 tn in loans.

Backtest with monthly signals from Jun 2019 to Dec 2023 (46,375 pairs of tracked credit group and month). A credit group got worse if its rate was higher 12 months later. Each criterion is compared with its own draw in the same months: the share of all tracked credit groups that got worse in the months in which the criterion flagged, weighted by how many groups it flagged in each month. Signals after Dec 2023 are left out of this test, because their following year falls under the new accounting rule.

| Criterion | Got worse, of every 100 flagged | Draw in the same months | Difference | 90% interval of the difference | Verdict |
|---|---:|---:|---:|---|---|
| Arrears of 15 to 90 days | 65.1 | 53.0 | +12.1 points | +4.5 to +15.8 points | above the draw |
| List rule | 51.1 | 46.5 | +4.6 points | −3.6 to +9.0 points | cannot be told apart from the draw |
| Highest rates of the month | 45.5 | 46.5 | −1.0 point | −9.3 to +13.7 points | cannot be told apart from the draw |

List rule: the watch list's rule. Arrears of 15 to 90 days: the same rule on the 15 to 90 day ratio. Highest rates of the month: the tracked credit groups with the highest rate in the month, as many as the list rule flagged. A criterion is above the draw when the whole interval of the difference is above zero.

## How it works

```mermaid
flowchart LR
  zip[SCR.data zips] --> duck[DuckDB: checks, model, rule, backtest]
  sgs[SGS series] --> duck
  duck --> json[site/data JSON]
  duck --> pq[Parquet in the GitHub release dados]
  json --> site[Static site on Cloudflare Workers]
  pq --> pbi[Power BI project]
```

Every rate is a ratio of sums: the overdue balance over the active portfolio, added up before the division at every level. The figures from the data in this README are filled in from `site/data/facts.json` by `src/over90/docs.py` (the download size from `data/manifest.json`), and a test fails when the committed file no longer matches the data.

Two analyses give intervals, and both resample blocks of months, because neighbouring months overlap. The backtest uses a moving block bootstrap over the signal months: blocks of 12 consecutive months that never wrap, 2,000 replications, with the draw recomputed in each one, so each interval is that of the difference itself. The lags between delinquency and the Selic rate (from zero to 18 months, on 12-month changes, never levels) use a circular block bootstrap: blocks of 12 months that wrap from the end of the series to its start, 2,000 replications, with the choice of lag repeated in each one; a separate test shifts the Selic in time, to break the match on purpose, and counts how often a match as strong as the real one appears.

**Power BI.** `powerbi/` holds a Power BI project (PBIP) with the same data. Its semantic model reads the Parquet files of this repository's GitHub release `dados`, which the monthly update rewrites, and two small tables from `site/data/facts.json`, and the report's Checagem page compares the model with the site's numbers. See [powerbi/README.md](powerbi/README.md).

More: [model](project_docs/model.md), [decisions](project_docs/decisions.md), [quality log](project_docs/quality_log.md), [data dictionary](project_docs/data_dictionary.md), [credit memo](project_docs/credit_memo.md), [deploy](DEPLOY.md).

## Reproduce

Python 3.14 and Node 22.19 or later.

```sh
python -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/python run_all.py      # downloads 1.7 GB of zips and rebuilds every output
.venv/bin/python -m pytest -q    # synthetic CSV, no download
npm ci
npx playwright install chromium  # browser for the site tests
npx wrangler dev                 # site on http://127.0.0.1:8787
npx playwright test              # browser tests; starts wrangler dev itself when port 8787 is free
```

## Limitations

* The numbers show association, not cause.
* Since January 2025, a new accounting rule (Res. CMN 4.966) keeps late loans longer on the books, which raises the measured rate gradually. The Banco Central associates about 70% of the rise in the first half of 2025 and about 51% of the rise from December 2024 to December 2025 with it. Twelve-month changes that cross that month are left out of the normal ranges, the lags and the main backtest.
* SCR.data counts loans reported one by one and places each borrower by home address (individuals) or head office (businesses). The official SGS series 21082 (Brazil), 21084 (individuals) and 21083 (businesses) come from the banks' accounts, without loans already written off. Month by month, Brazil's rate computed here minus series 21082 ran from −0.3 to +0.1 points; for businesses the gap reached 0.6 points below the official series, in November 2023. The difference between the month furthest above the official series and the month furthest below it was 0.4 points for Brazil, 0.4 points for individuals and 0.6 points for businesses, above the alert level of 0.3 points for all three (see the quality log).
* Income and size bands get reclassified: 118 large moves in the last 12 months. Credit groups touched by them are marked on the full watch list, not hidden; the cards of the watch list leave them out.
* The Banco Central revises past months, so each update recomputes everything, and the backtest uses today's revised data, not what a lender saw at the time.

## License and credit

Code under the [MIT license](LICENSE). Data from SCR.data, Banco Central do Brasil, under the Open Database License (ODbL) 1.0. The derived data in `site/data/` and in the release `dados` are under the same license (see the `LICENSE.txt` in `site/data/` and in the release).
