"""Small in-memory databases for unit tests of the SQL steps."""

from __future__ import annotations

from datetime import date

import duckdb

from over90.config import Settings
from over90.db import rule_variables, run_sql

RAW = {
    "modality": {"emprestimos": "Empréstimos", "rural": "Financiamentos rurais  (ex-financiamentos rurais e agroindustriais)"},
    "size": {"pf_ate1": "Até 1 salário mínimo", "pf_indisp": "Indisponível", "pj_micro": "Micro",
             "pj_grande": "Grande", "pj_indisp": "Indisponível"},
}


def month_end(m: date) -> date:
    nxt = date(m.year + (m.month == 12), m.month % 12 + 1, 1)
    return date.fromordinal(nxt.toordinal() - 1)


def months(start: date, n: int) -> list[date]:
    return [date(start.year + (start.month - 1 + i) // 12, (start.month - 1 + i) % 12 + 1, 1) for i in range(n)]


def make_db(cells: list[dict], settings: Settings, steps=("04_series.sql",)) -> duckdb.DuckDBPyConnection:
    """cells: dicts with month, uf, client, modality_id, size_id, portfolio, delinquent, overdue_15_90.

    Builds stg_fact from the cells, runs the dictionaries and the model, then the given steps.
    """
    con = duckdb.connect()
    run_sql(con, settings, "00_schema.sql")
    con.executemany(
        "INSERT INTO stg_fact VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)",
        [(month_end(c["month"]), c["uf"], c["client"], RAW["modality"][c["modality_id"]],
          RAW["size"][c["size_id"]], c["portfolio"], c["delinquent"], c.get("overdue_15_90", 0.0), 0.0, 0.0)
         for c in cells],
    )
    run_sql(con, settings, "02_quality.sql", dict_dir=str(settings.dictionary_dir), uf_csv=str(settings.uf_csv),
            first_month=settings.first_month, identity_tolerance=float(settings.identity_tolerance),
            max_monthly_portfolio_change=float(settings.max_monthly_portfolio_change))
    run_sql(con, settings, "03_model.sql", break_month=settings.break_month)
    con.execute("CREATE OR REPLACE TABLE sgs_series (code INTEGER, grp VARCHAR, uf VARCHAR, month DATE, value DOUBLE)")
    for step in steps:
        run_sql(con, settings, step, **rule_variables(settings))
    return con


def cell(month, uf="SP", client="PF", mod="emprestimos", size="pf_ate1", portfolio=1e9, rate=0.05, early=0.01):
    return {"month": month, "uf": uf, "client": client, "modality_id": mod, "size_id": size,
            "portfolio": round(portfolio, 2), "delinquent": round(portfolio * rate, 2),
            "overdue_15_90": round(portfolio * early, 2)}
