-- 00_schema: empty staging tables filled month by month by 01_stage_month.sql.
-- stg_fact keeps the model grain (month, state, client type, modality, size band) with the
-- raw SCR labels. chk_month and stg_labels keep what the quality checks need from raw rows.

CREATE OR REPLACE TABLE stg_fact (
    month           DATE,
    uf              VARCHAR,
    client          VARCHAR,          -- cliente
    modality        VARCHAR,          -- modalidade (raw label)
    size            VARCHAR,          -- porte (raw label)
    portfolio       DECIMAL(38, 2),   -- carteira_ativa
    delinquent      DECIMAL(38, 2),   -- carteira_inadimplencia (an installment 90+ days late)
    overdue_15_90   DECIMAL(38, 2),   -- vencido_de_15_ate_90_dias
    overdue_90      DECIMAL(38, 2),   -- vencido_acima_de_90_dias
    problem_assets  DECIMAL(38, 2),   -- ativo_problematico
    n_rows          BIGINT
);

CREATE OR REPLACE TABLE chk_month (
    month                 DATE,
    source                VARCHAR,
    n_rows                BIGINT,
    n_rows_expected       BIGINT,
    portfolio             DECIMAL(38, 2),
    id_a_vencer_sum_abs   DECIMAL(38, 2),
    id_vencida_sum_abs    DECIMAL(38, 2),
    id_ativa_sum_abs      DECIMAL(38, 2),
    n_delinquent_above    BIGINT,
    n_negative            BIGINT,
    n_empty_keys          BIGINT,
    n_null_values         BIGINT,
    n_duplicates          BIGINT,
    n_ops_masked          BIGINT,
    n_ops_invalid         BIGINT
);

CREATE OR REPLACE TABLE stg_labels (
    month   DATE,
    dim     VARCHAR,
    label   VARCHAR,
    n_rows  BIGINT
);
