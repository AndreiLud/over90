# Credit memo: three credit groups to watch

Data through October 2026. Source: SCR.data, Banco Central do Brasil. A credit group is a state, a client type, a modality and an income or size band; the names below are those of the site's watch list.

## Context

The national over 90 rate is 5.1% (+0.9 points in 12 months, above its normal range). Individuals: 6.3% (+1.2 points). Businesses: 3.1% (+0.4 points). The watch list has 275 of the 1,015 tracked credit groups, with R$ 2.2 tn in loans, 28.6% of all credit.

## The three credit groups with the most money above their normal range

| | Credit group | Rate now | A year before | Change | Normal range of the change | Amount above normal | Leaves the list at |
|---|---|---:|---:|---:|---|---:|---:|
| 1 | Minas Gerais, loans, earning over 20 minimum wages | 12.7% | 7.0% | +5.7 points | −2.0 to +1.3 points | R$ 853 mn | 8.3% |
| 2 | Goiás, rural credit, earning over 20 minimum wages | 10.8% | 7.1% | +3.6 points | −0.3 to +2.2 points | R$ 847 mn | 9.4% |
| 3 | Maranhão, rural credit, earning over 20 minimum wages | 25.3% | 16.0% | +9.3 points | −1.2 to +2.4 points | R$ 666 mn | 18.5% |

* **1. Minas Gerais.** Loans of R$ 19 bn. Arrears of 15 to 90 days also above normal: the criterion that did better in the backtest.
* **2. Goiás.** Loans of R$ 59 bn. Arrears of 15 to 90 days not above normal.
* **3. Maranhão.** Loans of R$ 9.8 bn. Arrears of 15 to 90 days not above normal.

## Exit trigger

A credit group leaves the list when its rate falls to the rate a year earlier plus the top of its normal range (last column, at this month's values). It also leaves if its loans fall below R$ 500 mn or swing more than 1.5 times from one month to the next.

## How far to trust the signal

Backtest with signals from Jun 2019 to Dec 2023; a credit group got worse if its rate was higher 12 months later. Each criterion is compared with its own draw in the same months: the share of all tracked credit groups that got worse in the months in which it flagged, weighted by how many it flagged.

* Arrears of 15 to 90 days: 65.1% got worse (41.5% to 80.7%); draw in the same months 53.0%; difference +12.1 points (+4.5 to +15.8 points), above the draw.
* List rule: 51.1% got worse (24.8% to 72.3%); draw in the same months 46.5%; difference +4.6 points (−3.6 to +9.0 points), cannot be told apart from the draw.
* Highest rates of the month: 45.5% got worse (23.1% to 75.3%); draw in the same months 46.5%; difference −1.0 point (−9.3 to +13.7 points), cannot be told apart from the draw.

Intervals of 90% from a moving block bootstrap over the signal months: blocks of 12 consecutive months, 2,000 replications.

Arrears of 15 to 90 days also did better than the list rule, by +14.1 points (interval +7.6 to +19.8 points). 141 of the 275 credit groups on the list are flagged by both.

## Recommendation

* Use the list to choose which portfolios to review first, not to price or cut credit on its own.
* Start with credit groups flagged by both criteria; credit group 1 is one of them.
* Review each credit group monthly against its exit trigger.
* Read rises that cross January 2025 with care: the new accounting rule (Res. CMN 4.966) keeps late loans longer on the books.
