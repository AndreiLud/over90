"""Periods, events and the numbers computed per period."""

from __future__ import annotations

import csv
import json
import re
from datetime import date
from pathlib import Path
from urllib.parse import urlparse

import duckdb
import pytest

from helpers import make_db, months
from over90 import periods
from over90.config import Settings

ROOT = Path(__file__).resolve().parents[1]
TYPES = {"health", "interest_rates", "credit_program", "regulation", "market"}
SOURCES = ("bcb.gov.br", "planalto.gov.br", "gov.br", "ibge.gov.br", "in.gov.br", "cvm.gov.br", "camara.leg.br",
           "senado.leg.br", "agenciabrasil.ebc.com.br", "agenciagov.ebc.com.br", "valor.globo.com", "folha.uol.com.br",
           "estadao.com.br", "oglobo.globo.com", "g1.globo.com", "reuters.com", "bloomberg.com", "ft.com",
           "bloomberglinea.com.br", "infomoney.com.br", "who.int", "stf.jus.br")


def period(pid, start, end):
    return {"id": pid, "start": start, "end": end}


def test_period_table_must_cover_the_window_without_gaps():
    first, last = date(2020, 1, 1), date(2020, 12, 1)
    good = [period("a", date(2020, 1, 1), date(2020, 6, 1)), period("b", date(2020, 7, 1), date(2020, 12, 1))]
    assert periods.check_periods(good, first, last) == []
    gap = [period("a", date(2020, 1, 1), date(2020, 5, 1)), period("b", date(2020, 7, 1), date(2020, 12, 1))]
    assert periods.check_periods(gap, first, last)
    short = [period("a", date(2020, 2, 1), date(2020, 12, 1))]
    assert periods.check_periods(short, first, last)


def test_period_rate_is_a_ratio_of_sums():
    cells = []
    for m in months(date(2020, 1, 1), 4):
        big = m.month <= 2
        cells.append(dict(month=m, uf="SP", client="PF", modality_id="emprestimos", size_id="pf_ate1",
                          portfolio=1000.0 if big else 100.0, delinquent=10.0 if big else 50.0))
    settings = Settings(first_month=date(2020, 1, 1), first_year=2020, break_month=date(2030, 1, 1))
    con = make_db(cells, settings)
    rows = periods.period_rates(con, [period("all", date(2020, 1, 1), date(2020, 4, 1))],
                                {("PF", "emprestimos"): "emprestimos"})
    pf = next(r for r in rows if r["client"] == "PF" and r["group"] == "")
    # (10 + 10 + 50 + 50) / (1000 + 1000 + 100 + 100), not the mean of 1% and 50%.
    assert pf["rate"] == pytest.approx(100 * 120 / 2200)


def test_index_is_one_hundred_at_the_base_rate():
    cells = [dict(month=m, uf="SP", client="PF", modality_id="emprestimos", size_id="pf_ate1",
                  portfolio=100.0, delinquent=5.0 if i < 3 else 10.0) for i, m in enumerate(months(date(2020, 1, 1), 6))]
    settings = Settings(first_month=date(2020, 1, 1), first_year=2020, break_month=date(2030, 1, 1))
    con = make_db(cells, settings)
    rows = periods.index_series(con, period("base", date(2020, 1, 1), date(2020, 3, 1)), {("PF", "emprestimos"): "emprestimos"})
    idx = {r["month"]: r["index"] for r in rows if r["client"] == "PF" and r["group"] == "emprestimos"}
    assert idx[date(2020, 1, 1)] == pytest.approx(100.0)
    assert idx[date(2020, 6, 1)] == pytest.approx(200.0)


