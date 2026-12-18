"""The numbers added for the second review of the site: national highs, the typical list size, the lag
search without the pandemic, ranks and pre-pandemic rates of the states, precision and Power BI context."""

from __future__ import annotations

import csv
import json
import random
from datetime import date
from pathlib import Path

import duckdb
import pytest

from helpers import cell, make_db, months
from over90 import backtest_ci, context, export, lags, periods
from over90.config import Settings

ROOT = Path(__file__).resolve().parents[1]
S = Settings(first_month=date(2020, 1, 1), first_year=2020, break_month=date(2022, 1, 1), min_band_obs=3)


def national_db(path_pf, path_pj, early_pf=None):
    ms = months(date(2020, 1, 1), len(path_pf))
    cells = []
    for i, m in enumerate(ms):
        cells.append(cell(m, client="PF", size="pf_ate1", rate=path_pf[i], early=(early_pf or path_pf)[i] / 4))
        cells.append(cell(m, client="PJ", size="pj_grande", rate=path_pj[i], early=path_pj[i] / 5))
    return make_db(cells, S, steps=("04_series.sql", "06_q1_national.sql")), ms


def test_highest_rate_before_the_accounting_change_ignores_later_months():
    pf = [0.03, 0.05, 0.04] + [0.035] * 9 + [0.09, 0.10, 0.08]          # the last three months are after the change
    pj = [0.02] * 5 + [0.045] + [0.02] * 9
    con, ms = national_db(pf, pj)
    got = periods.pre_rule_max(con, ms[12])
    assert got["pf"] == {"rate": pytest.approx(5.0), "month": ms[1]}
    assert got["pj"] == {"rate": pytest.approx(4.5), "month": ms[5]}
    assert got["total"] == {"rate": pytest.approx(4.0), "month": ms[5]}   # equal portfolios: (3.5 + 4.5) / 2


def test_record_of_the_15_to_90_day_ratio_and_whether_it_is_the_last_month():
    pf = [0.04] * 15
    early = [0.04] * 6 + [0.08] + [0.04] * 8                           # high in month 7, not at the end
    pj = [0.02 + 0.001 * i for i in range(15)]                          # rising: the last month is the high
    con, ms = national_db(pf, pj, early_pf=early)
    got = periods.record_1590(con)
    assert got["pf"]["month"] == ms[6] and got["pf"]["rate"] == pytest.approx(2.0) and got["pf"]["is_series_high"] is False
    assert got["pj"]["month"] == ms[-1] and got["pj"]["is_series_high"] is True


def test_typical_share_is_the_median_without_the_months_that_cross_the_rule():
    hist = [{"share": s, "cross_rule": False} for s in (0.1, 0.3, 0.2, 0.4)]
    hist += [{"share": s, "cross_rule": True} for s in (0.9, 0.95, 0.99)]
    assert periods.typical_share(hist) == {"typical_share": pytest.approx(0.25), "typical_n_months": 4}
    assert periods.typical_share([]) == {"typical_share": None, "typical_n_months": 0}


def walk(seed, start, n):
    rng = random.Random(seed)
    value, out = 10.0, {}
    for m in [lags.shift(start, -i) for i in range(n)]:
        value += rng.gauss(0, 0.5)
        out[m] = value
    return out


def test_search_only_finds_the_lag_and_leaves_out_the_excluded_months():
    x = walk(1, date(2014, 1, 1), 160)
    rng = random.Random(2)
    y = {m: 0.4 * x[lags.shift(m, 5)] + rng.gauss(0, 0.2) for m in x if lags.shift(m, 5) in x}
    first, last = date(2016, 6, 1), date(2026, 10, 1)
    full = lags.search_only(y, x, first, last, lambda t: False, 18, main_lag=5)
    assert full["best_lag"] == 5 and full["r"] == pytest.approx(full["r_at_main_lag"])
    ref = lags.analyse(y, x, first, last, lambda t: False, 18, 50, 12, 90, 0.9)
    assert (full["best_lag"], full["n_months"]) == (ref["best_lag"], ref["n_months"]) and full["r"] == pytest.approx(ref["r"])
    pandemic = lambda t: date(2020, 3, 1) <= t <= date(2021, 2, 1)  # noqa: E731
    cut = lags.search_only(y, x, first, last, pandemic, 18, main_lag=5)
    assert full["n_months"] - cut["n_months"] == 12


