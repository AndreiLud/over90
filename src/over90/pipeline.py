"""Run the whole pipeline: download, stage, check, model, answer the six questions, export."""

from __future__ import annotations

import time
from datetime import date

from . import download, groups, macro, sgs, stage
from .config import Settings
from .db import connect, rule_variables, run_sql

ANALYSIS_STEPS = [
    "04_series.sql",
    "05_reclassification.sql",
    "06_q1_national.sql",
    "07_sgs_validation.sql",
    "08_q2_uf.sql",
    "09_q3_modality.sql",
    "10_q4_decomposition.sql",
    "11_q5_attention.sql",
    "12_q6_backtest.sql",
    "13_break_check.sql",
]


class QualityGateError(RuntimeError):
    """Raised when a check with status 'fail' blocks the outputs."""


def load_sgs(con, rows: list[dict]) -> None:
    con.execute("CREATE OR REPLACE TABLE sgs_series (code INTEGER, grp VARCHAR, uf VARCHAR, month DATE, value DOUBLE)")
    if rows:
        con.executemany(
            "INSERT INTO sgs_series VALUES (?, ?, ?, ?, ?)",
            [(r["code"], r["grp"], r["uf"], date.fromisoformat(r["month"]), r["value"]) for r in rows],
        )


def load_macro(con, rows: list[dict], meta: dict) -> None:
    con.execute("CREATE OR REPLACE TABLE macro_series (series VARCHAR, code INTEGER, month DATE, value DOUBLE)")
    if rows:
        con.executemany("INSERT INTO macro_series VALUES (?, ?, ?, ?)",
                        [(r["series"], r["code"], date.fromisoformat(r["month"]), r["value"]) for r in rows])
    con.execute("CREATE OR REPLACE TABLE macro_meta (series VARCHAR, code INTEGER, name VARCHAR)")
    con.executemany("INSERT INTO macro_meta VALUES (?, ?, ?)", [(k, v["code"], v["name"]) for k, v in meta.items()])


def build(settings: Settings, download_data: bool = True, log=print):
    """Build the DuckDB database from scratch and return an open connection."""
    started = time.time()
    zips, sgs_rows = [], []
    if not settings.fixture_csv:
        if download_data:
            log("Downloading SCR.data zips")
            zips = download.download_all(settings, log=log)
        else:
            zips = download.local_entries(settings)
    log("Fetching SGS series")
    sgs_rows = sgs.collect(settings, log=log)
    macro_rows, macro_meta = macro.collect(settings, log=log)

    db_path = settings.db_path
    for suffix in ("", ".wal"):
        db_path.with_name(db_path.name + suffix).unlink(missing_ok=True)
    con = connect(settings)

    log("Staging monthly files")
    stage.stage(settings, con, log=log)
    log("Quality checks and model")
    run_sql(con, settings, "02_quality.sql", dict_dir=str(settings.dictionary_dir), uf_csv=str(settings.uf_csv),
            first_month=settings.first_month, identity_tolerance=float(settings.identity_tolerance),
            max_monthly_portfolio_change=float(settings.max_monthly_portfolio_change))
    run_sql(con, settings, "03_model.sql", break_month=settings.break_month)
    load_sgs(con, sgs_rows)
    load_macro(con, macro_rows, macro_meta)
    log("Analysis")
    for step in ANALYSIS_STEPS:
        run_sql(con, settings, step, **rule_variables(settings))
    groups.record_check(con, settings, log=log)
    log(f"Built in {time.time() - started:.0f} s")
    return con, zips, sgs_rows


def failed_checks(con) -> list[tuple]:
    return con.execute("SELECT check_id, detail FROM chk_results WHERE status = 'fail'").fetchall()
