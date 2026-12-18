"""Uncertainty of the backtest: moving block bootstrap over signal months.

Twelve-month outcomes of consecutive signal months overlap, so months are not independent.
Resampling blocks of 12 consecutive months keeps that dependence. The seed is fixed so the
intervals are reproducible.

Each criterion is compared with two references:
* the pooled base rate: cuts that worsened over eligible cuts, all signal months added together;
* the same-month draw of the criterion: for each signal month, the share of eligible cuts that
  worsened in that month, weighted by how many cuts the criterion flagged in it. It is the hit rate
  of a criterion that, in the same months and in the same numbers, picked cuts at random. A
  criterion that flags mostly in months when many cuts worsened is not rewarded for the timing.
"""

from __future__ import annotations

import random

BLOCK = 12
REPS = 2000
SEED = 90

# Cuts flagged by each criterion in a month. The baseline takes as many cuts as the rule flagged.
FLAGGED = {"rule": "n_rule", "baseline": "n_rule", "leading": "n_leading"}
MONTH_COLUMNS = ["signal_month", "n_eligible", "n_worsened", "n_rule", "n_rule_hits",
                 "n_baseline_hits", "n_leading", "n_leading_hits"]


def _ratio(rows, num, den):
    d = sum(r[den] for r in rows)
    return sum(r[num] for r in rows) / d if d else float("nan")


def same_month_draw(rows, flagged: str) -> float:
    """Sum over signal months of flagged × worsened / eligible, over the sum of flagged."""
    n = sum(r[flagged] for r in rows)
    if not n:
        return float("nan")
    return sum(r[flagged] * r["n_worsened"] / r["n_eligible"] for r in rows if r["n_eligible"]) / n


def metrics(rows: list[dict]) -> dict:
    base = _ratio(rows, "n_worsened", "n_eligible")
    rule = _ratio(rows, "n_rule_hits", "n_rule")
    baseline = _ratio(rows, "n_baseline_hits", "n_rule")
    leading = _ratio(rows, "n_leading_hits", "n_leading")
    draw = {k: same_month_draw(rows, col) for k, col in FLAGGED.items()}
    return {
        "base_rate": base,
        "precision_rule": rule,
        "precision_baseline": baseline,
        "precision_leading": leading,
        "rule_minus_base": rule - base,
        "baseline_minus_base": baseline - base,
        "leading_minus_base": leading - base,
        "leading_minus_rule": leading - rule,
        "draw_rule": draw["rule"],
        "draw_baseline": draw["baseline"],
        "draw_leading": draw["leading"],
        "rule_minus_draw": rule - draw["rule"],
        "baseline_minus_draw": baseline - draw["baseline"],
        "leading_minus_draw": leading - draw["leading"],
    }


def bootstrap(rows: list[dict], reps: int = REPS, block: int = BLOCK, seed: int = SEED, level: float = 0.90) -> dict:
    """Point estimates and percentile intervals for each metric."""
    rng = random.Random(seed)
    n = len(rows)
    if n == 0:
        return {"level": level, "block_months": block, "replications": 0, "metrics": {}}
    block = min(block, n)
    starts = list(range(0, n - block + 1))
    draws = {k: [] for k in metrics(rows)}
    for _ in range(reps):
        sample = []
        while len(sample) < n:
            s = rng.choice(starts)
            sample.extend(rows[s:s + block])
        for k, v in metrics(sample[:n]).items():
            draws[k].append(v)
    lo_q, hi_q = (1 - level) / 2, 1 - (1 - level) / 2
    out = {}
    for k, point in metrics(rows).items():
        values = sorted(v for v in draws[k] if v == v)
        out[k] = {
            "estimate": point,
            "low": values[int(lo_q * (len(values) - 1))] if values else None,
            "high": values[int(hi_q * (len(values) - 1))] if values else None,
        }
    return {"level": level, "block_months": block, "replications": reps, "metrics": out}


def months(con, start, end) -> list[dict]:
    """The rows of q6_months (one per signal month) from start to end."""
    data = con.execute(
        f"SELECT {', '.join(MONTH_COLUMNS)} FROM q6_months WHERE signal_month BETWEEN ? AND ? ORDER BY signal_month",
        [start, end],
    ).fetchall()
    return [dict(zip(MONTH_COLUMNS, r)) for r in data]


def from_db(con, start, end) -> dict:
    return bootstrap(months(con, start, end))
