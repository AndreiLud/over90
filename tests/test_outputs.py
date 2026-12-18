"""Checks on the versioned outputs: Power BI tables against facts.json, sizes and paths."""

from __future__ import annotations

import json
import re
from pathlib import Path

import duckdb
import pytest

ROOT = Path(__file__).resolve().parents[1]
FACTS = ROOT / "site" / "data" / "facts.json"
PBI = ROOT / "powerbi"

pytestmark = pytest.mark.skipif(not FACTS.exists(), reason="outputs not built yet")


def facts():
    return json.loads(FACTS.read_text(encoding="utf-8"))


@pytest.mark.parametrize("grp, client", [("total", None), ("pf", "PF"), ("pj", "PJ")])
def test_parquet_totals_match_facts(grp, client):
    f = facts()
    where = f"strftime(month, '%Y-%m') = '{f['meta']['last_month']}'"
    if client:
        where += f" AND client = '{client}'"
    path = PBI / "data" / "fact_credit.parquet"
    portfolio, rate = duckdb.sql(
        f"SELECT sum(portfolio), 100 * sum(delinquent) / sum(portfolio) FROM '{path}' WHERE {where}").fetchone()
    assert portfolio == pytest.approx(f["national"][grp]["portfolio"], rel=1e-9)
    assert rate == pytest.approx(f["national"][grp]["rate"], abs=1e-4)


def test_attention_list_matches_facts_and_site():
    f = facts()
    pbi = duckdb.sql(f"SELECT uf, client, modality_id, size_id FROM '{PBI / 'data' / 'attention_list.parquet'}' "
                     "ORDER BY position").fetchall()
    site = json.loads((ROOT / "site" / "data" / "attention.json").read_text(encoding="utf-8"))["cuts"]
    assert len(pbi) == f["attention"]["flagged"] == len(site)
    assert [tuple(r) for r in pbi] == [(c["uf"], c["client"], c["modality"], c["size"]) for c in site]
    top = f["attention"]["top"][0] if f["attention"]["top"] else None
    if top:
        assert (top["uf"], top["client"], top["modality"], top["size"]) == tuple(pbi[0])


def test_powerbi_data_is_small():
    files = list((PBI / "data").glob("*.parquet"))
    assert files
    assert sum(p.stat().st_size for p in files) < 50 * 1024 * 1024


def test_no_pbix_and_no_absolute_paths_in_powerbi():
    assert not list(PBI.rglob("*.pbix"))
    pattern = re.compile(r"[A-Za-z]:\\|/home/|/Users/")
    for path in PBI.rglob("*"):
        if path.is_file() and path.suffix in {".tmdl", ".json", ".pbir", ".pbism", ".pbip", ".m"}:
            assert not pattern.search(path.read_text(encoding="utf-8", errors="ignore")), path


def test_site_files_fit_cloudflare_limits():
    files = [p for p in (ROOT / "site").rglob("*") if p.is_file()]
    assert len(files) < 20000
    assert all(p.stat().st_size < 25 * 1024 * 1024 for p in files)
