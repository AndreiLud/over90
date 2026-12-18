"""The backtest must use only data available at each signal month."""

from __future__ import annotations

from datetime import date

from helpers import cell, make_db, months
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