def test_fixture_period_outputs_match_the_parquet(fixture_run):
    work = fixture_run["work"]
    data = json.loads((work / "site" / "data" / "periods.json").read_text(encoding="utf-8"))
    rate = next(r for r in data["rates"] if r[0] == "PF" and r[1] == "" and r[2] == "before")
    got = duckdb.sql(f"""SELECT 100 * sum(delinquent) / sum(portfolio) FROM '{work / "powerbi" / "data" / "fact_credit.parquet"}'
                         WHERE client = 'PF' AND month BETWEEN DATE '2022-01-01' AND DATE '2022-12-01'""").fetchone()[0]
    assert rate[3] == pytest.approx(got, abs=1e-4)
    facts = json.loads((work / "site" / "data" / "facts.json").read_text(encoding="utf-8"))
    assert [p["id"] for p in facts["periods"]["list"]] == ["before", "middle", "after"]
    last = data["watch_list"][-1]
    assert last[2] == facts["attention"]["flagged"] and last[1] == facts["attention"]["eligible"]
    assert facts["national"]["pf"]["record"]["is_series_high"] in (True, False)


def read_csv(path):
    with path.open(encoding="utf-8") as handle:
        return list(csv.DictReader(handle, delimiter=";"))


@pytest.mark.skipif(not (ROOT / "data" / "events.csv").exists(), reason="events not written yet")
def test_events_file_follows_the_rules():
    rows = read_csv(ROOT / "data" / "events.csv")
    ids = [r["event_id"] for r in rows]
    assert len(ids) == len(set(ids))
    for r in rows:
        start = date.fromisoformat(r["start_date"])
        if r["end_date"]:
            assert date.fromisoformat(r["end_date"]) >= start, r["event_id"]
        assert r["type"] in TYPES, r["event_id"]
        assert r["affects"] in ("PF", "PJ", "both")
        assert r["importance"] in ("1", "2", "3") and r["highlight"] in ("0", "1")
        for label in (r["label_pt"], r["label_en"]):
            assert 1 <= len(label.split()) <= 4, label
        for text in (r["label_pt"], r["label_en"], r["detail_pt"], r["detail_en"]):
            assert "\u2014" not in text and "\u2013" not in text and not re.search(r"(^|\s)-\s", text), text
        url = urlparse(r["source_url"])
        assert url.scheme == "https" and any(url.netloc == d or url.netloc.endswith("." + d) for d in SOURCES), r["source_url"]
    assert sum(r["highlight"] == "1" for r in rows) <= 5


@pytest.mark.skipif(not (ROOT / "data" / "events.csv").exists(), reason="events not written yet")
def test_each_period_boundary_is_an_event():
    events = {r["event_id"]: r for r in read_csv(ROOT / "data" / "events.csv")}
    for p in read_csv(ROOT / "data" / "periods.csv"):
        if p["starts_with_event"]:
            e = events[p["starts_with_event"]]
            assert e["start_date"][:7] == p["start_month"], p["period_id"]


def test_selic_turns_are_found():
    values = [("2020-01", 5.0), ("2020-02", 4.5), ("2020-03", 4.5), ("2020-04", 4.0), ("2020-05", 4.25), ("2020-06", 5.0), ("2020-07", 4.75)]
    assert periods.selic_turns(values) == [("2020-02", "cut"), ("2020-05", "hike"), ("2020-07", "cut")]


@pytest.mark.skipif(not (ROOT / "site" / "data" / "history.json").exists(), reason="outputs not built yet")
def test_no_selic_turn_after_the_last_period_started():
    """A new Selic cycle needs a new row in data/periods.csv (and its event): this stops the update until then."""
    history = json.loads((ROOT / "site" / "data" / "history.json").read_text(encoding="utf-8"))
    last_start = read_csv(ROOT / "data" / "periods.csv")[-1]["start_month"]
    turns = [t for t in periods.selic_turns(history["macro"]["selic"]) if t[0] > last_start]
    assert turns == [], f"new Selic cycle in {turns[0][0]}: add a period and its event"


@pytest.mark.skipif(not (ROOT / "site" / "data" / "history.json").exists(), reason="outputs not built yet")
def test_every_selic_turn_since_the_pandemic_starts_a_period():
    history = json.loads((ROOT / "site" / "data" / "history.json").read_text(encoding="utf-8"))
    rows = read_csv(ROOT / "data" / "periods.csv")
    pandemic = next(r for r in rows if r["period_id"] == "pandemic")["start_month"]
    starts = {r["start_month"] for r in rows}
    for month, _ in periods.selic_turns(history["macro"]["selic"]):
        if month >= pandemic:
            assert month in starts, f"Selic turn in {month} is not a period start"
