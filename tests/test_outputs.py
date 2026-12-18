"""Checks on the outputs: Power BI tables against facts.json, sizes and paths.

The Power BI Parquet files are built by run_all.py and published as files of the GitHub release
"dados", not kept in Git, so the tests that read them run where they were built (a local run, the
monthly update) and are skipped on a fresh checkout (ci).
"""

from __future__ import annotations

import json
import os
import re
from pathlib import Path

import duckdb
import pytest

ROOT = Path(__file__).resolve().parents[1]
FACTS = ROOT / "site" / "data" / "facts.json"
PBI = ROOT / "powerbi"

pytestmark = pytest.mark.skipif(not FACTS.exists(), reason="outputs not built yet")


def _pbi_state() -> str:
    """'ok' when the local Power BI files exist and hold the month of facts.json; 'missing' or 'stale' otherwise
    (after a git pull the ignored powerbi/data keeps the files of the last local run)."""
    path = PBI / "data" / "fact_credit.parquet"
    if not path.exists() or not FACTS.exists():
        return "missing"
    last = json.loads(FACTS.read_text(encoding="utf-8"))["meta"]["last_month"]
    got = duckdb.sql(f"SELECT strftime(max(month), '%Y-%m') FROM '{path}'").fetchone()[0]
    return "ok" if got == last else "stale"


PBI_STATE = _pbi_state()
# The monthly update sets OVER90_REQUIRE_PBI=1: there the files were just built, so a missing or stale file fails.
needs_pbi = pytest.mark.skipif(
    PBI_STATE != "ok" and os.environ.get("OVER90_REQUIRE_PBI") != "1",
    reason=f"Power BI files {PBI_STATE}: they are built by run_all.py and published as the release 'dados', "
           "not kept in Git (run run_all.py or download the release into powerbi/data)")


def facts():
    return json.loads(FACTS.read_text(encoding="utf-8"))


@needs_pbi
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


@needs_pbi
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


@needs_pbi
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


def site(name):
    return json.loads((ROOT / "site" / "data" / name).read_text(encoding="utf-8"))


@needs_pbi
def test_modality_groups_follow_the_rule():
    """Four largest modalities by portfolio in the last month without "Outros créditos", then "outras"."""
    from over90.config import Settings

    settings = Settings()
    f, labels = facts(), site("labels.json")
    path = PBI / "data" / "fact_credit.parquet"
    for client in ("PF", "PJ"):
        ranked = duckdb.sql(f"""SELECT modality_id, sum(portfolio) FROM '{path}'
                                WHERE strftime(month, '%Y-%m') = '{f['meta']['last_month']}' AND client = '{client}'
                                GROUP BY ALL HAVING sum(portfolio) > 0 ORDER BY 2 DESC, 1""").fetchall()
        named = [m for m, _ in ranked if m != settings.modality_other_id][:settings.modality_named_groups]
        groups = labels["modality_groups"][client]
        assert [g["id"] for g in groups] == named + [settings.modality_rest_id]
        total = sum(p for _, p in ranked)
        shares = f["modality_groups"][client.lower()]["share"]
        for g in groups:
            got = sum(p for m, p in ranked if m in g["members"]) / total
            assert shares[g["id"]] == pytest.approx(got, abs=1e-8), g["id"]


def show(v):
    """A fraction as the site shows it: a percent with one decimal."""
    from over90 import render

    return render.frac(v, 1, "pt")


def test_fractions_show_the_same_tenth_as_their_exact_value():
    """Each fraction shown as a percent reads the same from the file as from its exact value, recomputed from the
    counts next to it (a fraction stored with 4 decimals can be shown one tenth off)."""
    f, per, bt = facts(), site("periods.json"), site("backtest.json")
    for month, eligible, flagged, share, _ in per["watch_list"]:
        assert show(share) == show(flagged / eligible), month
    for r in bt["summary"] + bt["sensitivity"]:
        assert show(r["base_rate"]) == show(r["n_worsened"] / r["n_eligible"]), r
        if r["n_flagged"]:
            assert show(r["precision"]) == show(r["n_hits"] / r["n_flagged"]), r
        if r["n_worsened"]:
            assert show(r["coverage"]) == show(r["n_hits"] / r["n_worsened"]), r
    att = f["attention"]
    assert show(att["share_of_all"]) == show(att["flagged"] / att["cuts"])


