"""Numbers the screens asked for after their rebuild: the states by client type, the groups that read above
1,0x, the base of the index, the low of the watch list after its peak, the precision of the highest rates
of the month by period, the bootstrap settings of the lags, the date of the source files and the codes of
the official series; then the same-month draw of the backtest, the December to January jumps of the rate
and the distance to the official series by month."""

from __future__ import annotations

import json
from datetime import date

import duckdb
import pytest

from over90 import db, export, periods
from over90.config import SGS_NATIONAL, Settings


def load(work, name):
    return json.loads((work / "site" / "data" / name).read_text(encoding="utf-8"))


def test_above_as_shown_follows_the_rounding_of_the_screens():
    assert periods.above_as_shown(101.03) is False        # 1,0103 reads 1,0
    assert periods.above_as_shown(104.99) is False        # 1,0499 reads 1,0
    assert periods.above_as_shown(105.0) is True          # 1,05 reads 1,1 (half away from zero)
    assert periods.above_as_shown(475.6) is True
    assert periods.above_as_shown(95.0) is False


def test_source_published_is_the_newest_file_that_reaches_the_window(tmp_path):
    settings = Settings(work=tmp_path, first_month=date(2016, 6, 1))
    assert export.source_published(settings) is None      # no manifest (offline runs)
    (tmp_path / "data").mkdir()
    zips = [
        {"year": 2015, "last_month": "2015-12", "last_modified": "Fri, 18 Dec 2026 10:00:00 GMT"},   # before the window
        {"year": 2016, "last_month": "2016-12", "last_modified": "Tue, 14 Apr 2026 03:49:30 GMT"},
        {"year": 2026, "last_month": "2026-10", "last_modified": "Wed, 16 Dec 2026 23:43:30 -0300"},  # 17 Dec in UTC
    ]
    (tmp_path / "data" / "manifest.json").write_text(json.dumps({"zips": zips}), encoding="utf-8")
    assert export.source_published(settings) == "2026-12-17"


def test_fixture_states_by_client_type(fixture_run):
    work, settings = fixture_run["work"], fixture_run["settings"]
    facts = load(work, "facts.json")
    con = duckdb.connect(str(settings.db_path), read_only=True)
    for key, grp in (("total", "Total"), ("pf", "PF"), ("pj", "PJ")):
        block = facts["states"] if key == "total" else facts["states"][key]
        rows = con.execute("SELECT uf, d_rate FROM q2_uf WHERE grp = ? AND big_enough ORDER BY rank_rise", [grp]).fetchall()
        shown = [export.shown_direction(d) for _, d in rows]
        assert block["n"] == len(rows)
        assert (block["n_up"], block["n_down"], block["n_flat"]) == (shown.count("up"), shown.count("down"), shown.count("flat"))
        assert block["n_up"] + block["n_down"] + block["n_flat"] == block["n"]
        assert [t["uf"] for t in block["top"]] == [uf for uf, _ in rows[:3]]
        assert [t["uf"] for t in block["bottom"]] == [uf for uf, _ in rows[-3:]][::-1]
        change = facts["decomposition"][key]["change_pp"]
        effects = dict(con.execute("SELECT uf, total_effect FROM q4_by_uf WHERE grp = ?", [grp]).fetchall())
        lead = block["largest_contribution"]
        best = max(effects.values(), key=lambda v: v if change >= 0 else -v)
        assert effects[lead["uf"]] == pytest.approx(best, abs=1e-4)
        assert lead["share_of_change"] == pytest.approx(lead["contribution_pp"] / change, rel=1e-3)  # both rounded to 4 decimals
    con.close()


def test_fixture_index_by_group_counts_what_the_screen_shows(fixture_run):
    work, settings = fixture_run["work"], fixture_run["settings"]
    idx = load(work, "facts.json")["periods"]["index_by_group"]
    assert idx["base_period_id"] == settings.base_period_id
    assert idx["n_above_shown"] == sum(1 for g in idx["groups"] if periods.above_as_shown(g["index"]))
    for client, block in idx["by_client"].items():
        groups = [g for g in idx["groups"] if g["client"] == client]
        assert block["n_above_shown"] == sum(1 for g in groups if periods.above_as_shown(g["index"]))
        assert block["n_above_shown"] <= block["n_above_100"]


def test_fixture_watch_list_low_after_the_peak(fixture_run):
    facts = load(fixture_run["work"], "facts.json")
    wl = facts["periods"]["watch_list_history"]
    rows = [r for r in load(fixture_run["work"], "periods.json")["watch_list"] if not r[4] and r[3] is not None]
    after = [r for r in rows if r[0] > wl["peak_month"]]
    if not after:
        assert wl["low_month"] is None and wl["low_share"] is None
        return
    low = min(after, key=lambda r: r[3])
    assert wl["low_month"] == low[0] and wl["low_share"] == pytest.approx(low[3], abs=1e-8)
    assert wl["low_share"] <= wl["peak_share"]


