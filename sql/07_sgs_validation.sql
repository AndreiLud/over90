-- 07_sgs_validation: compare the national rates built from SCR.data with the SGS series
-- 21082 (total), 21084 (PF) and 21083 (PJ) of the Banco Central. The SGS series come from
-- Documento 3050 (aggregated accounting data, written-off loans excluded) and SCR.data from
-- Documento 3040 (loan level), so a gap is expected; what matters is that it stays stable.
-- State series (15861 to 15951) use another threshold and the fiscal address, so they are
-- informative only. Variables: sgs_range_alert_pp.

CREATE OR REPLACE TABLE sgs_national_check AS
SELECT q.grp, q.month, q.rate AS scr_rate, s.value AS sgs_rate, q.rate - s.value AS diff_pp
FROM q1_national q
JOIN sgs_series s ON s.uf = 'BR' AND s.grp = q.grp AND s.month = q.month
ORDER BY q.grp, q.month;

CREATE OR REPLACE TABLE sgs_national_summary AS
SELECT
    grp,
    count(*) AS n_months,
    min(month) AS first_month,
    max(month) AS last_month,
    avg(diff_pp) AS mean_diff,
    min(diff_pp) AS min_diff,
    max(diff_pp) AS max_diff,
    max(diff_pp) - min(diff_pp) AS range_diff,
    stddev_samp(diff_pp) AS sd_diff,
    arg_min(month, diff_pp) AS month_min_diff,
    arg_max(month, diff_pp) AS month_max_diff,
    avg(abs(diff_pp)) AS mean_abs_diff,
    max(diff_pp) - min(diff_pp) > getvariable('sgs_range_alert_pp') AS alert
FROM sgs_national_check
GROUP BY grp
ORDER BY grp;

-- The newest SCR.data month, for each of the three groups, against the mean gap of the
-- previous 12 months. A group without SGS data for that month counts as a failure.
CREATE OR REPLACE TABLE sgs_latest_check AS
WITH groups AS (SELECT * FROM (VALUES ('Total'), ('PF'), ('PJ')) t(grp)),
last AS (SELECT max(month) AS month FROM fact_credit)
SELECT
    g.grp,
    (SELECT month FROM last) AS month,
    c.diff_pp,
    (SELECT avg(p.diff_pp) FROM sgs_national_check p
     WHERE p.grp = g.grp AND p.month < (SELECT month FROM last)
       AND p.month >= ((SELECT month FROM last) - INTERVAL 12 MONTH)::DATE) AS mean_prev_12
FROM groups g
LEFT JOIN sgs_national_check c ON c.grp = g.grp AND c.month = (SELECT month FROM last);

CREATE OR REPLACE TABLE sgs_uf_summary AS
SELECT
    r.uf, coalesce(r.client, 'Total') AS grp,
    count(*) AS n_months,
    avg(r.rate - s.value) AS mean_diff,
    min(r.rate - s.value) AS min_diff,
    max(r.rate - s.value) AS max_diff
FROM series_rule r
JOIN sgs_series s ON s.uf = r.uf AND s.grp = coalesce(r.client, 'Total') AND s.month = r.month
WHERE r.level IN ('uf', 'uf_client')
GROUP BY ALL
ORDER BY grp, uf;

INSERT INTO chk_results
SELECT 'sgs_gap_range',
       CASE WHEN count(*) < 3 THEN 'fail' WHEN bool_or(alert) THEN 'alert' ELSE 'pass' END,
       count(*) FILTER (WHERE alert),
       coalesce(string_agg(format('{}: mean {:+.2f} p.p., from {:+.2f} to {:+.2f} (range {:.2f})',
                                  grp, mean_diff, min_diff, max_diff, range_diff), ' / ' ORDER BY grp),
                'no SGS data')
FROM sgs_national_summary;

INSERT INTO chk_results
SELECT 'sgs_gap_latest',
       CASE WHEN count(*) FILTER (WHERE diff_pp IS NULL OR mean_prev_12 IS NULL
                                     OR abs(diff_pp - mean_prev_12) > getvariable('sgs_range_alert_pp')) = 0
            THEN 'pass' ELSE 'fail' END,
       count(*) FILTER (WHERE diff_pp IS NULL OR mean_prev_12 IS NULL
                           OR abs(diff_pp - mean_prev_12) > getvariable('sgs_range_alert_pp')),
       string_agg(CASE WHEN diff_pp IS NULL THEN format('{} {}: no SGS value', grp, strftime(month, '%Y-%m'))
                       ELSE format('{} {}: {:+.2f} p.p. against {:+.2f} in the previous 12 months',
                                   grp, strftime(month, '%Y-%m'), diff_pp, mean_prev_12) END, ' / ' ORDER BY grp)
FROM sgs_latest_check;
