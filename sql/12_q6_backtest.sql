-- 12_q6_backtest. Question 6: would the attention rule have worked? For every signal month t,
-- the rule is applied with data up to t only (series_rule already holds that: the normal range
-- at t uses changes before t; eligibility uses t, t - 12 and the months between). Twelve
-- months later we read the outcome: a cut "kept worsening" if its rate at t + 12 is higher
-- than at t.
--   precision = flagged cuts that kept worsening / flagged cuts
--   coverage  = flagged cuts that kept worsening / cuts that kept worsening
--   base rate = cuts that kept worsening / eligible cuts
-- Baseline: the N eligible cuts with the highest rate at t, N = size of the rule's list at t.
-- Leading variant: the same rule applied to the 15-to-90-day overdue ratio.
-- Windows: main (bt_start to bt_end, all outcomes before the 2025 accounting change);
-- recent_2024 (signals in 2024, outcomes under the new rules); recent_2025 (signals in 2025,
-- flagged on changes that compare new-rule months with old-rule months).
-- Eligible cuts that no longer exist 12 months later have no outcome; they are counted apart.
-- The history is the latest version of the data, which includes later revisions.

CREATE OR REPLACE TABLE bt_panel AS
SELECT
    t.key, t.uf, t.client, t.modality_id, t.size_id,
    t.month AS signal_month,
    t.portfolio, t.prev_portfolio, t.size_unavailable, t.stable,
    t.rate, t.d_rate, t.band_hi, t.band_n, t.threshold,
    t.rate_1590, t.d_1590, t.band_hi_1590, t.band_n_1590, t.threshold_1590,
    o.rate AS rate_after,
    o.rate IS NOT NULL AS has_outcome,
    o.rate > t.rate AS worsened
FROM series_rule t
LEFT JOIN series_rule o
  ON o.level = 'cut' AND o.key = t.key
 AND o.month = (t.month + INTERVAL 12 MONTH)::DATE
 AND o.portfolio > 0
WHERE t.level = 'cut';

-- Eligible cuts for one parameter set and one window. mf scales the minimum portfolio.
CREATE OR REPLACE MACRO bt_eligible(mf, w_start, w_end) AS TABLE
SELECT *
FROM bt_panel
WHERE signal_month BETWEEN w_start AND w_end
  AND portfolio >= mf * getvariable('min_portfolio')
  AND prev_portfolio >= mf * getvariable('min_portfolio')
  AND NOT size_unavailable
  AND stable
  AND d_rate IS NOT NULL
  AND band_n >= getvariable('min_band_obs');

-- Flags for one parameter set and one window. tf scales the threshold.
CREATE OR REPLACE MACRO bt_flags(mf, tf, w_start, w_end) AS TABLE
WITH flagged AS (
    SELECT *,
           d_rate > threshold * tf AS f_rule,
           coalesce(band_n_1590 >= getvariable('min_band_obs') AND d_1590 > threshold_1590 * tf, false) AS f_lead
    FROM bt_eligible(mf, w_start, w_end)
    WHERE has_outcome
), sizes AS (
    SELECT signal_month, count(*) FILTER (WHERE f_rule) AS n_rule FROM flagged GROUP BY signal_month
), ranked AS (
    SELECT f.*, row_number() OVER (PARTITION BY f.signal_month ORDER BY f.rate DESC, f.key) AS level_rank
    FROM flagged f
)
SELECT r.*, r.level_rank <= s.n_rule AS f_base
FROM ranked r JOIN sizes s USING (signal_month);

CREATE OR REPLACE MACRO bt_metrics(mf, tf, w_start, w_end) AS TABLE
WITH f AS (SELECT * FROM bt_flags(mf, tf, w_start, w_end)),
methods AS (
    SELECT 'rule' AS method, f_rule AS flag, * FROM f
    UNION ALL SELECT 'baseline', f_base, * FROM f
    UNION ALL SELECT 'leading', f_lead, * FROM f
)
SELECT
    method,
    count(DISTINCT signal_month) AS n_months,
    count(*) AS n_eligible,
    (SELECT count(*) FROM bt_eligible(mf, w_start, w_end) WHERE NOT has_outcome) AS n_without_outcome,
    count(*) FILTER (WHERE worsened) AS n_worsened,
    count(*) FILTER (WHERE flag) AS n_flagged,
    count(*) FILTER (WHERE flag AND worsened) AS n_hits,
    count(*) FILTER (WHERE flag AND worsened) / nullif(count(*) FILTER (WHERE flag), 0) AS precision,
    count(*) FILTER (WHERE flag AND worsened) / nullif(count(*) FILTER (WHERE worsened), 0) AS coverage,
    count(*) FILTER (WHERE worsened) / nullif(count(*), 0) AS base_rate,
    sum(portfolio) FILTER (WHERE flag AND worsened) / nullif(sum(portfolio) FILTER (WHERE flag), 0) AS precision_weighted,
    sum(portfolio) FILTER (WHERE flag AND worsened) / nullif(sum(portfolio) FILTER (WHERE worsened), 0) AS coverage_weighted,
    sum(portfolio) FILTER (WHERE worsened) / nullif(sum(portfolio), 0) AS base_rate_weighted,
    avg(rate_after - rate) FILTER (WHERE flag) AS mean_change_after_flagged,
    avg(rate_after - rate) AS mean_change_after_all