def test_fixture_backtest_by_period_has_the_highest_rates_of_the_month(fixture_run):
    for p in load(fixture_run["work"], "facts.json")["periods"]["backtest_by_period"]:
        assert "precision_baseline" in p
        assert p["precision_baseline"] is None or 0 <= p["precision_baseline"] <= 1


def test_fixture_bootstrap_settings_and_official_series(fixture_run):
    settings = fixture_run["settings"]
    facts = load(fixture_run["work"], "facts.json")
    assert facts["associations"]["bootstrap"] == {"level": settings.lag_level, "replications": settings.lag_reps,
                                                  "block_months": settings.lag_block}
    assert facts["sgs"]["codes"] == {g.lower(): code for g, code in SGS_NATIONAL.items()}
    assert facts["meta"]["source_published"] == export.source_published(settings)


# Same-month draw of the backtest ------------------------------------------------------------------

METHODS = (("rule", "f_rule"), ("baseline", "f_base"), ("leading", "f_lead"))


def flagged_cuts(con, settings, start, end):
    """Every eligible cut with an outcome from start to end, with its three flags, from bt_flags."""
    db.set_variables(con, **db.rule_variables(settings))
    return [dict(zip(("month", "f_rule", "f_base", "f_lead", "worsened"), r)) for r in con.execute(
        "SELECT signal_month, f_rule, f_base, f_lead, worsened FROM bt_flags(1.0, 1.0, ?, ?)", [start, end]).fetchall()]


def draws_by_count(cuts):
    """For each criterion, the mean over its flagged cuts of the share of eligible cuts that worsened in the
    cut's own month (None when it flagged nothing)."""
    share = {}
    for m in {c["month"] for c in cuts}:
        mine = [c["worsened"] for c in cuts if c["month"] == m]
        share[m] = sum(mine) / len(mine)
    out = {}
    for name, flag in METHODS:
        picked = [share[c["month"]] for c in cuts if c[flag]]
        out[name] = sum(picked) / len(picked) if picked else None
    return out


def test_fixture_same_month_draw_in_facts_and_backtest_json(fixture_run):
    work, settings = fixture_run["work"], fixture_run["settings"]
    facts, bt_file = load(work, "facts.json"), load(work, "backtest.json")
    con = duckdb.connect(str(settings.db_path), read_only=True)
    windows = {w: b for w, b in facts["backtest"].items() if b}
    assert "main" in windows
    for window, block in windows.items():
        want = draws_by_count(flagged_cuts(con, settings, block["start"] + "-01", block["end"] + "-01"))
        for name, _ in METHODS:
            got = block[f"draw_{name}"]
            if want[name] is None:
                assert got is None, (window, name)
                continue
            assert got == pytest.approx(want[name], abs=1e-8), (window, name)
            assert block[f"{name}_vs_draw"] == export._compare(block[name]["precision"], got), (window, name)
            row = next(r for r in bt_file["summary"] if r["bt_window"] == window and r["method"] == name)
            assert row["draw"] == got and row["base_rate"] == block["base_rate"]
            assert row["precision_minus_draw"] == pytest.approx(row["precision"] - got, abs=1e-8)
    main = facts["backtest"]["main"]
    M = main["ci"]["metrics"]
    assert bt_file["ci_main"] == main["ci"]
    for name, _ in METHODS:
        assert M[f"draw_{name}"]["estimate"] == main[f"draw_{name}"]
        d = M[f"{name}_minus_draw"]
        if main[name]["precision"] is None:                             # flagged nothing: no draw, no difference
            assert main[f"draw_{name}"] is None and d["estimate"] is None and main[f"{name}_minus_draw"] is None
            continue
        assert d["estimate"] == pytest.approx(main[name]["precision"] - main[f"draw_{name}"], abs=1e-8)
        want = None if d["low"] is None else "above_zero" if d["low"] > 0 else "below_zero" if d["high"] < 0 else "includes_zero"
        assert main[f"{name}_minus_draw"] == want, name
    # By period: the same count over the signal months of each period, and no interval where a single block fits.
    per = load(work, "periods.json")["backtest"]
    assert per == facts["periods"]["backtest_by_period"]
    for p in per:
        want = draws_by_count(flagged_cuts(con, settings, p["first"] + "-01", p["last"] + "-01"))
        for name, _ in METHODS:
            if want[name] is None:
                assert p[f"draw_{name}"] is None and p[f"{name}_minus_draw"] is None
                continue
            assert p[f"draw_{name}"] == pytest.approx(want[name], abs=1e-8), (p["period"], name)
            prec = p[f"precision_{name}"]
            assert p[f"{name}_minus_draw"] == pytest.approx(prec - want[name], abs=1e-8), (p["period"], name)
        ci = p["ci"]
        assert ci["resampled"] == (p["months"] > ci["block_months"])
        for k, m in ci["metrics"].items():
            if not ci["resampled"]:
                assert m["low"] is None and m["high"] is None, (p["period"], k)
            if k in p:
                assert m["estimate"] == p[k], (p["period"], k)
    con.close()


