"""DuckDB helpers: open the database and run the numbered SQL files with typed variables."""

from __future__ import annotations

from datetime import date
from pathlib import Path

import duckdb

from .config import Settings


def connect(settings: Settings, path: Path | None = None) -> duckdb.DuckDBPyConnection:
    """Open the project database. Extensions are never downloaded."""
    db_path = path or settings.db_path
    db_path.parent.mkdir(parents=True, exist_ok=True)
    con = duckdb.connect(str(db_path))
    tmp = settings.interim_dir / "duckdb_tmp"
    tmp.mkdir(parents=True, exist_ok=True)
    con.execute("SET autoinstall_known_extensions = false")
    con.execute("SET autoload_known_extensions = false")
    con.execute(f"SET temp_directory = '{_escape(str(tmp))}'")
    con.execute("SET preserve_insertion_order = true")
    return con


def _escape(text: str) -> str:
    return text.replace("'", "''")


def _literal(value) -> str:
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, date):
        return f"DATE '{value.isoformat()}'"
    if isinstance(value, (int, float)):
        return repr(value)
    if value is None:
        return "NULL"
    return f"'{_escape(str(value))}'"


def set_variables(con: duckdb.DuckDBPyConnection, **variables) -> None:
    for name, value in variables.items():
        con.execute(f"SET VARIABLE {name} = {_literal(value)}")


def rule_variables(settings: Settings) -> dict:
    """Variables shared by the analysis SQL files."""
    return {
        "first_month": settings.first_month,
        "break_month": settings.break_month,
        "min_portfolio": float(settings.min_portfolio),
        "band_hi_q": float(settings.band_hi_q),
        "band_lo_q": float(settings.band_lo_q),
        "min_band_obs": int(settings.min_band_obs),
        "max_monthly_jump": float(settings.max_monthly_jump),
        "sens_lo": float(settings.sensitivity_lo),
        "sens_hi": float(settings.sensitivity_hi),
        "reclass_min_amount": float(settings.reclass_min_amount),
        "reclass_min_share": float(settings.reclass_min_share),
        "reclass_series_share": float(settings.reclass_series_share),
        "sgs_range_alert_pp": float(settings.sgs_range_alert_pp),
        "bt_start": settings.bt_start,
        "bt_end": settings.bt_end,
        "bt_recent_start": settings.bt_recent_start,
        "site_months": int(settings.site_months),
    }


def run_sql(con: duckdb.DuckDBPyConnection, settings: Settings, name: str, **variables):
    """Run one SQL file from sql/. Variables are read in SQL with getvariable('name')."""
    set_variables(con, **variables)
    text = (settings.sql_dir / name).read_text(encoding="utf-8")
    return con.execute(text)
