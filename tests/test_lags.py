"""Lagged association between 12-month changes: the method, on series with a known answer."""

from __future__ import annotations

import json
import random
from datetime import date

import pytest

from over90 import lags, macro


def months(start: date, n: int) -> list[date]:
    return [lags.shift(start, -i) for i in range(n)]


def walk(seed: int, start: date, n: int) -> dict[date, float]:
    rng = random.Random(seed)
    value, out = 10.0, {}
    for m in months(start, n):
        value += rng.gauss(0, 0.5)
        out[m] = value
    return out


def test_twelve_month_change_is_against_the_same_month_a_year_before():
    values = {m: float(i) for i, m in enumerate(months(date(2020, 1, 1), 30))}
    change = lags.yoy(values)
    assert min(change) == date(2021, 1, 1)
    assert all(v == 12.0 for v in change.values())
    gap = dict(values)
    del gap[date(2020, 6, 1)]
    assert date(2021, 6, 1) not in lags.yoy(gap)


def test_a_known_lag_is_found_with_a_tight_interval():
    x = walk(1, date(2014, 1, 1), 160)
    rng = random.Random(2)
    y = {m: 0.4 * x[lags.shift(m, 5)] + rng.gauss(0, 0.2) for m in x if lags.shift(m, 5) in x}
    res = lags.analyse(y, x, date(2016, 6, 1), date(2026, 10, 1), lambda t: False, 18, 300, 12, 90, 0.9)
    assert res["best_lag"] == 5
    assert res["direction"] == "same"
    assert res["strength"] in ("moderate", "strong")
    assert res["ci"]["low"] > 0
    assert res["ci"]["low"] <= res["r"] <= res["ci"]["high"]


def test_an_opposite_movement_is_reported_as_opposite():
    x = walk(3, date(2014, 1, 1), 160)
    y = {m: -x[lags.shift(m, 2)] for m in x if lags.shift(m, 2) in x}
    res = lags.analyse(y, x, date(2016, 6, 1), date(2026, 10, 1), lambda t: False, 18, 100, 12, 90, 0.9)
    assert res["best_lag"] == 2
    assert res["direction"] == "opposite"
    assert res["r"] == pytest.approx(-1.0)


def test_excluded_months_are_left_out_of_the_count():
    x = walk(4, date(2014, 1, 1), 160)
    y = {m: x[m] for m in x}
    first, last = date(2016, 6, 1), date(2026, 10, 1)
    all_months = lags.analyse(y, x, first, last, lambda t: False, 0, 50, 12, 90, 0.9)
    break_year = lags.analyse(y, x, first, last, lambda t: date(2025, 1, 1) <= t <= date(2025, 12, 1), 0, 50, 12, 90, 0.9)
    assert all_months["n_months"] - break_year["n_months"] == 12
    assert all_months["first_month"] == date(2017, 6, 1)


def test_unrelated_series_are_rarely_told_apart_from_chance():
    """Persistent but unrelated series: the surrogate test must keep false alarms near its level."""
    alarms = 0
    for seed in range(30):
        x = walk(100 + seed, date(2014, 1, 1), 160)
        y = walk(500 + seed, date(2014, 1, 1), 160)
        res = lags.analyse(y, x, date(2016, 6, 1), date(2026, 10, 1), lambda t: False, 18, 60, 12, 90, 0.9)
        alarms += res["strength"] not in ("indistinct", "none")
    assert alarms <= 6


def test_a_real_lag_passes_the_surrogate_test():
    x = walk(11, date(2014, 1, 1), 160)
    rng = random.Random(12)
    y = {m: 0.5 * x[lags.shift(m, 6)] + rng.gauss(0, 0.15) for m in x if lags.shift(m, 6) in x}
    res = lags.analyse(y, x, date(2016, 6, 1), date(2026, 10, 1), lambda t: False, 18, 100, 12, 90, 0.9)
    assert res["p_value"] <= 0.05
    assert res["strength"] in ("moderate", "strong")


def test_bootstrap_is_reproducible():
    x = walk(7, date(2014, 1, 1), 160)
    y = {m: x[lags.shift(m, 3)] + 0.1 for m in x if lags.shift(m, 3) in x}
    a = lags.analyse(y, x, date(2016, 6, 1), date(2026, 10, 1), lambda t: False, 6, 100, 12, 90, 0.9)
    b = lags.analyse(y, x, date(2016, 6, 1), date(2026, 10, 1), lambda t: False, 6, 100, 12, 90, 0.9)
    assert a["ci"] == b["ci"]


def test_strength_words_follow_the_interval_and_the_surrogate_test():
    assert lags.strength(0.8, -0.1, 0.9) == "indistinct"
    assert lags.strength(0.2, 0.05, 0.4) == "weak"
    assert lags.strength(-0.45, -0.7, -0.2) == "moderate"
    assert lags.strength(0.7, 0.5, 0.85) == "strong"
    assert lags.strength(0.7, 0.5, 0.85, p_value=0.3) == "indistinct"


def test_daily_selic_becomes_the_value_in_force_at_month_end():
    daily = [("2026-11-03", 15.0), ("2026-11-28", 14.5), ("2026-12-10", 14.25), ("2027-01-20", 14.0)]
    assert macro.month_end_values(daily, date(2026, 12, 18)) == [("2026-11-01", 14.5), ("2026-12-01", 14.25)]


def test_associations_reach_facts_and_site(fixture_run):
    work = fixture_run["work"]
    settings = fixture_run["settings"]
    facts = json.loads((work / "site" / "data" / "facts.json").read_text(encoding="utf-8"))
    assoc = facts["associations"]
    for series in ("selic", "unemployment"):
        for grp in ("total", "pf", "pj"):
            a = assoc[series][grp]
            assert a["n_months"] > 0
            assert 0 <= a["best_lag"] <= settings.lag_max
            assert a["strength"] in ("indistinct", "weak", "moderate", "strong")
    history = json.loads((work / "site" / "data" / "history.json").read_text(encoding="utf-8"))
    assert history["national"]["PF"][0][0] == settings.first_month.strftime("%Y-%m")
    assert {"selic", "unemployment"} <= set(history["macro"])
    profile = json.loads((work / "site" / "data" / "lags.json").read_text(encoding="utf-8"))
    assert len(profile["groups"]["selic"]["PF"]["profile"]) == settings.lag_max + 1


def test_an_association_is_stable_only_if_both_sides_of_the_pandemic_agree():
    from over90.context import _stable

    def side(r):
        return {"r_at_main_lag": r}

    main = {"r": 0.8, "strength": "strong", "sensitivity": {"before_pandemic": side(0.7), "after_pandemic": side(0.9)}}
    assert _stable(main) is True
    main["sensitivity"]["after_pandemic"] = side(-0.9)
    assert _stable(main) is False
    main["sensitivity"]["after_pandemic"] = side(0.2)
    assert _stable(main) is False
    weak = {"r": 0.8, "strength": "indistinct", "sensitivity": {"before_pandemic": side(0.7), "after_pandemic": side(0.9)}}
    assert _stable(weak) is False
    assert _stable({"r": 0.8, "sensitivity": {}}) is None