def test_same_month_draw_keeps_eight_decimals():
    out = export._clean({"draw": 0.464857123, "draw_leading": 0.530139573, "precision_minus_draw": -0.0099253212,
                         "rule_minus_draw": 0.0457180912, "drawn": 0.123456789})
    assert out == {"draw": 0.46485712, "draw_leading": 0.53013957, "precision_minus_draw": -0.00992532,
                   "rule_minus_draw": 0.04571809, "drawn": 0.1235}


# December to January jumps and the official series ----------------------------------------------

def test_january_jumps_at_before_and_after_the_accounting_change():
    from helpers import cell, make_db, months
    S = Settings(first_month=date(2020, 1, 1), first_year=2020, break_month=date(2022, 1, 1), min_band_obs=3)
    ms = months(date(2020, 1, 1), 40)                                   # 2020-01 to 2023-04
    jump = {date(2021, 1, 1): 0.001, date(2022, 1, 1): 0.003, date(2023, 1, 1): 0.0032}
    rate, cells = 0.04, []
    for m in ms:
        rate += jump.get(m, 0.0) + (0.0001 if m.month != 1 else 0.0)
        cells.append(cell(m, client="PF", size="pf_ate1", rate=rate))
    con = make_db(cells, S, steps=("04_series.sql", "06_q1_national.sql", "13_break_check.sql"))
    got = export.january_jumps(export.rows(con, "SELECT * FROM q_break WHERE grp = 'Total' ORDER BY year"))
    national = dict(con.execute("SELECT month, rate FROM q1_national WHERE grp = 'Total'").fetchall())
    dec_jan = {y: national[date(y, 1, 1)] - national[date(y - 1, 12, 1)] for y in (2021, 2022, 2023)}
    assert got["dec_to_jan_pp"] == pytest.approx(dec_jan[2022]) == pytest.approx(0.3)
    assert got["dec_to_jan_max_before_pp"] == pytest.approx(dec_jan[2021]) == pytest.approx(0.1)
    assert [a["year"] for a in got["dec_to_jan_after"]] == [2023]
    assert got["dec_to_jan_after"][0]["pp"] == pytest.approx(dec_jan[2023]) == pytest.approx(0.32)


def test_fixture_january_jumps_and_official_series_in_facts(fixture_run):
    work, settings = fixture_run["work"], fixture_run["settings"]
    facts = load(work, "facts.json")
    con = duckdb.connect(str(settings.db_path), read_only=True)
    breaks = export.rows(con, "SELECT * FROM q_break WHERE grp = 'Total' ORDER BY year")
    acc = facts["accounting_change"]
    want = export.january_jumps(breaks)
    assert acc["dec_to_jan_pp"] == pytest.approx(want["dec_to_jan_pp"], abs=1e-4)
    assert acc["dec_to_jan_max_before_pp"] == pytest.approx(want["dec_to_jan_max_before_pp"], abs=1e-4)
    assert [a["year"] for a in acc["dec_to_jan_after"]] == [a["year"] for a in want["dec_to_jan_after"]]
    history = {m: r for m, r, *_ in load(work, "history.json")["national"]["Total"]}
    jan = settings.break_month.strftime("%Y-%m")
    dec = f"{settings.break_month.year - 1}-12"
    assert acc["dec_to_jan_pp"] == pytest.approx(history[jan] - history[dec], abs=2e-4)
    for grp in ("Total", "PF", "PJ"):
        diffs = con.execute("SELECT strftime(month, '%Y-%m'), diff_pp FROM sgs_national_check WHERE grp = ?", [grp]).fetchall()
        block = facts["sgs"][grp.lower()]
        low, high = min(diffs, key=lambda r: r[1]), max(diffs, key=lambda r: r[1])
        assert block["min_diff_pp"] == pytest.approx(low[1], abs=1e-4) and block["month_min"] == low[0]
        assert block["max_diff_pp"] == pytest.approx(high[1], abs=1e-4) and block["month_max"] == high[0]
        assert block["range_pp"] == pytest.approx(high[1] - low[1], abs=2e-4)
        assert block["alert"] == (high[1] - low[1] > facts["meta"]["sgs_alert_pp"])
    con.close()