@needs_pbi
def test_portfolio_shares_show_the_same_tenth_as_fact_credit():
    """The state and modality shares of the site read the same tenth as their exact value from fact_credit."""
    f = facts()
    path = PBI / "data" / "fact_credit.parquet"
    last = f"strftime(month, '%Y-%m') = '{f['meta']['last_month']}'"
    by = {(uf, c): p for uf, c, p in duckdb.sql(f"SELECT uf, client, sum(portfolio) FROM '{path}' WHERE {last} GROUP BY ALL").fetchall()}
    national = {c: sum(p for (_, cc), p in by.items() if cc == c) for c in ("PF", "PJ")}
    states = site("states.json")["states"]
    for uf, groups in states.items():
        exact = {"Total": (by[(uf, "PF")] + by[(uf, "PJ")]) / (national["PF"] + national["PJ"]),
                 "PF": by[(uf, "PF")] / national["PF"], "PJ": by[(uf, "PJ")] / national["PJ"]}
        for grp, want in exact.items():
            assert show(groups[grp]["share"]) == show(want), (uf, grp)
    heat = site("heatmap.json")
    mod = {(c, m): p for c, m, p in duckdb.sql(f"SELECT client, modality_id, sum(portfolio) FROM '{path}' WHERE {last} GROUP BY ALL").fetchall()}
    for key, (_, _, share, _) in heat["national"].items():
        client, modality = key.split("|")
        assert show(share) == show(mod[(client, modality)] / national[client]), key


def test_same_month_draw_reads_the_same_as_its_exact_value():
    """The same-month draw of each criterion, recomputed from the monthly counts of backtest.json, is the value of
    facts.json and of the summary rows, and the difference to it reads the same tenth of a point."""
    f, bt, per = facts(), site("backtest.json"), site("periods.json")
    flagged = {"rule": "n_rule", "baseline": "n_rule", "leading": "n_leading"}
    hits = {"rule": "n_rule_hits", "baseline": "n_baseline_hits", "leading": "n_leading_hits"}

    def exact(first, last):
        rows = [m for m in bt["months"] if first <= m["signal_month"] <= last]
        out = {}
        for k, col in flagged.items():
            n = sum(m[col] for m in rows)
            out[k] = (sum(m[col] * m["n_worsened"] / m["n_eligible"] for m in rows) / n,
                      sum(m[hits[k]] for m in rows) / n) if n else (None, None)
        return out

    for window, block in f["backtest"].items():
        if not block:
            continue
        for k, (draw, prec) in exact(block["start"], block["end"]).items():
            if draw is None:
                continue
            assert block[f"draw_{k}"] == pytest.approx(draw, abs=1e-8), (window, k)
            assert show(block[f"draw_{k}"]) == show(draw), (window, k)
            row = next(r for r in bt["summary"] if r["bt_window"] == window and r["method"] == k)
            assert row["draw"] == block[f"draw_{k}"]
            assert render_points(row["precision_minus_draw"]) == render_points(prec - draw), (window, k)
    M = f["backtest"]["main"]["ci"]["metrics"]
    for k, (draw, prec) in exact(f["backtest"]["main"]["start"], f["backtest"]["main"]["end"]).items():
        assert render_points(M[f"{k}_minus_draw"]["estimate"]) == render_points(prec - draw), k
    for p in per["backtest"]:
        for k, (draw, prec) in exact(p["first"], p["last"]).items():
            if draw is not None:
                assert show(p[f"draw_{k}"]) == show(draw), (p["period"], k)
                assert render_points(p[f"{k}_minus_draw"]) == render_points(prec - draw), (p["period"], k)


