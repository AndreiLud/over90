"""The backtest must use only data available at each signal month."""

from __future__ import annotations

from datetime import date

import pytest

from helpers import cell, make_db, months
from over90 import backtest_ci
from over90.config import Settings

S = Settings(first_month=date(2020, 1, 1), first_year=2020, break_month=date(2030, 1, 1), min_band_obs=3,
             bt_start=date(2021, 6, 1), bt_end=date(2022, 6, 1), bt_recent_start=date(2022, 7, 1))
MS = months(date(2020, 1, 1), 48)
UFS = ["SP", "RJ", "MG", "BA", "PR", "RS"]


def panel(shift_after=None, bump=0.0, only_month=None):
    cells = []
    for k, uf in enumerate(UFS):
        for i, m in enumerate(MS):
            rate = 0.03 + 0.004 * k + 0.003 * ((i * (k + 3)) % 7) / 7 + (0.02 if (k % 2 and i > 20 + k) else 0)
            early = rate / 5 + 0.001 * ((i + k) % 4)
            touched = shift_after and m > shift_after and (only_month is None or m == only_month)
            if touched:
                rate += bump
                early += bump / 3
            cells.append(cell(m, uf=uf, rate=rate, early=early, portfolio=1e9 + 1e7 * i))
    return make_db(cells, S, steps=("04_series.sql", "12_q6_backtest.sql"))


def flags(con, t):
    return {r[0]: r[1:] for r in con.execute(
        """SELECT key, f_rule, f_lead, f_base, d_rate, threshold, worsened
           FROM bt_flags(1.0, 1.0, ?, ?) ORDER BY key""", [t, t]).fetchall()}


def test_flags_at_t_ignore_everything_after_t_except_the_outcome():
    t = date(2021, 9, 1)
    base = flags(panel(), t)
    changed = flags(panel(shift_after=t, bump=0.05), t)
    assert base, "the test panel must have eligible cuts at t"
    assert {k: v[:5] for k, v in base.items()} == {k: v[:5] for k, v in changed.items()}


def test_only_the_month_twelve_months_later_sets_the_outcome():
    t = date(2021, 9, 1)
    outcome_month = date(2022, 9, 1)
    base = flags(panel(), t)
    down = flags(panel(shift_after=t, bump=-0.2, only_month=outcome_month), t)
    assert {k: v[:5] for k, v in base.items()} == {k: v[:5] for k, v in down.items()}
    assert all(v[5] is False for v in down.values())       # every rate fell at t + 12


def test_baseline_list_has_the_same_size_as_the_rule():
    con = panel()
    sizes = con.execute("""SELECT signal_month, count(*) FILTER (WHERE f_rule), count(*) FILTER (WHERE f_base)
                           FROM bt_flags(1.0, 1.0, DATE '2021-06-01', DATE '2022-06-01') GROUP BY ALL""").fetchall()
    assert sizes and all(r[1] == r[2] for r in sizes)


def test_metrics_follow_their_definitions():
    con = panel()
    f = con.execute("""SELECT count(*) FILTER (WHERE f_rule AND worsened), count(*) FILTER (WHERE f_rule),
                              count(*) FILTER (WHERE worsened), count(*)
                       FROM bt_flags(1.0, 1.0, DATE '2021-06-01', DATE '2022-06-01')""").fetchone()
    m = con.execute("""SELECT precision, coverage, base_rate FROM bt_metrics(1.0, 1.0, DATE '2021-06-01', DATE '2022-06-01')
                       WHERE method = 'rule'""").fetchone()
    assert m[0] == f[0] / f[1] and m[1] == f[0] / f[2] and m[2] == f[2] / f[3]


# Same-month draw ------------------------------------------------------------------------------

def month_row(m, eligible, worsened, rule, rule_hits, baseline_hits, leading, leading_hits):
    return {"signal_month": m, "n_eligible": eligible, "n_worsened": worsened, "n_rule": rule, "n_rule_hits": rule_hits,
            "n_baseline_hits": baseline_hits, "n_leading": leading, "n_leading_hits": leading_hits}


