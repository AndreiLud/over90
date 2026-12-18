-- 02_quality: checks over the staged panel. Each check writes one row to chk_results with
-- status 'pass', 'fail' (stops the run and the monthly update), 'alert' or 'info' (recorded
-- and explained in project_docs/quality_log.md).
-- Variables: dict_dir, uf_csv, first_month, identity_tolerance, max_monthly_portfolio_change.

CREATE OR REPLACE TABLE dict_uf AS
SELECT * FROM read_csv(getvariable('uf_csv'), delim = ';', header = true, all_varchar = true);
CREATE OR REPLACE TABLE dict_client AS
SELECT * FROM read_csv(getvariable('dict_dir') || '/client.csv', delim = ';', header = true, all_varchar = true);
CREATE OR REPLACE TABLE dict_modality AS
SELECT * FROM read_csv(getvariable('dict_dir') || '/modality.csv', delim = ';', header = true, all_varchar = true);
CREATE OR REPLACE TABLE dict_size AS
SELECT * FROM read_csv(getvariable('dict_dir') || '/size.csv', delim = ';', header = true, all_varchar = true);

CREATE OR REPLACE TABLE chk_results (check_id VARCHAR, status VARCHAR, n_bad BIGINT, detail VARCHAR);

-- Every data row was read: rows read equal lines in the file minus the header.
INSERT INTO chk_results
WITH per_source AS (
    SELECT source, sum(n_rows) AS n_read, any_value(n_rows_expected) AS n_expected
    FROM chk_month GROUP BY source
)
SELECT 'rows_read',
       CASE WHEN count(*) > 0 AND count(*) FILTER (WHERE n_read IS DISTINCT FROM n_expected) = 0 THEN 'pass' ELSE 'fail' END,
       count(*) FILTER (WHERE n_read IS DISTINCT FROM n_expected),
       format('{} files, {} rows read', count(*), sum(n_read))
FROM per_source;

-- No empty amount and no empty date.
INSERT INTO chk_results
SELECT 'no_missing_values',
       CASE WHEN sum(n_null_values) = 0 THEN 'pass' ELSE 'fail' END,
       sum(n_null_values), 'rows with an empty date or amount'
FROM chk_month;

-- Methodology identities, as a share of the month's portfolio.
INSERT INTO chk_results
WITH rel AS (
    SELECT month,
           id_a_vencer_sum_abs / portfolio AS r1,
           id_vencida_sum_abs / portfolio AS r2,
           id_ativa_sum_abs / portfolio AS r3
    FROM chk_month
)
SELECT 'identities',
       CASE WHEN greatest(max(r1), max(r2), max(r3)) <= getvariable('identity_tolerance') THEN 'pass' ELSE 'fail' END,
       count(*) FILTER (WHERE greatest(r1, r2, r3) > getvariable('identity_tolerance')),
       format('largest monthly gap as share of the portfolio: maturity buckets {:.2e}, overdue buckets {:.2e}, '
              || 'a vencer plus vencida {:.2e} (tolerance {:.0e})',
              max(r1), max(r2), max(r3), getvariable('identity_tolerance'))
FROM rel;

INSERT INTO chk_results
SELECT 'delinquent_not_above_portfolio',
       CASE WHEN sum(n_delinquent_above) = 0 THEN 'pass' ELSE 'fail' END,
       sum(n_delinquent_above), 'rows where carteira_inadimplencia > carteira_ativa'
FROM chk_month;

INSERT INTO chk_results
SELECT 'no_negative_values',
       CASE WHEN sum(n_negative) = 0 THEN 'pass' ELSE 'fail' END,
       sum(n_negative), 'rows with any negative amount'
FROM chk_month;

INSERT INTO chk_results
SELECT 'no_empty_categories',
       CASE WHEN sum(n_empty_keys) = 0 THEN 'pass' ELSE 'fail' END,
       sum(n_empty_keys), 'rows with an empty category'
FROM chk_month;

INSERT INTO chk_results
SELECT 'no_duplicates_raw_grain',
       CASE WHEN sum(n_duplicates) = 0 THEN 'pass' ELSE 'fail' END,
       sum(n_duplicates), 'repeated rows on the nine category columns within a month'
FROM chk_month;

INSERT INTO chk_results
SELECT 'operations_count',
       CASE WHEN sum(n_ops_invalid) = 0 THEN 'info' ELSE 'fail' END,
       sum(n_ops_invalid),
       format('numero_de_operacoes is -1 (masked) in {} of {} rows; not used by the project',
              sum(n_ops_masked), sum(n_rows))
FROM chk_month;

-- Each monthly file holds only its own month.
INSERT INTO chk_results
SELECT 'month_matches_file',
       CASE WHEN count(*) FILTER (WHERE strftime(month, '%Y%m') IS DISTINCT FROM regexp_extract(source, 'scrdata_(\d{6})', 1)) = 0
            THEN 'pass' ELSE 'fail' END,
       count(*) FILTER (WHERE strftime(month, '%Y%m') IS DISTINCT FROM regexp_extract(source, 'scrdata_(\d{6})', 1)),
       'months whose data_base differs from the month in the file name'
FROM chk_month
WHERE regexp_matches(source, '^scrdata_\d{6}\.csv$');

