-- 08_q2_uf. Question 2: which states rose the most, in percentage points, against the same
-- month of the previous year, with the size of each state's portfolio next to it. Only states
-- above the minimum portfolio (now and a year before) are ranked.

CREATE OR REPLACE TABLE q2_uf AS
WITH base AS (
    SELECT
        r.uf,
        coalesce(r.client, 'Total') AS grp,
        r.month, r.portfolio, r.prev_portfolio,
        r.portfolio / n.portfolio AS share_of_national,
        r.rate, r.prev_rate, r.d_rate, r.rate_1590, r.d_1590,
        r.band_lo, r.band_hi, r.band_n,
        r.band_n >= getvariable('min_band_obs') AND r.d_rate > r.threshold AS above_range,
        r.portfolio >= getvariable('min_portfolio') AND r.prev_portfolio >= getvariable('min_portfolio') AS big_enough
    FROM series_rule r
    JOIN series n
      ON n.month = r.month
     AND n.level = CASE WHEN r.client IS NULL THEN 'br' ELSE 'client' END
     AND n.key = CASE WHEN r.client IS NULL THEN '*|*|*|*' ELSE '*|' || r.client || '|*|*' END
    WHERE r.level IN ('uf', 'uf_client')
      AND r.month = (SELECT max(month) FROM fact_credit)
)
SELECT *,
       CASE WHEN big_enough THEN rank() OVER (PARTITION BY grp, big_enough ORDER BY d_rate DESC) END AS rank_rise
FROM base
ORDER BY grp, rank_rise;
