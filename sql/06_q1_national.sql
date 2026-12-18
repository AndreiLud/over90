-- 06_q1_national. Question 1: how did the delinquency rate of individuals (PF) and
-- businesses (PJ) move over the last 36 months? National monthly series with the 12-month
-- change and the normal range of the level: the rate 12 months before plus the 10th and
-- 90th percentiles of past 12-month changes. Variables: site_months.

CREATE OR REPLACE TABLE q1_national AS
SELECT
    coalesce(client, 'Total') AS grp,
    month,
    portfolio, delinquent, overdue_15_90, overdue_90, problem_assets,
    rate, rate_1590, prev_rate, d_rate, d_1590,
    band_lo, band_hi, band_n,
    prev_rate + band_lo AS range_lo,
    prev_rate + band_hi AS range_hi,
    100 * problem_assets / portfolio AS rate_problem_assets,
    month > (SELECT max(month) FROM fact_credit) - to_months(getvariable('site_months')) AS in_site_window
FROM series_rule
WHERE level IN ('br', 'client')
ORDER BY grp, month;
