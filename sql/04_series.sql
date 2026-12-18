-- 04_series: one long table with portfolio and delinquency for every cut the site and the
-- questions use, its 12-month change in percentage points, its normal range and the rule.
-- Rate = sum of delinquent portfolio / sum of portfolio (ratio of sums), in percent.
-- Normal range of a series at month t: 10th and 90th percentiles of its own past 12-month
-- changes, using only months before t and leaving out changes that cross the break.
-- Variables: min_portfolio, band_hi_q, band_lo_q, min_band_obs, max_monthly_jump.

CREATE OR REPLACE TABLE series AS
SELECT
    CASE grouping(uf, client, modality_id, size_id)
        WHEN 15 THEN 'br'
        WHEN 11 THEN 'client'
        WHEN 7  THEN 'uf'
        WHEN 3  THEN 'uf_client'
        WHEN 9  THEN 'client_modality'
        WHEN 10 THEN 'client_size'
        WHEN 8  THEN 'client_modality_size'
        WHEN 1  THEN 'uf_client_modality'
        WHEN 2  THEN 'uf_client_size'
        WHEN 0  THEN 'cut'
    END AS level,
    uf, client, modality_id, size_id,
    concat_ws('|', coalesce(uf, '*'), coalesce(client, '*'), coalesce(modality_id, '*'), coalesce(size_id, '*')) AS key,
    month,
    sum(portfolio) AS portfolio,
    sum(delinquent) AS delinquent,
    sum(overdue_15_90) AS overdue_15_90,
    sum(overdue_90) AS overdue_90,
    sum(problem_assets) AS problem_assets
FROM fact_credit
GROUP BY GROUPING SETS (
    (month),
    (month, client),
    (month, uf),
    (month, uf, client),
    (month, client, modality_id),
    (month, client, size_id),
    (month, client, modality_id, size_id),
    (month, uf, client, modality_id),
    (month, uf, client, size_id),
    (month, uf, client, modality_id, size_id)
);

-- The earlier month is matched by date, never by row position.
CREATE OR REPLACE TABLE series_yoy AS
SELECT
    s.*,
    100 * s.delinquent / nullif(s.portfolio, 0) AS rate,
    100 * s.overdue_15_90 / nullif(s.portfolio, 0) AS rate_1590,
    p.portfolio AS prev_portfolio,
    100 * p.delinquent / nullif(p.portfolio, 0) AS prev_rate,
    100 * p.overdue_15_90 / nullif(p.portfolio, 0) AS prev_rate_1590,
    100 * s.delinquent / nullif(s.portfolio, 0) - 100 * p.delinquent / nullif(p.portfolio, 0) AS d_rate,
    100 * s.overdue_15_90 / nullif(s.portfolio, 0) - 100 * p.overdue_15_90 / nullif(p.portfolio, 0) AS d_1590,
    d.band_valid AND s.portfolio > 0 AND p.portfolio > 0 AS band_valid,
    -- Month-to-month portfolio change as a ratio of at least 1. A series that is missing in
    -- the previous month counts as an unbounded jump.
    CASE WHEN s.month = (SELECT min(month) FROM dim_date) THEN NULL
         WHEN m.portfolio IS NULL OR m.portfolio = 0 OR s.portfolio = 0 THEN 1e9
         ELSE greatest(s.portfolio / m.portfolio, m.portfolio / s.portfolio) END AS jump
FROM series s
JOIN dim_date d ON d.month = s.month
LEFT JOIN series p ON p.level = s.level AND p.key = s.key AND p.month = (s.month - INTERVAL 12 MONTH)::DATE
LEFT JOIN series m ON m.level = s.level AND m.key = s.key AND m.month = (s.month - INTERVAL 1 MONTH)::DATE;

CREATE OR REPLACE TABLE series_band AS
SELECT
    *,
    quantile_cont(CASE WHEN band_valid THEN d_rate END, getvariable('band_hi_q')) OVER w AS band_hi,
    quantile_cont(CASE WHEN band_valid THEN d_rate END, getvariable('band_lo_q')) OVER w AS band_lo,
    count(CASE WHEN band_valid THEN d_rate END) OVER w AS band_n,
    quantile_cont(CASE WHEN band_valid THEN d_1590 END, getvariable('band_hi_q')) OVER w AS band_hi_1590,
    quantile_cont(CASE WHEN band_valid THEN d_1590 END, getvariable('band_lo_q')) OVER w AS band_lo_1590,
    count(CASE WHEN band_valid THEN d_1590 END) OVER w AS band_n_1590,
    -- largest monthly jump over the 12 transitions that lead from t - 12 to t
    max(jump) OVER (PARTITION BY level, key ORDER BY month
                    RANGE BETWEEN INTERVAL 11 MONTH PRECEDING AND CURRENT ROW) AS max_jump_12m
FROM series_yoy
WINDOW w AS (PARTITION BY level, key ORDER BY month ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING);

-- Attention rule, evaluated for every series and month. It is meant for level 'cut':
-- portfolio of at least min_portfolio now and 12 months before, a known size band, enough
-- history, a portfolio without a single-month jump above max_monthly_jump in the 12 months
-- (a sign of borrowers reclassified between size bands or moved between lenders), and a
-- 12-month rise above the top of its own normal range and above zero.
CREATE OR REPLACE TABLE series_rule AS
SELECT
    b.*,
    coalesce(z.unavailable, false) AS size_unavailable,
    coalesce(b.max_jump_12m, 1) <= getvariable('max_monthly_jump') AS stable,
    b.portfolio >= getvariable('min_portfolio')
        AND b.prev_portfolio >= getvariable('min_portfolio')
        AND NOT coalesce(z.unavailable, false)
        AND b.d_rate IS NOT NULL
        AND b.band_n >= getvariable('min_band_obs')
        AND coalesce(b.max_jump_12m, 1) <= getvariable('max_monthly_jump') AS eligible,
    greatest(b.band_hi, 0) AS threshold,
    greatest(b.band_hi_1590, 0) AS threshold_1590
FROM series_band b
LEFT JOIN dim_size z ON z.size_id = b.size_id;

CREATE OR REPLACE TABLE series_rule AS
SELECT
    *,
    eligible AND d_rate > threshold AS flagged,
    eligible AND band_n_1590 >= getvariable('min_band_obs') AND d_1590 > threshold_1590 AS flagged_1590
FROM series_rule;