-- All months present, from the first month of the window to the last month published.
INSERT INTO chk_results
WITH expected AS (
    SELECT m::DATE AS month
    FROM generate_series(getvariable('first_month'),
                         (SELECT date_trunc('month', max(month)) FROM chk_month), INTERVAL 1 MONTH) t(m)
), missing AS (
    SELECT e.month FROM expected e
    WHERE NOT EXISTS (SELECT 1 FROM chk_month c WHERE date_trunc('month', c.month) = e.month)
)
SELECT 'all_months_present',
       CASE WHEN count(*) = 0 AND (SELECT count(*) FROM expected) > 0 THEN 'pass' ELSE 'fail' END,
       count(*),
       coalesce(string_agg(strftime(month, '%Y-%m'), ', '),
                format('{} months, {} to {}', (SELECT count(*) FROM expected),
                       (SELECT strftime(min(month), '%Y-%m') FROM expected),
                       (SELECT strftime(max(month), '%Y-%m') FROM expected)))
FROM missing;

-- The national portfolio moves smoothly from month to month. A partly published month or a
-- file that lost rows would break this.
INSERT INTO chk_results
WITH national AS (
    SELECT date_trunc('month', month) AS month, sum(portfolio)::DOUBLE AS portfolio
    FROM stg_fact GROUP BY 1
), changes AS (
    SELECT month, portfolio / lag(portfolio) OVER (ORDER BY month) - 1 AS change FROM national
)
SELECT 'portfolio_continuity',
       CASE WHEN coalesce(max(abs(change)), 0) <= getvariable('max_monthly_portfolio_change') THEN 'pass' ELSE 'fail' END,
       count(*) FILTER (WHERE abs(change) > getvariable('max_monthly_portfolio_change')),
       format('largest month-to-month change of the national portfolio: {:+.2f}% in {} (limit {:.0f}%)',
              100 * arg_max(change, abs(change)), strftime(arg_max(month, abs(change)), '%Y-%m'),
              100 * getvariable('max_monthly_portfolio_change'))
FROM changes WHERE change IS NOT NULL;

-- Every state of the dictionary (the 27 states) in every month, and nothing else.
INSERT INTO chk_results
WITH per_month AS (
    SELECT month,
           count(DISTINCT label) FILTER (WHERE label IN (SELECT uf FROM dict_uf)) AS n_known,
           string_agg(DISTINCT label, ',') FILTER (WHERE label NOT IN (SELECT uf FROM dict_uf)) AS unknown
    FROM stg_labels WHERE dim = 'uf' GROUP BY month
)
SELECT 'states_all',
       CASE WHEN count(*) FILTER (WHERE n_known <> (SELECT count(*) FROM dict_uf) OR unknown IS NOT NULL) = 0 THEN 'pass' ELSE 'fail' END,
       count(*) FILTER (WHERE n_known <> (SELECT count(*) FROM dict_uf) OR unknown IS NOT NULL),
       coalesce(string_agg(DISTINCT unknown, ','),
                format('the {} states of the dictionary in every month and no other value', (SELECT count(*) FROM dict_uf)))
FROM per_month;

-- Every label used by the model is in the dictionary, spelled exactly the same.
INSERT INTO chk_results
WITH used AS (
    SELECT DISTINCT 'cliente' AS dim, client AS label FROM stg_fact
    UNION SELECT DISTINCT 'modalidade', modality FROM stg_fact
    UNION SELECT DISTINCT 'porte', client || '/' || size FROM stg_fact
), known AS (
    SELECT 'cliente' AS dim, raw AS label FROM dict_client
    UNION SELECT 'modalidade', raw FROM dict_modality
    UNION SELECT 'porte', client || '/' || raw FROM dict_size
)
SELECT 'labels_in_dictionary',
       CASE WHEN count(*) = 0 THEN 'pass' ELSE 'fail' END, count(*),
       coalesce(string_agg(dim || ': ' || label, ' / '), 'every client type, modality and size label is known')
FROM (SELECT * FROM used EXCEPT SELECT * FROM known);

-- Labels that exist only in part of the window. For the model's own columns this is an alert
-- (a category the Banco Central opened or closed; spelling changes are caught above); for the
-- columns summed away it is information.
INSERT INTO chk_results
WITH n_months AS (SELECT count(DISTINCT month) AS n FROM stg_labels),
partial AS (
    SELECT dim, label, count(DISTINCT month) AS months
    FROM stg_labels GROUP BY dim, label
    HAVING count(DISTINCT month) < (SELECT n FROM n_months)
)
SELECT 'labels_stable_model',
       CASE WHEN count(*) = 0 THEN 'pass' ELSE 'alert' END, count(*),
       coalesce(string_agg(dim || ': `' || label || '` (' || months || ' months)', ' / ' ORDER BY dim, label),
                'state, client type, modality and size labels are spelled the same in every month')
FROM partial
WHERE dim IN ('uf', 'cliente', 'modalidade', 'porte');

INSERT INTO chk_results
WITH n_months AS (SELECT count(DISTINCT month) AS n FROM stg_labels),
partial AS (
    SELECT dim, label, count(DISTINCT month) AS months
    FROM stg_labels GROUP BY dim, label
    HAVING count(DISTINCT month) < (SELECT n FROM n_months)
)
SELECT 'labels_stable_other',
       'info', count(*),
       coalesce(string_agg(dim || ': `' || label || '` (' || months || ' months)', ' / ' ORDER BY dim, label),
                'all other labels appear in every month')
FROM partial
WHERE dim NOT IN ('uf', 'cliente', 'modalidade', 'porte');
