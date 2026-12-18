"""Settings for the offline run on the synthetic CSV in tests/fixtures/."""

from __future__ import annotations

from datetime import date
from pathlib import Path

from .config import ROOT, Settings

FIXTURES = ROOT / "tests" / "fixtures"


def fixture_settings(work: Path) -> Settings:
    """36 synthetic months (2022-01 to 2024-12) with the break in 2024-01 and a short history."""
    return Settings(
        first_month=date(2022, 1, 1),
        first_year=2022,
        break_month=date(2024, 1, 1),
        min_band_obs=6,
        bt_start=date(2023, 7, 1),
        bt_end=date(2023, 12, 1),
        bt_recent_start=date(2023, 10, 1),
        site_months=12,
        fixture_csv=FIXTURES / "scrdata_fixture.csv",
        fixture_sgs=FIXTURES / "sgs_fixture.json",
        fixture_macro=FIXTURES / "macro_fixture.json",
        periods_file=FIXTURES / "periods_fixture.csv",
        events_file=FIXTURES / "events_fixture.csv",
        base_period_id="before",
        macro_start=date(2019, 1, 1),
        lag_max=6,
        lag_reps=200,
        uf_dictionary=FIXTURES / "uf_fixture.csv",
        work=work,
    )
