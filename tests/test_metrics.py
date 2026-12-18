"""Unit tests of the rate, the 12-month change, the normal range, the rule and the decomposition."""

from __future__ import annotations

from datetime import date

import pytest

from helpers import cell, make_db, months
from over90.config import Settings
from over90.export import direction

S = Settings(first_month=date(2020, 1, 1), first_year=2020, break_month=date(2023, 1, 1), min_band_obs=3)


def quantile_cont(values, q):
    v = sorted(values)
    pos = q * (len(v) - 1)
    lo = int(pos)
    hi = min(lo + 1, len(v) - 1)
    return v[lo] + (v[hi] - v[lo]) * (pos - lo)


def test_rate_is_ratio_of_sums_not_mean_of_rates():
    m = date(2020, 1, 1)
    con = make_db([cell(m, mod="emprestimos", portfolio=100.0, rate=0.10),
                   cell(m, mod="rural", portfolio=900.0, rate=0.01)], S)
    rate = con.execute("SELECT rate FROM series_rule WHERE level = 'uf_client' AND uf = 'SP' AND client = 'PF'").fetchone()[0]
    assert rate == pytest.approx(100 * (10 + 9) / 1000)  # 1.9%, not the 5.5% mean of the two rates


def test_change_is_in_points_against_same_month_a_year_before():
    cells = [cell(m, rate=0.05 + 0.001 * i) for i, m in enumerate(months(date(2020, 1, 1), 15)) if m != date(2020, 2, 1)]
    con = make_db(cells, S)
    got = dict(con.execute("""SELECT strftime(month, '%Y-%m'), d_rate FROM series_rule
                              WHERE level = 'cut' AND month >= DATE '2021-01-01'""").fetchall())
    assert got["2021-02"] is None                          # 2020-02 missing: no change, never the previous row
    assert got["2021-03"] == pytest.approx(100 * 0.012)    # 12 months x 0.1 p.p. = 1.2 p.p., not a 24% change
    assert got["2021-01"] == pytest.approx(1.2)


def test_normal_range_uses_only_the_past_and_skips_the_break():
    ms = months(date(2020, 1, 1), 60)
    path = [0.05 + 0.002 * ((i * 7) % 11) / 10 + 0.0005 * i for i in range(60)]
    con = make_db([cell(m, rate=r) for m, r in zip(ms, path)], S)
    rows = con.execute("""SELECT month, d_rate, band_valid, band_hi, band_lo, band_n FROM series_rule
                          WHERE level = 'cut' ORDER BY month""").fetchall()
    for t in (date(2022, 6, 1), date(2023, 6, 1), date(2024, 9, 1)):
        past = [r[1] for r in rows if r[0] < t and r[2]]
        current = next(r for r in rows if r[0] == t)
        assert current[5] == len(past)
        assert current[3] == pytest.approx(quantile_cont(past, 0.9))
        assert current[4] == pytest.approx(quantile_cont(past, 0.1))
    # Changes ending in 2023 cross the accounting break and never enter the range.
    assert not any(r[2] for r in rows if date(2023, 1, 1) <= r[0] < date(2024, 1, 1))
    # Changing the current value does not move the current range.
    path2 = path[:]
    path2[50] += 0.05
    con2 = make_db([cell(m, rate=r) for m, r in zip(ms, path2)], S)
    a = con.execute("SELECT band_hi FROM series_rule WHERE level = 'cut' AND month = ?", [ms[50]]).fetchone()[0]
    b = con2.execute("SELECT band_hi FROM series_rule WHERE level = 'cut' AND month = ?", [ms[50]]).fetchone()[0]
    assert a == pytest.approx(b)


def _history(key_kwargs, rates, sizes=None, start=date(2020, 1, 1)):
    ms = months(start, len(rates))
    sizes = sizes or [1e9] * len(rates)
    return [cell(m, rate=r, portfolio=s, **key_kwargs) for m, r, s in zip(ms, rates, sizes)]