def render_points(v):
    """A difference of fractions as the site shows it: points with one decimal and a sign."""
    from over90 import render

    return render.signed(100 * v, 1, "pt")


@needs_pbi
def test_power_bi_modality_groups_match_the_site_labels():
    labels = site("labels.json")
    pbi = duckdb.sql(f"SELECT client, modality_id, group_id FROM '{PBI / 'data' / 'dim_modality_group.parquet'}'").fetchall()
    assert {(c, m): g for c, m, g in pbi} == {(c, m): g["id"] for c, gs in labels["modality_groups"].items()
                                              for g in gs for m in g["members"]}


def test_every_breakdown_by_group_uses_the_same_groups_in_the_same_order():
    f, labels = facts(), site("labels.json")
    heat, dec, per = site("heatmap.json"), site("decomposition.json"), site("periods.json")
    for client, groups in labels["modality_groups"].items():
        order = [g["id"] for g in groups]
        assert heat["groups"][client] == order == f["modality_groups"][client.lower()]["order"]
        assert [x["group"] for x in f["modalities"][client.lower()]["groups"]] == order
        assert [r["group"] for r in dec["by_group"] if r["grp"] == client] == order
        assert list(f["heatmap"][client.lower()]["by_group"]) == order
        assert {r[1] for r in per["group_rates"] if r[0] == client} == {""} | set(order)
        assert {r[1] for r in per["group_index"] if r[0] == client} == {""} | set(order)
        assert set(heat["group_cells"][client]["SP"]) == set(order)


@needs_pbi
def test_power_bi_context_tables_match_the_site_data():
    per, history = site("periods.json"), site("history.json")
    data = PBI / "data"
    periods = duckdb.sql(f"SELECT period_id, strftime(start_month, '%Y-%m'), strftime(end_month, '%Y-%m') "
                         f"FROM '{data / 'dim_period.parquet'}' ORDER BY sort").fetchall()
    assert [tuple(p) for p in periods] == [(p["id"], p["start"], p["end"]) for p in per["periods"]]
    n_events = duckdb.sql(f"SELECT count(*) FROM '{data / 'dim_event.parquet'}'").fetchone()[0]
    assert n_events == len(per["events"])
    macro = duckdb.sql(f"SELECT strftime(month, '%Y-%m'), selic, unemployment FROM '{data / 'fact_macro.parquet'}' ORDER BY month").fetchall()
    assert [m for m, _, _ in macro] == [m for m, _ in history["macro"]["selic"]]
    assert [round(s, 4) for _, s, _ in macro] == [v for _, v in history["macro"]["selic"]]
    # Keys that Power BI relationships need: one period per month of dim_date, unique labels, one group key.
    n_dates, n_months, n_with_period = duckdb.sql(
        f"""SELECT count(*), count(DISTINCT m.month), count(m.period_id) FROM '{data / 'dim_date.parquet'}' d
            LEFT JOIN '{data / 'dim_month_period.parquet'}' m USING (month)""").fetchone()
    assert n_dates == n_months == n_with_period
    labels = duckdb.sql(f"SELECT count(DISTINCT label_pt), count(DISTINCT short_unique_pt), count(*) FROM '{data / 'dim_period.parquet'}'").fetchone()
    assert labels[0] == labels[1] == labels[2]
    keys = duckdb.sql(f"SELECT count(DISTINCT client_modality), count(*) FROM '{data / 'dim_modality_group.parquet'}'").fetchone()
    assert keys[0] == keys[1]


def test_history_macro_starts_at_macro_start_and_names_the_excluded_months():
    from over90.config import Settings

    settings = Settings()
    history = site("history.json")
    for series in ("selic", "unemployment"):
        assert history["macro"][series][0][0] == settings.macro_start.strftime("%Y-%m")
    from over90.lags import shift

    assert history["excluded_first"] == settings.break_month.strftime("%Y-%m")
    assert history["excluded_last"] == shift(settings.break_month, -11).strftime("%Y-%m")
