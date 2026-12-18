-- 01_stage_month: read one SCR.data CSV (or the test fixture) with explicit types, record
-- row-level checks and add the rows, summed to the model grain, to stg_fact.
-- Format found in the files: UTF-8 with BOM, ';' separator, every field quoted, decimal
-- comma, values in reais with cents. An empty quoted amount is a read error
-- (allow_quoted_nulls = false); an unquoted empty value is counted in n_null_values.
-- Variables: csv_path, source_name, expected_rows.

CREATE OR REPLACE TEMP TABLE raw_month AS
SELECT *
FROM read_csv(
    getvariable('csv_path'),
    delim = ';', quote = '"', escape = '"', header = true, auto_detect = false,
    decimal_separator = ',', encoding = 'utf-8', strict_mode = true, allow_quoted_nulls = false,
    columns = {
        'data_base': 'DATE', 'uf': 'VARCHAR', 'segmento': 'VARCHAR', 'cliente': 'VARCHAR',
        'cnae_ocupacao': 'VARCHAR', 'porte': 'VARCHAR', 'modalidade': 'VARCHAR',
        'submodalidade': 'VARCHAR', 'origem': 'VARCHAR', 'indexador': 'VARCHAR',
        'numero_de_operacoes': 'BIGINT',
        'a_vencer_ate_90_dias': 'DECIMAL(18,2)', 'a_vencer_de_91_ate_360_dias': 'DECIMAL(18,2)',
        'a_vencer_de_361_ate_1080_dias': 'DECIMAL(18,2)', 'a_vencer_de_1081_ate_1800_dias': 'DECIMAL(18,2)',
        'a_vencer_de_1801_ate_5400_dias': 'DECIMAL(18,2)', 'a_vencer_acima_de_5400_dias': 'DECIMAL(18,2)',
        'carteira_a_vencer': 'DECIMAL(18,2)', 'vencido_de_15_ate_90_dias': 'DECIMAL(18,2)',
        'vencido_acima_de_90_dias': 'DECIMAL(18,2)', 'carteira_vencida': 'DECIMAL(18,2)',
        'carteira_ativa': 'DECIMAL(18,2)', 'carteira_inadimplencia': 'DECIMAL(18,2)',
        'ativo_problematico': 'DECIMAL(18,2)'
    }
);

INSERT INTO chk_month
SELECT
    data_base,
    getvariable('source_name'),
    count(*),
    getvariable('expected_rows'),
    sum(carteira_ativa),
    -- the six maturity buckets add up to carteira_a_vencer
    sum(abs(a_vencer_ate_90_dias + a_vencer_de_91_ate_360_dias + a_vencer_de_361_ate_1080_dias
            + a_vencer_de_1081_ate_1800_dias + a_vencer_de_1801_ate_5400_dias
            + a_vencer_acima_de_5400_dias - carteira_a_vencer)),
    -- the two overdue buckets add up to carteira_vencida
    sum(abs(vencido_de_15_ate_90_dias + vencido_acima_de_90_dias - carteira_vencida)),
    -- a vencer plus vencida equals carteira_ativa
    sum(abs(carteira_a_vencer + carteira_vencida - carteira_ativa)),
    count(*) FILTER (WHERE carteira_inadimplencia > carteira_ativa),
    count(*) FILTER (WHERE least(
        a_vencer_ate_90_dias, a_vencer_de_91_ate_360_dias, a_vencer_de_361_ate_1080_dias,
        a_vencer_de_1081_ate_1800_dias, a_vencer_de_1801_ate_5400_dias, a_vencer_acima_de_5400_dias,
        carteira_a_vencer, vencido_de_15_ate_90_dias, vencido_acima_de_90_dias, carteira_vencida,
        carteira_ativa, carteira_inadimplencia, ativo_problematico) < 0),
    count(*) FILTER (WHERE coalesce(trim(uf), '') = '' OR coalesce(trim(segmento), '') = ''
                        OR coalesce(trim(cliente), '') = '' OR coalesce(trim(cnae_ocupacao), '') = ''
                        OR coalesce(trim(porte), '') = '' OR coalesce(trim(modalidade), '') = ''
                        OR coalesce(trim(submodalidade), '') = '' OR coalesce(trim(origem), '') = ''
                        OR coalesce(trim(indexador), '') = ''),
    count(*) FILTER (WHERE data_base IS NULL OR numero_de_operacoes IS NULL
                        OR a_vencer_ate_90_dias IS NULL OR a_vencer_de_91_ate_360_dias IS NULL
                        OR a_vencer_de_361_ate_1080_dias IS NULL OR a_vencer_de_1081_ate_1800_dias IS NULL
                        OR a_vencer_de_1801_ate_5400_dias IS NULL OR a_vencer_acima_de_5400_dias IS NULL
                        OR carteira_a_vencer IS NULL OR vencido_de_15_ate_90_dias IS NULL
                        OR vencido_acima_de_90_dias IS NULL OR carteira_vencida IS NULL
                        OR carteira_ativa IS NULL OR carteira_inadimplencia IS NULL
                        OR ativo_problematico IS NULL),
    count(*) - count(DISTINCT (uf, segmento, cliente, cnae_ocupacao, porte, modalidade,
                               submodalidade, origem, indexador)),
    count(*) FILTER (WHERE numero_de_operacoes = -1),
    count(*) FILTER (WHERE numero_de_operacoes < -1 OR numero_de_operacoes = 0)
FROM raw_month
GROUP BY data_base;

INSERT INTO stg_labels
SELECT data_base, dim, label, count(*)
FROM (
    UNPIVOT raw_month
    ON uf, segmento, cliente, cnae_ocupacao, porte, modalidade, submodalidade, origem, indexador
    INTO NAME dim VALUE label
)
GROUP BY ALL;

INSERT INTO stg_fact
SELECT
    data_base, uf, cliente, modalidade, porte,
    sum(carteira_ativa), sum(carteira_inadimplencia), sum(vencido_de_15_ate_90_dias),
    sum(vencido_acima_de_90_dias), sum(ativo_problematico), count(*)
FROM raw_month
GROUP BY ALL;

DROP TABLE raw_month;
