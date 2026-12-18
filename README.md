# Over90

Brazil credit delinquency monitor. It shows where loans more than 90 days late are rising, by state, client type, modality and size, with monthly open data from the Banco Central do Brasil (SCR.data).

**Site:** [over90.andreiludescher.com](https://over90.andreiludescher.com) · [Leia em português](README.pt-BR.md)

![Opening chart of the site: delinquency for Brazil, individuals and businesses since 2016, with the periods, the main events, the Selic rate and unemployment](project_docs/img/over90-en.gif)

## Question and answer

**Where is credit delinquency in Brazil rising faster than normal?** In October 2026, 5.1% of all credit had a payment more than 90 days late, the highest level of a series that starts in 2016: +0.9 pp in 12 months and above its normal range. The rate rose in all 27 states.
## Three findings

* **Individuals drive the change.** Individuals: 6.3% (+1.2 pp), above their normal range. Businesses: 3.1% (+0.4 pp), within their normal range.
* **Rates moved, not the mix.** Of the +0.9 pp national change, +1.04 pp comes from rates within segments and −0.10 pp from the portfolio mix.
* **Where.** Tocantins (+2.3 pp), Maranhão (+2.2 pp) and Acre (+2.1 pp) had the largest rises. São Paulo, with 30% of the credit, accounts for 22% of the national change.

## Alert rule and backtest

A segment (state, client type, modality and size) goes on the watch list when it has at least R$ 500 mn in stable loans and its 12-month change is above the 90th percentile of its own past 12-month changes (and above zero), using only earlier months. In October 2026: 275 of 1,015 eligible segments, with R$ 2.23 tn in loans.

Backtest with monthly signals from Jun 2019 to Dec 2023 (46,375 segment-months). A hit is a rate higher 12 months later.

| Signal | Precision | 90% interval |
|---|---:|---|
| Every eligible segment (base rate) | 48.3% | 37.0% to 61.9% |
| Over 90 rule | 51.1% | 24.8% to 72.3% |
| Highest rates, same list size | 45.5% | 23.1% to 75.3% |
| Same rule on the 15 to 90 day ratio | 65.1% | 41.5% to 80.7% |

The over 90 rule does not beat the base rate: the gap is +2.8 pp (interval −13.2 to +10.5 pp).
The same rule on loans 15 to 90 days late does better, by +14.1 pp over the over 90 rule (interval +7.6 to +19.8 pp).
Intervals come from a moving block bootstrap with 12-month blocks.

## How it works

```mermaid
flowchart LR
  zip[SCR.data zips] --> duck[DuckDB: checks, model, rule, backtest]
  sgs[SGS series] --> duck
  duck --> json[site/data JSON]
  duck --> pq[powerbi/data Parquet]
  json --> site[Static site on Cloudflare Workers]
  pq --> pbi[Power BI project]
```

More: [model](project_docs/model.md), [decisions](project_docs/decisions.md), [quality log](project_docs/quality_log.md), [data dictionary](project_docs/data_dictionary.md), [credit memo](project_docs/credit_memo.md).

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
npx playwright test              # browser tests, with wrangler dev running
```

## Limitations

* The numbers show association, not cause.
* Since January 2025, a new accounting rule (Res. CMN 4.966) keeps late loans longer on the books. The Banco Central attributes 51% of the 2025 rise to it. Changes that cross that month are left out of the normal range calculation and of the main backtest.
* SCR.data counts operations above R$ 200 and places each one by the borrower's address. SGS series 21082 uses other criteria: the mean gap is −0.10 pp, and it varies by 0.37 pp over the period (above the 0.3 pp alert, see the quality log).
* Income and size bands get reclassified: 118 large moves in the last 12 months. Segments touched by them are marked, not hidden.
* The Banco Central revises past months, so each update recomputes everything.

## License and credit

Code under the [MIT license](LICENSE). Data from SCR.data, Banco Central do Brasil, under the Open Database License (ODbL) 1.0. The derived data in `site/data/` and `powerbi/data/` are under the same license (see `LICENSE.txt` in each folder).
