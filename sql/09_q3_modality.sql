-- 09_q3_modality. Question 3: which modalities drive the rise, and how does it change by
-- business size (PJ) or income band (PF)? Latest month against the same month a year earlier.
-- Cells below the minimum portfolio are kept but marked (big_enough = false). Size results
-- touched by borrowers moving between bands are marked (reclassified = true, see 05).

CREATE OR REPLACE TABLE q3_modality AS
SELECT
    r.client, r.modality_id, r.month, r.portfolio,
    r.portfolio / n.portfolio AS share_of_client,
    r.rate, r.prev_rate, r.d_rate, r.rate_1590, r.d_1590,
    r.band_lo, r.band_hi, r.band_n,
    r.d_rate > r.threshold AND r.band_n >= getvariable('min_band_obs') AS above_range,
    r.portfolio >= getvariable('min_portfolio') AND r.prev_portfolio >= getvariable('min_portfolio') AS big_enough
FROM series_rule r
JOIN series n ON n.level = 'client' AND n.client = r.client AND n.month = r.month
WHERE r.level = 'client_modality' AND r.month = (SELECT max(month) FROM fact_credit);

CREATE OR REPLACE TABLE q3_size AS
SELECT
    r.client, r.size_id, r.month, r.portfolio,
    r.portfolio / n.portfolio AS share_of_client,
    r.rate, r.prev_rate, r.d_rate, r.rate_1590, r.d_1590, r.band_lo, r.band_hi, r.band_n,
    r.size_unavailable,
    r.portfolio >= getvariable('min_portfolio') AND r.prev_portfolio >= getvariable('min_portfolio') AS big_enough,
    coalesce(x.reclassified, false) AS reclassified,
    x.moved_12m
FROM series_rule r
JOIN series n ON n.level = 'client' AND n.client = r.client AND n.month = r.month
LEFT JOIN series_reclass x ON x.level = r.level AND x.key = r.key AND x.month = r.month
WHERE r.level = 'client_size' AND r.month = (SELECT max(month) FROM fact_credit);

CREATE OR REPLACE TABLE q3_modality_size AS
SELECT
    r.client, r.modality_id, r.size_id, r.month, r.portfolio, r.rate, r.prev_rate, r.d_rate,
    r.band_lo, r.band_hi, r.band_n, r.size_unavailable,
    r.portfolio >= getvariable('min_portfolio') AND r.prev_portfolio >= getvariable('min_portfolio') AS big_enough,
    coalesce(x.reclassified, false) AS reclassified
FROM series_rule r
LEFT JOIN series_reclass x ON x.level = r.level AND x.key = r.key AND x.month = r.month
WHERE r.level = 'client_modality_size' AND r.month = (SELECT max(month) FROM fact_credit);

-- Heat map: state x modality for each client type.
CREATE OR REPLACE TABLE q3_uf_modality AS
SELECT
    r.uf, r.client, r.modality_id, r.month, r.portfolio, r.rate, r.prev_rate, r.d_rate,
    r.band_lo, r.band_hi, r.band_n,
    r.d_rate > r.threshold AND r.band_n >= getvariable('min_band_obs') AS above_range,
    r.portfolio >= getvariable('min_portfolio') AND r.prev_portfolio >= getvariable('min_portfolio') AS big_enough
FROM series_rule r
WHERE r.level = 'uf_client_modality' AND r.month = (SELECT max(month) FROM fact_credit);
