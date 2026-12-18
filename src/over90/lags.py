"""Lagged association between the over 90 rate and the macro series.

The comparison uses 12-month changes, never levels: two series that both drift up over ten
years correlate in levels without any link between them. For each lag k from 0 to the maximum,
the 12-month change of the rate in month t is paired with the 12-month change of the macro series
in month t minus k. The lag with the largest absolute correlation is reported with a percentile
interval from a circular block bootstrap (12-month changes of neighbouring months overlap, so months
are resampled in blocks) and with the number of months used.

Twelve-month changes of the rate that cross the accounting change of January 2025 compare months
under different rules, so they are left out, as in the normal range.

This measures association in time. It says that two movements coincide, or that one came after
the other, never that one caused the other.
"""

from __future__ import annotations

import math
import random
from datetime import date


def shift(month: date, k: int) -> date:
    index = month.year * 12 + month.month - 1 - k
    return date(index // 12, index % 12 + 1, 1)


def yoy(values: dict[date, float]) -> dict[date, float]:
    """12-month change: the month minus the same month a year earlier."""
    return {m: v - values[shift(m, 12)] for m, v in values.items() if shift(m, 12) in values}


def pearson(pairs: list[tuple[float, float]]) -> float | None:
    n = len(pairs)
    if n < 3:
        return None
    mx = sum(p[0] for p in pairs) / n
    my = sum(p[1] for p in pairs) / n
    sxx = sum((p[0] - mx) ** 2 for p in pairs)
    syy = sum((p[1] - my) ** 2 for p in pairs)
    if sxx <= 0 or syy <= 0:
        return None
    sxy = sum((p[0] - mx) * (p[1] - my) for p in pairs)
    return sxy / math.sqrt(sxx * syy)


def panel(rate_change: dict[date, float], macro_change: dict[date, float], months: list[date],
          max_lag: int) -> list[tuple[float | None, list[float | None]]]:
    """One row per month t: the rate change (None when excluded) and the macro change at t minus k."""
    return [(rate_change.get(t), [macro_change.get(shift(t, k)) for k in range(max_lag + 1)]) for t in months]


def profile(rows, max_lag: int) -> list[dict]:
    out = []
    for k in range(max_lag + 1):
        pairs = [(x[k], y) for y, x in rows if y is not None and x[k] is not None]
        out.append({"lag": k, "r": pearson(pairs), "n": len(pairs)})
    return out


def best(prof: list[dict]) -> dict | None:
    candidates = [p for p in prof if p["r"] is not None]
    return max(candidates, key=lambda p: (abs(p["r"]), -p["lag"])) if candidates else None


def strength(r: float | None, low: float | None, high: float | None, p_value: float | None = None,
             alpha: float = 0.10) -> str:
    """Words for the site. An association is told apart from chance only if the surrogate test says so
    (p at most `alpha`) and the bootstrap interval does not cross zero; only then does its size count."""
    if r is None or low is None or high is None:
        return "none"
    if low <= 0 <= high or (p_value is not None and p_value > alpha):
        return "indistinct"
    size = abs(r)
    return "weak" if size < 0.3 else "moderate" if size < 0.6 else "strong"


def _quantile(values, q):
    if not values:
        return None
    pos = q * (len(values) - 1)
    i = int(pos)
    j = min(i + 1, len(values) - 1)
    return values[i] + (values[j] - values[i]) * (pos - i)


def bootstrap(rows, max_lag: int, lag: int, reps: int, block: int, seed: int, level: float) -> dict:
    """Circular block bootstrap of the whole lag search.

    Each replicate draws blocks of consecutive months (wrapping from the end to the start, so the
    first and last months are drawn as often as the others), finds its own best lag and keeps the
    correlation there, signed in the direction of the original result. The interval therefore
    includes the uncertainty of choosing the lag.
    """
    rng = random.Random(seed)
    rows = [r for r in rows if r[0] is not None]
    n = len(rows)
    if n < 3:
        return {"low": None, "high": None, "lag_low": None, "lag_high": None, "share_near_lag": None,
                "replications": 0, "block_months": block, "level": level}
    block = max(1, min(block, n))
    ring = rows + rows[:block - 1]
    at_best, chosen = [], []
    for _ in range(reps):
        sample = []
        while len(sample) < n:
            s = rng.randrange(n)
            sample.extend(ring[s:s + block])
        prof = profile(sample[:n], max_lag)
        top = best(prof)
        if top is not None:
            at_best.append(top["r"])
            chosen.append(top["lag"])
    at_best.sort()
    chosen.sort()
    lo_q, hi_q = (1 - level) / 2, 1 - (1 - level) / 2
    return {
        "low": _quantile(at_best, lo_q), "high": _quantile(at_best, hi_q),
        "lag_low": _quantile(chosen, lo_q), "lag_high": _quantile(chosen, hi_q),
        "share_near_lag": (sum(1 for c in chosen if abs(c - lag) <= 2) / len(chosen)) if chosen else None,
        "replications": reps, "block_months": block, "level": level,
    }


def surrogate_p(rate_change: dict[date, float], macro_change: dict[date, float], months: list[date],
                max_lag: int, observed: float, min_shift: int = 24) -> dict:
    """Chance of a maximum |r| this large between unrelated series with the same persistence.

    The macro change series is shifted in a circle by every offset of at least `min_shift` months
    (each shift keeps its autocorrelation but breaks its timing with the rate), and the whole lag
    search is repeated. p is the share of shifts whose largest |r| reaches the observed one;
    `hits` is how many shifts did.
    """
    keys = sorted(macro_change)
    values = [macro_change[k] for k in keys]
    L = len(values)
    shifts = range(min_shift, L - min_shift + 1)
    hits = 0
    total = 0
    for s in shifts:
        rotated = {k: values[(i - s) % L] for i, k in enumerate(keys)}
        top = best(profile(panel(rate_change, rotated, months, max_lag), max_lag))
        if top is None:
            continue
        total += 1
        if abs(top["r"]) >= abs(observed) - 1e-12:
            hits += 1
    return {"p_value": (hits + 1) / (total + 1) if total else None, "shifts": total, "hits": hits if total else None,
            "min_shift": min_shift}


def window_months(first: date, last: date) -> list[date]:
    months, t = [], first
    while t <= last:
        months.append(t)
        t = shift(t, -1)
    return months


def analyse(rate: dict[date, float], macro: dict[date, float], first: date, last: date, excluded,
            max_lag: int, reps: int, block: int, seed: int, level: float, fixed_lag: int | None = None) -> dict:
    """Full result for one pair (rate series, macro series).

    `first` is the first month of the data, so the first rate change ends 12 months later; `last` is
    the last month used. `excluded(t)` leaves out single months. With `fixed_lag`, the result is read
    at that lag instead of the best one (used to check a window at the main lag).
    """
    rate_change, macro_change, months, rows, prof = _search(rate, macro, first, last, excluded, max_lag)
    top = best(prof) if fixed_lag is None else (prof[fixed_lag] if prof[fixed_lag]["r"] is not None else None)
    if top is None:
        return {"profile": prof, "best_lag": None, "r": None, "n_months": 0, "strength": "none"}
    ci = bootstrap(rows, max_lag, top["lag"], reps, block, seed, level)
    null = surrogate_p({t: v for t, v in rate_change.items() if t in set(months)}, macro_change, months, max_lag, top["r"])
    used = _used(rows, months, top["lag"])
    return {
        "profile": prof,
        "best_lag": top["lag"], "r": top["r"], "n_months": top["n"],
        "first_month": used[0] if used else None, "last_month": used[-1] if used else None,
        "ci": ci, "p_value": null["p_value"], "shifts": null["shifts"], "n_as_strong": null["hits"],
        "direction": "same" if top["r"] > 0 else "opposite",
        "strength": strength(top["r"], ci["low"], ci["high"], null["p_value"]),
    }


def _search(rate, macro, first, last, excluded, max_lag):
    rate_change = {t: v for t, v in yoy(rate).items() if not excluded(t)}
    macro_change = yoy(macro)
    months = window_months(shift(first, -12), last)
    rows = panel(rate_change, macro_change, months, max_lag)
    return rate_change, macro_change, months, rows, profile(rows, max_lag)


def _used(rows, months, lag):
    return [m for (y, x), m in zip(rows, months) if y is not None and x[lag] is not None]


def search_only(rate: dict[date, float], macro: dict[date, float], first: date, last: date, excluded,
                max_lag: int, main_lag: int | None = None) -> dict:
    """The lag search alone, without the bootstrap or the test against chance (for a sensitivity cut).

    Returns the best lag, its r and months used, and the r at `main_lag` when given.
    """
    _, _, months, rows, prof = _search(rate, macro, first, last, excluded, max_lag)
    top = best(prof)
    at_main = prof[main_lag]["r"] if main_lag is not None and 0 <= main_lag <= max_lag else None
    if top is None:
        return {"best_lag": None, "r": None, "n_months": 0, "r_at_main_lag": at_main}
    used = _used(rows, months, top["lag"])
    return {"best_lag": top["lag"], "r": top["r"], "n_months": top["n"],
            "first_month": used[0] if used else None, "last_month": used[-1] if used else None,
            "r_at_main_lag": at_main}
