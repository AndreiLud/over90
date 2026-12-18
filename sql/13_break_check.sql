-- 13_break_check: did the national rate jump from December 2024 to January 2025, when the new
-- accounting rules began? The December-to-January change is compared with the same change in
-- the other years, because December and January have their own seasonal pattern.

CREATE OR REPLACE TABLE q_break AS
WITH mom AS (
    SELECT grp, month, rate,
           rate - lag(rate) OVER (PARTITION BY grp ORDER BY month) AS d_mom
    FROM q1_national
)
SELECT
    grp,
    year(month) AS year,
    d_mom AS dec_to_jan_pp,
    month = getvariable('break_month') AS is_break,
    month > getvariable('break_month') AS after_break
FROM mom
WHERE month(month) = 1 AND d_mom IS NOT NULL
ORDER BY grp, year;
