-- 11_q5_attention. Question 5: which cuts (state x client type x modality x size band) go on
-- the attention list in the latest month? Rule (see 04_series): portfolio of at least
-- min_portfolio now and 12 months before, known size band, stable portfolio, at least
-- min_band_obs past changes, and a 12-month rise above the 90th percentile of the cut's own
-- past 12-month changes and above zero. The list is ordered by the money above the normal
-- range: (change minus threshold) times portfolio.
-- Sensitivity: minimum portfolio and threshold times sens_lo and sens_hi.
-- Variables: min_portfolio, min_band_obs, max_monthly_jump, sens_lo, sens_hi.

-- reclassified marks cuts touched by moves between size bands in the 12 months (see 05); they
-- stay on the list, with a note on the site.
CREATE OR REPLACE TABLE q5_list AS
SELECT
    r.key, r.uf, r.client, r.modality_id, r.size_id, r.month,
    r.portfolio, r.prev_portfolio, r.rate, r.prev_rate, r.d_rate, r.band_lo, r.band_hi, r.band_n, r.threshold,
    r.d_rate - r.threshold AS excess_pp,
    (r.d_rate - r.threshold) / 100 * r.portfolio AS excess_reais,
    r.rate_1590, r.d_1590, r.flagged_1590, r.max_jump_12m,
    coalesce(x.reclassified, false) AS reclassified,
    row_number() OVER (ORDER BY (r.d_rate - r.threshold) * r.portfolio DESC, r.key) AS position
FROM series_rule r
LEFT JOIN series_reclass x ON x.level = r.level AND x.key = r.key AND x.month = r.month
WHERE r.level = 'cut' AND r.month = (SELECT max(month) FROM fact_credit) AND r.flagged
ORDER BY position;

CREATE OR REPLACE TABLE q5_counts AS
SELECT
    count(*) FILTER (WHERE portfolio > 0) AS n_cuts,
    count(*) FILTER (WHERE eligible) AS n_eligible,
    count(*) FILTER (WHERE portfolio >= getvariable('min_portfolio') AND prev_portfolio >= getvariable('min_portfolio')
                       AND NOT size_unavailable AND band_n >= getvariable('min_band_obs') AND NOT stable) AS n_unstable,
    count(*) FILTER (WHERE flagged) AS n_flagged,
    count(*) FILTER (WHERE flagged_1590) AS n_flagged_1590,
    count(*) FILTER (WHERE flagged AND flagged_1590) AS n_flagged_both,
    sum(portfolio) FILTER (WHERE eligible) / sum(portfolio) AS share_eligible,
    sum(portfolio) FILTER (WHERE flagged) / sum(portfolio) AS share_flagged
FROM series_rule
WHERE level = 'cut' AND month = (SELECT max(month) FROM fact_credit);

CREATE OR REPLACE TABLE q5_sensitivity AS
WITH grid AS (
    SELECT mf, tf
    FROM (VALUES (getvariable('sens_lo')), (1.0), (getvariable('sens_hi'))) a(mf),
         (VALUES (getvariable('sens_lo')), (1.0), (getvariable('sens_hi'))) b(tf)
), flags AS (
    SELECT g.mf, g.tf, r.key
    FROM grid g
    JOIN series_rule r
      ON r.level = 'cut' AND r.month = (SELECT max(month) FROM fact_credit)
     AND r.portfolio >= g.mf * getvariable('min_portfolio')
     AND r.prev_portfolio >= g.mf * getvariable('min_portfolio')
     AND NOT r.size_unavailable
     AND r.stable
     AND r.band_n >= getvariable('min_band_obs')
     AND r.d_rate > r.threshold * g.tf
)
SELECT
    g.mf AS portfolio_factor,
    g.tf AS threshold_factor,
    count(f.key) AS n_flagged,
    count(f.key) FILTER (WHERE f.key IN (SELECT key FROM q5_list)) AS n_also_in_base,
    (SELECT count(*) FROM q5_list) AS n_base
FROM grid g LEFT JOIN flags f ON f.mf = g.mf AND f.tf = g.tf
GROUP BY ALL
ORDER BY portfolio_factor, threshold_factor;