def test_n_as_strong_counts_the_shifts_behind_the_p_value():
    x = walk(11, date(2014, 1, 1), 160)
    y = walk(12, date(2014, 1, 1), 160)                                 # unrelated: many shifts reach it
    res = lags.analyse(y, x, date(2016, 6, 1), date(2026, 10, 1), lambda t: False, 18, 50, 12, 90, 0.9)
    assert res["n_as_strong"] is not None and 0 <= res["n_as_strong"] <= res["shifts"]
    assert res["p_value"] == pytest.approx((res["n_as_strong"] + 1) / (res["shifts"] + 1))


def test_associations_without_the_pandemic():
    """context.associations adds the cut without the pandemic, on the same lags, next to the main result."""
    con = duckdb.connect()
    x = walk(21, date(2014, 1, 1), 160)
    rng = random.Random(22)
    rate = {m: 3 + 0.3 * x[lags.shift(m, 4)] + rng.gauss(0, 0.05) for m in x if m >= date(2016, 6, 1)}
    con.execute("CREATE TABLE q1_national (grp VARCHAR, month DATE, rate DOUBLE)")
    con.executemany("INSERT INTO q1_national VALUES (?, ?, ?)", [(g, m, v) for g in ("Total", "PF", "PJ") for m, v in rate.items()])
    con.execute("CREATE TABLE macro_series (series VARCHAR, month DATE, value DOUBLE)")
    con.executemany("INSERT INTO macro_series VALUES ('selic', ?, ?)", list(x.items()))
    con.execute("CREATE TABLE fact_credit AS SELECT DISTINCT month FROM q1_national")
    settings = Settings(first_month=date(2016, 6, 1), break_month=date(2025, 1, 1), lag_reps=20)
    pandemic = {"id": "pandemic", "start": date(2020, 3, 1), "end": date(2021, 2, 1)}
    out = context.associations(con, settings, pandemic)
    main = out["groups"]["selic"]["Total"]
    cut = main["no_pandemic"]
    assert main["best_lag"] == 4 and cut["best_lag"] == 4
    assert main["n_months"] - cut["n_months"] == 12
    assert (cut["excluded_first"], cut["excluded_last"]) == (date(2020, 3, 1), date(2021, 2, 1))
    summary = context.summary(out)["selic"]["total"]
    assert summary["no_pandemic"]["excluded_first"] == "2020-03" and summary["no_pandemic"]["r"] == pytest.approx(cut["r"])
    assert summary["n_as_strong"] == main["n_as_strong"]
    full = main["no_pandemic_full"]
    assert main["n_months"] - full["n_months"] == 24                       # 12 more: the changes ending a year after
    assert (full["excluded_first"], full["excluded_last"]) == (date(2020, 3, 1), date(2022, 2, 1))
    assert full["best_lag"] == 4 and summary["no_pandemic_full"]["excluded_last"] == "2022-02"
    assert context.associations(con, settings, None)["groups"]["selic"]["Total"].get("no_pandemic") is None


