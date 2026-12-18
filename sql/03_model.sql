-- 03_model: star schema. fact_credit at the grain month x state x client type x modality x
-- size band, with dimensions for date, state (with region), client type, modality and size band.
-- Amounts are in reais. Variables: break_month.

CREATE OR REPLACE TABLE dim_uf AS
SELECT uf, name, region_id, region_pt, region_en,
       grid_x::INTEGER AS grid_x, grid_y::INTEGER AS grid_y,
       sgs_pf::INTEGER AS sgs_pf, sgs_pj::INTEGER AS sgs_pj, sgs_total::INTEGER AS sgs_total
FROM dict_uf;

CREATE OR REPLACE TABLE dim_client AS
SELECT id AS client, sort::INTEGER AS sort, label_pt, label_en, short_pt, short_en FROM dict_client;

CREATE OR REPLACE TABLE dim_modality AS
SELECT id AS modality_id, sort::INTEGER AS sort, label_pt, label_en, short_pt, short_en, raw AS label_scr
FROM dict_modality;

CREATE OR REPLACE TABLE dim_size AS
SELECT id AS size_id, client, sort::INTEGER AS sort, unavailable::BOOLEAN AS unavailable,
       label_pt, label_en, short_pt, short_en, raw AS label_scr
FROM dict_size;

CREATE OR REPLACE TABLE fact_credit AS
SELECT
    date_trunc('month', f.month)::DATE AS month,
    f.uf,
    c.id AS client,
    m.id AS modality_id,
    s.id AS size_id,
    f.portfolio::DOUBLE      AS portfolio,
    f.delinquent::DOUBLE     AS delinquent,
    f.overdue_15_90::DOUBLE  AS overdue_15_90,
    f.overdue_90::DOUBLE     AS overdue_90,
    f.problem_assets::DOUBLE AS problem_assets,
    f.n_rows
FROM stg_fact f
JOIN dict_client c ON c.raw = f.client
JOIN dict_modality m ON m.raw = f.modality
JOIN dict_size s ON s.client = f.client AND s.raw = f.size
ORDER BY month, uf, client, modality_id, size_id;

-- A 12-month change ending in month m compares m with the same month a year before. Changes
-- ending from the break month to 11 months later compare months under the new accounting
-- rules with months under the old ones, so they are left out of the normal range.
CREATE OR REPLACE TABLE dim_date AS
WITH months AS (
    SELECT m::DATE AS month
    FROM generate_series((SELECT min(month) FROM fact_credit), (SELECT max(month) FROM fact_credit),
                         INTERVAL 1 MONTH) t(m)
)
SELECT
    month,
    year(month) AS year,
    month(month) AS month_num,
    strftime(month, '%Y-%m') AS month_key,
    month >= getvariable('break_month') AS after_break,
    month >= (SELECT min(month) FROM fact_credit) + INTERVAL 12 MONTH AS has_yoy,
    month >= (SELECT min(month) FROM fact_credit) + INTERVAL 12 MONTH
        AND NOT (month >= getvariable('break_month')
                 AND month < getvariable('break_month') + INTERVAL 12 MONTH) AS band_valid
FROM months;

INSERT INTO chk_results
SELECT 'no_duplicates_model_grain',
       CASE WHEN count(*) = count(DISTINCT (month, uf, client, modality_id, size_id)) THEN 'pass' ELSE 'fail' END,
       count(*) - count(DISTINCT (month, uf, client, modality_id, size_id)),
       format('{} rows in fact_credit', count(*))
FROM fact_credit;

-- Nothing lost in the label joins: the portfolio summed over the whole panel is the same.
INSERT INTO chk_results
WITH totals AS (
    SELECT (SELECT sum(portfolio) FROM stg_fact)::DOUBLE AS staged,
           (SELECT sum(portfolio) FROM fact_credit) AS model,
           (SELECT count(*) FROM fact_credit WHERE month IS NULL) AS null_months
)
SELECT 'model_keeps_all_amounts',
       CASE WHEN abs(staged - model) <= 1000 AND null_months = 0 THEN 'pass' ELSE 'fail' END,
       round(abs(staged - model))::BIGINT + null_months,
       format('portfolio summed over the panel: staged R$ {:.2f}, model R$ {:.2f}; rows without a month: {}',
              staged, model, null_months)
FROM totals;
