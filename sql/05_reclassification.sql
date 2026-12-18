-- 05_reclassification: months in which portfolio moved between size bands inside the same
-- state, client type and modality, beyond what the group's own growth explains (borrowers
-- reclassified by size or income). Size-band results touched by such a move in the last 12
-- months are marked, because their 12-month change mixes credit quality with relabelling.
-- For each cut: excess move = change of its portfolio minus the change it would have had
-- growing at its group's pace. Excess moves add up to zero inside a group, so half of their
-- absolute sum is the amount that moved between bands.
-- Variables: reclass_min_amount, reclass_min_share, reclass_series_share.

CREATE OR REPLACE TABLE size_moves AS
WITH cut_keys AS (
    SELECT DISTINCT key, uf, client, modality_id, size_id FROM series WHERE level = 'cut'
), months AS (
    SELECT month FROM dim_date WHERE month > (SELECT min(month) FROM dim_date)
), grid AS (
    SELECT k.*, m.month, coalesce(c.portfolio, 0) AS p1, coalesce(b.portfolio, 0) AS p0
    FROM cut_keys k
    CROSS JOIN months m
    LEFT JOIN series c ON c.level = 'cut' AND c.key = k.key AND c.month = m.month
    LEFT JOIN series b ON b.level = 'cut' AND b.key = k.key AND b.month = (m.month - INTERVAL 1 MONTH)::DATE
), grp AS (
    SELECT uf, client, modality_id, month, sum(p1) AS group_p1, sum(p0) AS group_p0
    FROM grid GROUP BY ALL
)
SELECT g.uf, g.client, g.modality_id, g.size_id, g.month, g.p0, g.p1, r.group_p0, r.group_p1,
       (g.p1 - g.p0) - g.p0 * (r.group_p1 / r.group_p0 - 1) AS excess_move
FROM grid g
JOIN grp r USING (uf, client, modality_id, month)
WHERE r.group_p0 > 0 AND (g.p0 > 0 OR g.p1 > 0);

-- A band move counts when it is at least reclass_min_amount and at least reclass_min_share of
-- the band's portfolio in the previous month (or the band did not exist before).
CREATE OR REPLACE TABLE reclass_band_moves AS
SELECT uf, client, modality_id, size_id, month, p0, p1, excess_move
FROM size_moves
WHERE abs(excess_move) >= getvariable('reclass_min_amount')
  AND (p0 = 0 OR abs(excess_move) >= getvariable('reclass_min_share') * p0);

-- One event per group and month with at least one such band move.
CREATE OR REPLACE TABLE reclass_events AS
SELECT m.uf, m.client, m.modality_id, m.month,
       any_value(m.group_p0) AS group_portfolio,
       sum(abs(m.excess_move)) / 2 AS moved,
       sum(abs(m.excess_move)) / 2 / any_value(m.group_p0) AS moved_share
FROM size_moves m
WHERE EXISTS (SELECT 1 FROM reclass_band_moves b
              WHERE b.uf = m.uf AND b.client = m.client AND b.modality_id = m.modality_id AND b.month = m.month)
GROUP BY ALL;

-- For every series with a size band: amount moved in or out of it over the 12 months to t.
CREATE OR REPLACE TABLE series_reclass AS
SELECT s.level, s.key, s.month,
       sum(abs(b.excess_move)) AS moved_12m,
       sum(abs(b.excess_move)) >= getvariable('reclass_series_share') * least(s.portfolio, coalesce(s.prev_portfolio, s.portfolio)) AS reclassified
FROM series_rule s
JOIN reclass_band_moves b
  ON b.client = s.client AND b.size_id = s.size_id
 AND (s.uf IS NULL OR b.uf = s.uf)
 AND (s.modality_id IS NULL OR b.modality_id = s.modality_id)
 AND b.month > (s.month - INTERVAL 12 MONTH)::DATE AND b.month <= s.month
WHERE s.size_id IS NOT NULL
GROUP BY s.level, s.key, s.month, s.portfolio, s.prev_portfolio;