def test_associations_without_the_changes_under_the_new_rule():
    """no_new_rule leaves out the changes that end from 12 months after the accounting change to the last month,
    on top of the changes that cross it, so only changes that end before it remain."""
    con = duckdb.connect()
    x = walk(31, date(2014, 1, 1), 160)                                 # 2014-01 to 2027-04
    rng = random.Random(32)
    rate = {m: 3 + 0.3 * x[lags.shift(m, 6)] + rng.gauss(0, 0.05) for m in x if m >= date(2016, 6, 1)}
    con.execute("CREATE TABLE q1_national (grp VARCHAR, month DATE, rate DOUBLE)")
    con.executemany("INSERT INTO q1_national VALUES (?, ?, ?)", [(g, m, v) for g in ("Total", "PF", "PJ") for m, v in rate.items()])
    con.execute("CREATE TABLE macro_series (series VARCHAR, month DATE, value DOUBLE)")
    con.executemany("INSERT INTO macro_series VALUES ('selic', ?, ?)", list(x.items()))
    con.execute("CREATE TABLE fact_credit AS SELECT DISTINCT month FROM q1_national")
    settings = Settings(first_month=date(2016, 6, 1), break_month=date(2025, 1, 1), lag_reps=20)
    out = context.associations(con, settings, None)
    main = out["groups"]["selic"]["Total"]
    cut = main["no_new_rule"]
    assert (cut["excluded_first"], cut["excluded_last"]) == (date(2026, 1, 1), date(2027, 4, 1))
    assert main["n_months"] - cut["n_months"] == 16                       # 2026-01 to 2027-04
    assert cut["last_month"] < settings.break_month and main["best_lag"] == cut["best_lag"] == 6
    assert cut["r_at_main_lag"] == pytest.approx(cut["r"])
    summary = context.summary(out)["selic"]["total"]["no_new_rule"]
    assert (summary["excluded_first"], summary["excluded_last"]) == ("2026-01", "2027-04")
    assert summary["r"] == pytest.approx(cut["r"]) and summary["n_months"] == cut["n_months"]
    # Data that end before a full year under the new rule have nothing to leave out.
    short = Settings(first_month=date(2016, 6, 1), break_month=date(2027, 1, 1), lag_reps=20)
    assert "no_new_rule" not in context.associations(con, short, None)["groups"]["selic"]["Total"]


def test_state_rank_shares_ties_and_the_pre_pandemic_rate_is_a_ratio_of_sums():
    ms = months(date(2020, 1, 1), 24)
    cells = []
    for uf, jump in (("SP", 0.02), ("RJ", 0.02), ("MG", 0.01), ("BA", -0.01)):
        for i, m in enumerate(ms):
            big = i < 6
            cells.append(cell(m, uf=uf, portfolio=2e9 if big else 1e9, rate=(0.02 if big else 0.05) + (jump if i >= 12 else 0)))
    con = make_db(cells, S.with_(break_month=date(2030, 1, 1)), steps=("04_series.sql", "08_q2_uf.sql"))
    base = {"start": ms[0], "end": ms[11]}
    got = export.state_extras(con, S, base)
    assert got["SP"]["Total"]["rank_change"] == got["RJ"]["Total"]["rank_change"] == 1
    assert got["MG"]["Total"]["rank_change"] == 3 and got["BA"]["Total"]["rank_change"] == 4
    assert got["SP"]["PF"]["n_ranked"] == 4
    # 6 months of R$ 2 billion at 2% and 6 of R$ 1 billion at 5%: (240 + 300) / 18,000.
    assert got["SP"]["Total"]["pre_pandemic_rate"] == pytest.approx(100 * (6 * 2e9 * 0.02 + 6 * 1e9 * 0.05) / (6 * 2e9 + 6 * 1e9))


def test_precise_floats_keep_eight_decimals_and_the_rest_four():
    data = {"ci": export.precise({"low": 0.0264656712, "n": 3, "ok": True, "when": None}), "rate": 5.10474}
    out = export._clean(data)
    assert out == {"ci": {"low": 0.02646567, "n": 3, "ok": True, "when": None}, "rate": 5.1047}
    assert export._clean(export.precise(float("nan"))) is None


def test_fractions_keep_eight_decimals_by_key_at_any_depth():
    data = {"share": {"emprestimos": 0.32946459123}, "rows": [{"share_of_client": 0.123456789, "d_rate": 0.123456789}],
            "precision_weighted": 0.5, "base_rate": 0.48273854321, "coverage": None, "rate_share": 1.08743211,
            "rate": 0.123456789, "sharp": 0.123456789, "n_share": 3}
    out = export._clean(data)
    assert out["share"] == {"emprestimos": 0.32946459} and out["rows"] == [{"share_of_client": 0.12345679, "d_rate": 0.1235}]
    assert (out["precision_weighted"], out["base_rate"], out["coverage"], out["rate_share"]) == (0.5, 0.48273854, None, 1.08743211)
    assert (out["rate"], out["sharp"], out["n_share"]) == (0.1235, 0.1235, 3)


