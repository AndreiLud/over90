"""Project settings: paths, data window and the parameters of the attention rule.

Every number that shapes a result lives here, so a change is one edit and shows up in Git.
"""

from __future__ import annotations

from dataclasses import dataclass, replace
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]

ZIP_URL = "https://www.bcb.gov.br/pda/desig/scrdata_{year}.zip"
SGS_URL = (
    "https://api.bcb.gov.br/dados/serie/bcdata.sgs.{code}/dados"
    "?formato=json&dataInicial={start}&dataFinal={end}"
)

# SGS series used to validate the national totals (Estatísticas monetárias e de crédito).
SGS_NATIONAL = {"Total": 21082, "PF": 21084, "PJ": 21083}
# SGS regional delinquency series by state (informative check) are listed per state in
# data/dictionary/uf.csv.

# Column order of the SCR.data v2 monthly CSV (checked against every file header).
CSV_COLUMNS = [
    "data_base", "uf", "segmento", "cliente", "cnae_ocupacao", "porte", "modalidade",
    "submodalidade", "origem", "indexador", "numero_de_operacoes",
    "a_vencer_ate_90_dias", "a_vencer_de_91_ate_360_dias", "a_vencer_de_361_ate_1080_dias",
    "a_vencer_de_1081_ate_1800_dias", "a_vencer_de_1801_ate_5400_dias",
    "a_vencer_acima_de_5400_dias", "carteira_a_vencer", "vencido_de_15_ate_90_dias",
    "vencido_acima_de_90_dias", "carteira_vencida", "carteira_ativa",
    "carteira_inadimplencia", "ativo_problematico",
]


@dataclass(frozen=True)
class Settings:
    root: Path = ROOT
    # Data window. June 2016 is when the SCR identification threshold fell from R$ 1,000 to R$ 200.
    first_month: date = date(2016, 6, 1)
    first_year: int = 2016
    # New accounting rules (Res. CMN 4.966/2021) from January 2025 keep defaulted loans longer
    # in the portfolio. Twelve-month changes that compare 2025 months with 2024 months cross it.
    break_month: date = date(2025, 1, 1)
    # Attention rule.
    min_portfolio: float = 500e6           # R$ 500 million, at the month and 12 months before
    band_hi_q: float = 0.90                 # upper edge of the normal range
    band_lo_q: float = 0.10                 # lower edge, shown in tooltips only
    min_band_obs: int = 24                  # past 12-month changes needed to judge a cut
    max_monthly_jump: float = 1.5           # largest month-to-month portfolio ratio in 12 months
    # Backtest windows (signal months). Outcome is read 12 months after each signal.
    bt_start: date = date(2019, 6, 1)
    bt_end: date = date(2023, 12, 1)
    bt_recent_start: date = date(2024, 1, 1)
    # Sensitivity: minimum portfolio and threshold 50% lower and 50% higher.
    sensitivity_lo: float = 0.5
    sensitivity_hi: float = 1.5
    # Size-band reclassification: inside one state, client type and modality, a size band that
    # gains or loses, beyond the group's own growth, at least R$ 1 billion and 20% of its
    # portfolio in a month marks an event; a size series touched by moves of 5% or more of its
    # portfolio in 12 months is marked.
    reclass_min_amount: float = 1e9
    reclass_min_share: float = 0.20
    reclass_series_share: float = 0.05
    # Modality groups, the same on every screen: per client type, the `modality_named_groups`
    # largest modalities by portfolio in the last month, leaving out the SCR catch-all "Outros
    # créditos" (`modality_other_id`), then one group `modality_rest_id` with everything else.
    modality_named_groups: int = 4
    modality_other_id: str = "outros"
    modality_rest_id: str = "outras"
    # Site and validation.
    site_months: int = 36
    sgs_range_alert_pp: float = 0.3
    identity_tolerance: float = 1e-4        # 0.01% of the portfolio
    max_monthly_portfolio_change: float = 0.05  # national portfolio, month to month
    # Macro context (Selic target, unemployment) and the lagged association with the rate.
    # The macro history starts earlier so that 18-month lags of 12-month changes exist for the
    # first rate change (June 2017).
    macro_start: date = date(2014, 1, 1)
    lag_max: int = 18
    lag_reps: int = 2000
    lag_block: int = 12
    lag_seed: int = 90
    lag_level: float = 0.90
    # Inputs for offline runs (tests): a CSV with several months and saved SGS JSON files.
    fixture_csv: Path | None = None
    fixture_sgs: Path | None = None
    fixture_macro: Path | None = None
    # Where outputs go (data, site/data, powerbi/data, project_docs). Defaults to the project
    # root; tests point it to a temporary folder.
    work: Path | None = None
    # State dictionary. Tests use a smaller one with two states.
    uf_dictionary: Path | None = None
    # Periods and events (data/periods.csv, data/events.csv). Tests use their own.
    periods_file: Path | None = None
    events_file: Path | None = None
    # Id of the period that is the base of the index (= 100) and of each state's rate before the
    # pandemic. Looked up by id, so a period added before it in data/periods.csv cannot take its place.
    base_period_id: str = "pre_pandemic"

    @property
    def out(self) -> Path:
        return self.work or self.root

    @property
    def raw_dir(self) -> Path:
        return self.out / "data" / "raw"

    @property
    def interim_dir(self) -> Path:
        return self.out / "data" / "interim"

    @property
    def db_path(self) -> Path:
        return self.interim_dir / "over90.duckdb"

    @property
    def manifest_path(self) -> Path:
        return self.out / "data" / "manifest.json"

    @property
    def dictionary_dir(self) -> Path:
        return self.root / "data" / "dictionary"

    @property
    def uf_csv(self) -> Path:
        return self.uf_dictionary or self.dictionary_dir / "uf.csv"

    @property
    def periods_csv(self) -> Path:
        return self.periods_file or self.root / "data" / "periods.csv"

    @property
    def events_csv(self) -> Path:
        return self.events_file or self.root / "data" / "events.csv"

    @property
    def sql_dir(self) -> Path:
        return self.root / "sql"

    @property
    def site_data_dir(self) -> Path:
        return self.out / "site" / "data"

    @property
    def powerbi_data_dir(self) -> Path:
        return self.out / "powerbi" / "data"

    @property
    def docs_dir(self) -> Path:
        return self.out / "project_docs"

    def with_(self, **kwargs) -> "Settings":
        return replace(self, **kwargs)