FROM methods
GROUP BY method;

CREATE OR REPLACE TABLE q6_windows AS
SELECT * FROM (VALUES
    ('main', getvariable('bt_start'), getvariable('bt_end')),
    ('recent_2024', getvariable('bt_recent_start'),
        least((getvariable('bt_recent_start') + INTERVAL 11 MONTH)::DATE,
              (SELECT (max(month) - INTERVAL 12 MONTH)::DATE FROM fact_credit))),
    ('recent_2025', (getvariable('bt_recent_start') + INTERVAL 12 MONTH)::DATE,
        (SELECT (max(month) - INTERVAL 12 MONTH)::DATE FROM fact_credit))
) t(bt_window, w_start, w_end);

CREATE OR REPLACE TABLE q6_summary AS
SELECT w.bt_window, w.w_start, w.w_end, m.*
FROM q6_windows w, LATERAL (SELECT * FROM bt_metrics(1.0, 1.0, w.w_start, w.w_end)) m
WHERE w.w_start <= w.w_end;

CREATE OR REPLACE TABLE q6_sensitivity AS
WITH grid AS (
    SELECT mf, tf FROM (VALUES
        (getvariable('sens_lo'), 1.0), (getvariable('sens_hi'), 1.0),
        (1.0, getvariable('sens_lo')), (1.0, getvariable('sens_hi')), (1.0, 1.0)) t(mf, tf)
)
SELECT g.mf AS portfolio_factor, g.tf AS threshold_factor, m.*
FROM grid g, LATERAL (SELECT * FROM bt_metrics(g.mf, g.tf, getvariable('bt_start'), getvariable('bt_end'))) m;

CREATE OR REPLACE TABLE q6_by_year AS
WITH f AS (SELECT * FROM bt_flags(1.0, 1.0, getvariable('bt_start'), getvariable('bt_end')))
SELECT
    year(signal_month) AS signal_year,
    count(*) AS n_eligible,
    count(*) FILTER (WHERE worsened) / count(*) AS base_rate,
    count(*) FILTER (WHERE f_rule) AS n_rule,
    count(*) FILTER (WHERE f_rule AND worsened) / nullif(count(*) FILTER (WHERE f_rule), 0) AS precision_rule,
    count(*) FILTER (WHERE f_base AND worsened) / nullif(count(*) FILTER (WHERE f_base), 0) AS precision_baseline,
    count(*) FILTER (WHERE f_lead) AS n_leading,
    count(*) FILTER (WHERE f_lead AND worsened) / nullif(count(*) FILTER (WHERE f_lead), 0) AS precision_leading
FROM f
GROUP BY signal_year
ORDER BY signal_year;

-- One row per signal month over the whole history with outcomes (used for the bootstrap and
-- for the chart).
CREATE OR REPLACE TABLE q6_months AS
WITH f AS (
    SELECT * FROM bt_flags(1.0, 1.0, getvariable('bt_start'),
                           (SELECT (max(month) - INTERVAL 12 MONTH)::DATE FROM fact_credit))
)
SELECT
    signal_month,
    count(*) AS n_eligible,
    count(*) FILTER (WHERE worsened) AS n_worsened,
    count(*) FILTER (WHERE f_rule) AS n_rule,
    count(*) FILTER (WHERE f_rule AND worsened) AS n_rule_hits,
    count(*) FILTER (WHERE f_base AND worsened) AS n_baseline_hits,
    count(*) FILTER (WHERE f_lead) AS n_leading,
    count(*) FILTER (WHERE f_lead AND worsened) AS n_leading_hits
FROM f
GROUP BY signal_month
ORDER BY signal_month;