@pytest.mark.parametrize("change, want", [(0.0499, "flat"), (0.04999, "up"), (0.05, "up"), (-0.05, "down"), (-0.0449, "flat"),
                                          (0.0, "flat"), (None, "flat"), (2.3, "up"), (-0.31, "down")])
def test_shown_direction_reads_the_change_as_written_and_shown(change, want):
    # 0.04999 is written as 0.05 (4 decimals) and then shown as +0,1.
    assert export.shown_direction(change) == want


# Fixture pipeline ----------------------------------------------------------------------------------

def load(work, name):
    return json.loads((work / "site" / "data" / name).read_text(encoding="utf-8"))


def test_fixture_new_facts(fixture_run):
    work, settings = fixture_run["work"], fixture_run["settings"]
    facts = load(work, "facts.json")
    for grp in ("total", "pf", "pj"):
        block = facts["national"][grp]
        assert block["pre_rule_max"]["month"] < settings.break_month.strftime("%Y-%m")
        assert block["record_1590"]["rate"] >= block["rate_1590"] - 1e-9
    att = facts["attention"]
    assert att["share_of_all"] == pytest.approx(att["flagged"] / att["cuts"], abs=1e-4)
    wl = facts["periods"]["watch_list_history"]
    rows = load(work, "periods.json")["watch_list"]
    assert wl["typical_n_months"] == sum(1 for r in rows if not r[4])
    for series in ("selic", "unemployment"):
        for grp in ("total", "pf", "pj"):
            a = facts["associations"][series][grp]
            assert a["p_value"] == pytest.approx((a["n_as_strong"] + 1) / (a["shifts"] + 1), abs=1e-4)
    con = duckdb.connect(str(settings.db_path), read_only=True)
    fresh = backtest_ci.from_db(con, settings.bt_start, settings.bt_end)["metrics"]
    con.close()
    for name, m in facts["backtest"]["main"]["ci"]["metrics"].items():
        for k in ("estimate", "low", "high"):
            want = fresh[name][k]
            if want is None or want != want:                             # NaN is written as null
                assert m[k] is None, (name, k)
            else:
                assert m[k] == pytest.approx(want, abs=1e-8), (name, k)


def test_fixture_history_starts_the_macro_series_at_macro_start(fixture_run):
    work, settings = fixture_run["work"], fixture_run["settings"]
    history = load(work, "history.json")
    assert history["macro"]["selic"][0][0] == settings.macro_start.strftime("%Y-%m") == history["macro_first_month"]
    assert history["national"]["Total"][0][0] == settings.first_month.strftime("%Y-%m")
    assert history["macro"]["selic"][-1][0] == history["last_month"]
    assert (history["excluded_first"], history["excluded_last"]) == ("2024-01", "2024-12")


