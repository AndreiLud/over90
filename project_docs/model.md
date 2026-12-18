# Data model and pipeline

## Pipeline

```mermaid
flowchart LR
    A[SCR.data zips<br/>Banco Central] --> B[download.py<br/>manifest.json]
    S[SGS API<br/>21082, 21083, 21084<br/>15861 to 15951] --> V
    B --> C[01_stage_month.sql<br/>one CSV at a time]
    C --> D[02_quality.sql<br/>checks]
    D --> E[03_model.sql<br/>star schema]
    E --> F[04_series.sql<br/>rates, changes,<br/>normal range, rule]
    F --> R[05_reclassification<br/>size-band moves]
    F --> Q1[06_q1_national]
    Q1 --> V[07_sgs_validation]
    F --> Q2[08_q2_uf]
    F --> Q3[09_q3_modality]
    F --> Q4[10_q4_decomposition]
    F --> Q5[11_q5_attention]
    F --> Q6[12_q6_backtest]
    Q1 --> BR[13_break_check]
    R --> Q3
    R --> Q5
    M[SGS API<br/>432 Selic target<br/>24369 unemployment] --> CTX[context.py and lags.py<br/>history, lagged association]
    Q1 --> CTX
    PE[data/periods.csv<br/>data/events.csv] --> PER[periods.py<br/>period rates, index,<br/>list history]
    F --> PER
    Q6 --> PER
    Q1 & V & Q2 & Q3 & Q4 & Q5 & Q6 & BR & CTX & PER --> X[export.py]
    X --> J[site/data/*.json<br/>facts.json]
    X --> P[powerbi/data/*.parquet]
    D & V & BR --> L[project_docs/quality_log.md]
```

`run_all.py` runs every box in order. A check with status `fail` stops the run before the site and Power BI data are written; only `quality_log.md` is rewritten.

## Star schema (powerbi/data)

```mermaid
erDiagram
    dim_date ||--o{ fact_credit : month
    dim_uf ||--o{ fact_credit : uf
    dim_client ||--o{ fact_credit : client
    dim_modality ||--o{ fact_credit : modality_id
    dim_size ||--o{ fact_credit : size_id

    fact_credit {
        date month
        string uf
        string client
        string modality_id
        string size_id
        double portfolio
        double delinquent
        double overdue_15_90
        double overdue_90
    }
    dim_date {
        date month
        int year
        int month_num
        string month_key
        bool after_break
        bool has_yoy
        bool band_valid
    }
    dim_uf {
        string uf
        string name
        string region_id
        string region_pt
        int grid_x
        int grid_y
    }
    dim_client {
        string client
        int sort
        string label_pt
        string short_pt
    }
    dim_modality {
        string modality_id
        int sort
        string label_pt
        string short_pt
    }
    dim_size {
        string size_id
        string client
        int sort
        bool unavailable
        string label_pt
        string short_pt
    }
```

Two more tables sit beside the star without relationships: `attention_list` (the cuts flagged in the latest month) and `backtest_summary` (precision, coverage and base rate of each method).

## Series table (DuckDB only)

`04_series.sql` builds `series_rule`, one long table with a row per level, key and month. Levels:

| Level | Cut |
|---|---|
| `br` | Brazil |
| `client` | client type |
| `uf` | state |
| `uf_client` | state x client type |
| `client_modality` | client type x modality |
| `client_size` | client type x size band |
| `client_modality_size` | client type x modality x size band |
| `uf_client_modality` | state x client type x modality (heat map) |
| `uf_client_size` | state x client type x size band |
| `cut` | state x client type x modality x size band (attention list and backtest) |

For each row it holds the portfolio, the rate, the 15-to-90-day ratio, the same values 12 months before, the change in percentage points, the normal range, the largest monthly portfolio jump over 12 months, eligibility and the rule's flags.
