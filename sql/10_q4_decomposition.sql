-- 10_q4_decomposition. Question 4: does the national rise come from worse rates inside the
-- cuts or from a change in the portfolio mix? Shift-share over the finest cells
-- (state x client type x modality x size band), latest month against 12 months before:
--   rate effect = sum over cells of (r1 minus r0) times (w0 plus w1) / 2
--   mix effect  = sum over cells of (w1 minus w0) times (r0 plus r1) / 2
-- where w is the cell's share of the group's portfolio and r its rate. The two parts add up
-- exactly to the change of the group's rate. A cell missing in one of the two months takes
-- the other month's rate, so all of its effect is mix.

CREATE OR REPLACE TABLE q4_cells AS
WITH bounds AS (
    SELECT max(month) AS m1, (max(month) - INTERVAL 12 MONTH)::DATE AS m0 FROM fact_credit
), cells AS (
    SELECT
        key, uf, client, modality_id, size_id,
        coalesce(max(portfolio)  FILTER (WHERE month = (SELECT m0 FROM bounds)), 0) AS p0,
        coalesce(max(delinquent) FILTER (WHERE month = (SELECT m0 FROM bounds)), 0) AS d0,
        coalesce(max(portfolio)  FILTER (WHERE month = (SELECT m1 FROM bounds)), 0) AS p1,
        coalesce(max(delinquent) FILTER (WHERE month = (SELECT m1 FROM bounds)), 0) AS d1
    FROM series
    WHERE level = 'cut' AND month IN ((SELECT m0 FROM bounds), (SELECT m1 FROM bounds))
    GROUP BY ALL
), grouped AS (
    SELECT 'Total' AS grp, * FROM cells
    UNION ALL
    SELECT client AS grp, * FROM cells
), totals AS (
    SELECT grp, sum(p0) AS tp0, sum(p1) AS tp1 FROM grouped GROUP BY grp
), rates AS (
    SELECT
        g.*,
        g.p0 / t.tp0 AS w0,
        g.p1 / t.tp1 AS w1,
        coalesce(100 * g.d0 / nullif(g.p0, 0), 100 * g.d1 / nullif(g.p1, 0)) AS r0,
        coalesce(100 * g.d1 / nullif(g.p1, 0), 100 * g.d0 / nullif(g.p0, 0)) AS r1
    FROM grouped g JOIN totals t USING (grp)
)
SELECT
    *,
    (r1 - r0) * (w0 + w1) / 2 AS rate_effect,
    (w1 - w0) * (r0 + r1) / 2 AS mix_effect
FROM rates;

CREATE OR REPLACE TABLE q4_summary AS
SELECT
    grp,
    100 * sum(d0) / sum(p0) AS rate_before,
    100 * sum(d1) / sum(p1) AS rate_now,
    100 * sum(d1) / sum(p1) - 100 * sum(d0) / sum(p0) AS change_pp,
    sum(rate_effect) AS rate_effect,
    sum(mix_effect) AS mix_effect,
    count(*) AS n_cells
FROM q4_cells
GROUP BY grp
ORDER BY grp;

CREATE OR REPLACE TABLE q4_by_modality AS
SELECT grp, modality_id, sum(rate_effect) AS rate_effect, sum(mix_effect) AS mix_effect,
       sum(rate_effect) + sum(mix_effect) AS total_effect
FROM q4_cells GROUP BY ALL ORDER BY grp, total_effect DESC;

CREATE OR REPLACE TABLE q4_by_uf AS
SELECT grp, uf, sum(rate_effect) AS rate_effect, sum(mix_effect) AS mix_effect,
       sum(rate_effect) + sum(mix_effect) AS total_effect
FROM q4_cells GROUP BY ALL ORDER BY grp, total_effect DESC;

CREATE OR REPLACE TABLE q4_by_size AS
SELECT grp, size_id, sum(rate_effect) AS rate_effect, sum(mix_effect) AS mix_effect,
       sum(rate_effect) + sum(mix_effect) AS total_effect
FROM q4_cells GROUP BY ALL ORDER BY grp, total_effect DESC;

-- The two effects add up to the national change computed independently in q1_national.
INSERT INTO chk_results
WITH cmp AS (
    SELECT s.grp, s.rate_effect + s.mix_effect AS parts, q.d_rate AS national_change
    FROM q4_summary s
    JOIN q1_national q ON q.grp = s.grp AND q.month = (SELECT max(month) FROM fact_credit)
)
SELECT 'decomposition_adds_up',
       CASE WHEN count(*) = (SELECT count(*) FROM q4_summary) AND count(*) > 0
                 AND max(abs(parts - national_change)) < 1e-9 THEN 'pass' ELSE 'fail' END,
       count(*) FILTER (WHERE abs(parts - national_change) >= 1e-9),
       format('rate effect plus mix effect against the national change: largest gap {:.1e} p.p.',
              max(abs(parts - national_change)))
FROM cmp;