def test_fixture_power_bi_context_tables(fixture_run):
    work, settings = fixture_run["work"], fixture_run["settings"]
    data = work / "powerbi" / "data"
    per = load(work, "periods.json")
    got = duckdb.sql(f"SELECT period_id, start_month, end_month, is_open FROM '{data / 'dim_period.parquet'}' ORDER BY sort").fetchall()
    assert [r[0] for r in got] == [p["id"] for p in per["periods"]]
    assert got[-1][3] is True and isinstance(got[0][1], date)
    ev = duckdb.sql(f"SELECT event_id, start_month, highlight FROM '{data / 'dim_event.parquet'}'").fetchall()
    assert {e[0] for e in ev} == {e["event_id"] for e in per["events"]}
    assert all(e[1].day == 1 for e in ev)
    macro = duckdb.sql(f"SELECT min(month), max(month), count(*), count(selic), count(unemployment) FROM '{data / 'fact_macro.parquet'}'").fetchone()
    history = load(work, "history.json")
    assert macro[0] == settings.macro_start and macro[2] == len(history["macro"]["selic"]) == macro[3]
    groups = duckdb.sql(f"SELECT client, modality_id, group_id, client_modality FROM '{data / 'dim_modality_group.parquet'}'").fetchall()
    labels = load(work, "labels.json")["modality_groups"]
    assert {(c, m): g for c, m, g, _ in groups} == {(c, m): g["id"] for c, gs in labels.items() for g in gs for m in g["members"]}
    assert [k for *_, k in groups] == [f"{c}|{m}" for c, m, *_ in groups] and len({k for *_, k in groups}) == len(groups)
    short = [r[0] for r in duckdb.sql(f"SELECT short_unique_pt FROM '{data / 'dim_period.parquet'}'").fetchall()]
    assert len(set(short)) == len(short)
    month_period = duckdb.sql(f"""SELECT count(*), count(DISTINCT m.month), count(p.period_id)
                                  FROM '{data / 'dim_date.parquet'}' d LEFT JOIN '{data / 'dim_month_period.parquet'}' m USING (month)
                                  LEFT JOIN '{data / 'dim_period.parquet'}' p USING (period_id)""").fetchone()
    n_dates = duckdb.sql(f"SELECT count(*) FROM '{data / 'dim_date.parquet'}'").fetchone()[0]
    assert month_period == (n_dates, n_dates, n_dates)                       # every month, once, with a period


def test_the_index_base_is_found_by_id(fixture_run, tmp_path):
    """With a period added before the base, the base is still the period with the base id; a missing id stops."""
    work, settings = fixture_run["work"], fixture_run["settings"]
    rows = (ROOT / "tests" / "fixtures" / "periods_fixture.csv").read_text(encoding="utf-8").splitlines()
    assert rows[1].startswith("before;2022-01;2022-12;")
    split = [rows[0], "earlier;2022-01;2022-06;Cedo;Early;Cedo;Early;", "before;2022-07;2022-12;Antes;Before;Antes;Before;"] + rows[2:]
    path = tmp_path / "periods_split.csv"
    path.write_text("\n".join(split) + "\n", encoding="utf-8")
    con = duckdb.connect(str(settings.db_path), read_only=True)
    try:
        export.export_all(con, settings.with_(periods_file=path, work=tmp_path / "out"))
        with pytest.raises(ValueError, match="no period with id"):
            export.export_all(con, settings.with_(base_period_id="nope", work=tmp_path / "out2"))
    finally:
        con.close()
    got = json.loads((tmp_path / "out" / "site" / "data" / "states.json").read_text(encoding="utf-8"))
    assert got["pre_pandemic"] == {"start": "2022-07", "end": "2022-12"}
    pq = work / "powerbi" / "data" / "fact_credit.parquet"
    rate = duckdb.sql(f"""SELECT 100 * sum(delinquent) / sum(portfolio) FROM '{pq}'
                          WHERE uf = 'SP' AND month BETWEEN DATE '2022-07-01' AND DATE '2022-12-01'""").fetchone()[0]
    assert got["states"]["SP"]["Total"]["pre_pandemic_rate"] == pytest.approx(rate, abs=1e-4)


def test_period_labels_follow_the_site_names():
    with (ROOT / "data" / "periods.csv").open(encoding="utf-8") as handle:
        rows = list(csv.DictReader(handle, delimiter=";"))
    assert [r["label_pt"] for r in rows] == ["Antes da pandemia", "Pandemia", "Juros sobem", "Juros caem",
                                             "Juros sobem de novo", "Juros caem de novo"]
    assert [r["label_en"] for r in rows] == ["Before the pandemic", "Pandemic", "Rates rise", "Rates fall",
                                             "Rates rise again", "Rates fall again"]
    assert [r["short_pt"] for r in rows] == ["Antes", "Pandemia", "Juros ↑", "Juros ↓", "Juros ↑", "Juros ↓"]
    assert [r["short_en"] for r in rows] == ["Before", "Pandemic", "Rates ↑", "Rates ↓", "Rates ↑", "Rates ↓"]