def test_same_month_draw_weights_each_month_by_what_the_criterion_flagged():
    # Month 1: 8 of 10 groups worsened; month 2: 2 of 10. Pooled, half worsened.
    rows = [month_row(1, 10, 8, 5, 4, 3, 2, 2), month_row(2, 10, 2, 1, 0, 1, 4, 1)]
    m = backtest_ci.metrics(rows)
    assert m["base_rate"] == pytest.approx(0.5)
    assert m["draw_rule"] == pytest.approx((5 * 0.8 + 1 * 0.2) / 6)         # the rule flags mostly in the bad month
    assert m["draw_baseline"] == m["draw_rule"]                              # the baseline takes as many groups as the rule
    assert m["draw_leading"] == pytest.approx((2 * 0.8 + 4 * 0.2) / 6)
    assert m["rule_minus_draw"] == pytest.approx(4 / 6 - m["draw_rule"])
    assert m["baseline_minus_draw"] == pytest.approx(4 / 6 - m["draw_baseline"])
    assert m["leading_minus_draw"] == pytest.approx(3 / 6 - m["draw_leading"])


def test_flagging_the_same_share_of_every_month_gives_the_pooled_base_rate():
    rows = [month_row(1, 10, 8, 2, 1, 1, 4, 4), month_row(2, 30, 6, 6, 1, 2, 12, 3), month_row(3, 20, 5, 4, 0, 1, 8, 2)]
    m = backtest_ci.metrics(rows)
    assert m["draw_rule"] == pytest.approx(m["base_rate"]) and m["draw_leading"] == pytest.approx(m["base_rate"])


def test_a_criterion_that_flags_nothing_has_no_draw():
    m = backtest_ci.metrics([month_row(1, 10, 5, 0, 0, 0, 3, 1)])
    assert m["draw_rule"] != m["draw_rule"] and m["rule_minus_draw"] != m["rule_minus_draw"]     # NaN
    assert m["draw_leading"] == pytest.approx(0.5)


def test_same_month_draw_of_the_panel_matches_a_count_over_the_flagged_cuts():
    """The draw from q6_months equals, flagged cut by flagged cut, the mean share of eligible cuts that worsened
    in the cut's own signal month."""
    con = panel()
    start, end = date(2021, 6, 1), date(2022, 6, 1)
    cuts = con.execute("""SELECT signal_month, f_rule, f_base, f_lead, worsened
                          FROM bt_flags(1.0, 1.0, ?, ?)""", [start, end]).fetchall()
    share = {}
    for month in {c[0] for c in cuts}:
        mine = [c for c in cuts if c[0] == month]
        share[month] = sum(c[4] for c in mine) / len(mine)
    got = backtest_ci.metrics(backtest_ci.months(con, start, end))
    for i, name in ((1, "rule"), (2, "baseline"), (3, "leading")):
        flagged = [share[c[0]] for c in cuts if c[i]]
        assert flagged, name
        assert got[f"draw_{name}"] == pytest.approx(sum(flagged) / len(flagged), abs=1e-12), name
        hits = sum(1 for c in cuts if c[i] and c[4]) / len(flagged)
        assert got[f"{name}_minus_draw"] == pytest.approx(hits - sum(flagged) / len(flagged), abs=1e-12), name


def test_the_draw_metrics_leave_the_older_intervals_as_they_were(monkeypatch):
    """The bootstrap resamples months, not metrics: adding the draw did not move the published intervals."""
    rows = [month_row(i, 50 + i % 7, 10 + (i * 7) % 31, 5 + i % 4, 2 + i % 3, 1 + i % 4, 6 + i % 5, 3 + i % 4)
            for i in range(40)]
    full = backtest_ci.bootstrap(rows)["metrics"]
    older = ("base_rate", "precision_rule", "precision_baseline", "precision_leading", "rule_minus_base",
             "baseline_minus_base", "leading_minus_base", "leading_minus_rule")
    complete = backtest_ci.metrics
    monkeypatch.setattr(backtest_ci, "metrics", lambda r: {k: v for k, v in complete(r).items() if k in older})
    only_older = backtest_ci.bootstrap(rows)["metrics"]
    assert set(only_older) == set(older)
    for k in older:
        assert only_older[k] == full[k], k