def test_rule_needs_size_history_stability_known_band_and_rise_above_range():
    n = 30
    calm = [0.05 + 0.0005 * (i % 3) for i in range(n)]
    spike = calm[:-1] + [calm[-1] + 0.03]
    falling = [0.10 - 0.002 * i for i in range(n - 1)] + [0.10 - 0.002 * (n - 13) + 0.0011]
    jumpy = [1e9] * (n - 6) + [3e9] * 6                                            # portfolio triples in one month
    cells = (
        _history(dict(uf="SP"), spike)                                            # flagged
        + _history(dict(uf="RJ"), spike, sizes=[4e8] * n)                          # too small now
        + _history(dict(uf="MG"), spike, sizes=[4e8] * (n - 12) + [1e9] * 12)      # too small 12 months before
        + _history(dict(uf="BA", size="pf_indisp"), spike)                         # unknown income band
        + _history(dict(uf="PR"), falling)                                         # range below zero: threshold is 0
        + _history(dict(uf="SC"), spike, sizes=jumpy)                              # unstable portfolio
        + _history(dict(uf="GO"), spike[-15:], start=months(date(2020, 1, 1), n)[-15])  # only 3 past changes... and too few
    )
    con = make_db(cells, S.with_(min_band_obs=5))
    last = months(date(2020, 1, 1), n)[-1]
    got = {r[0]: (r[1], r[2], r[3], r[4]) for r in con.execute(
        "SELECT uf, eligible, flagged, threshold, band_n FROM series_rule WHERE level = 'cut' AND month = ?", [last]).fetchall()}
    assert got["SP"][:2] == (True, True)
    assert got["RJ"][:2] == (False, False)
    assert got["MG"][:2] == (False, False)
    assert got["BA"][:2] == (False, False)
    assert got["SC"][:2] == (False, False)
    assert got["GO"][3] < 5 and got["GO"][:2] == (False, False)
    assert got["PR"][2] == 0 and got["PR"][:2] == (True, True)


def test_decomposition_adds_up_and_handles_a_new_cell():
    t0, t1 = date(2020, 1, 1), date(2021, 1, 1)
    cells = [cell(t0, uf="SP", portfolio=600.0, rate=0.04), cell(t1, uf="SP", portfolio=700.0, rate=0.06),
             cell(t0, uf="RJ", portfolio=400.0, rate=0.02), cell(t1, uf="RJ", portfolio=200.0, rate=0.03),
             cell(t1, uf="MG", portfolio=100.0, rate=0.10)]
    con = make_db(cells, S, steps=("04_series.sql", "06_q1_national.sql", "10_q4_decomposition.sql"))
    s = dict(zip(["grp", "before", "now", "change", "rate_eff", "mix_eff", "n"],
                 con.execute("SELECT * FROM q4_summary WHERE grp = 'Total'").fetchone()))
    assert s["before"] == pytest.approx(100 * (24 + 8) / 1000)
    assert s["now"] == pytest.approx(100 * (42 + 6 + 10) / 1000)
    assert s["rate_eff"] + s["mix_eff"] == pytest.approx(s["change"], abs=1e-12)
    mg = con.execute("SELECT rate_effect, mix_effect, w1, r1 FROM q4_cells WHERE grp = 'Total' AND uf = 'MG'").fetchone()
    assert mg[0] == 0 and mg[1] == pytest.approx(mg[2] * mg[3])
    status = con.execute("SELECT status FROM chk_results WHERE check_id = 'decomposition_adds_up'").fetchone()[0]
    assert status == "pass"


def test_reclassification_between_size_bands_is_detected():
    ms = months(date(2020, 1, 1), 24)
    cells = []
    for i, m in enumerate(ms):
        moved = 3e9 if i >= 18 else 0.0                  # R$ 3 billion moves from Grande to Micro in month 18
        cells.append(cell(m, client="PJ", size="pj_micro", portfolio=2e9 + moved, rate=0.08 - 0.05 * moved / (2e9 + moved)))
        cells.append(cell(m, client="PJ", size="pj_grande", portfolio=10e9 - moved, rate=0.01))
    con = make_db(cells, S, steps=("04_series.sql", "05_reclassification.sql"))
    events = con.execute("SELECT strftime(month, '%Y-%m'), moved FROM reclass_events").fetchall()
    assert events == [("2021-07", pytest.approx(3e9))]
    marked = dict(con.execute("""SELECT key, reclassified FROM series_reclass
                                 WHERE month = DATE '2021-12-01' AND level = 'client_size'""").fetchall())
    assert marked["*|PJ|*|pj_micro"] is True


@pytest.mark.parametrize("change, expected", [(0.5, "up"), (-0.5, "down"), (0.001, "flat"), (None, "flat")])
def test_direction(change, expected):
    assert direction(change) == expected
