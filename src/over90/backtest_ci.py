"""Uncertainty of the backtest: moving block bootstrap over signal months.

Twelve-month outcomes of consecutive signal months overlap, so months are not independent.
Resampling blocks of 12 consecutive months keeps that dependence. The seed is fixed so the
intervals are reproducible.
"""

from __future__ import annotations

import random

BLOCK = 12
REPS = 2000
SEED = 90


def _ratio(rows, num, den):
    d = sum(r[den] for r in rows)
    return sum(r[num] for r in rows) / d if d else float("nan")


def metrics(rows: list[dict]) -> dict:
    base = _ratio(rows, "n_worsened", "n_eligible")
    rule = _ratio(rows, "n_rule_hits", "n_rule")
    baseline = _ratio(rows, "n_baseline_hits", "n_rule")
    leading = _ratio(rows, "n_leading_hits", "n_leading")
    return {
        "base_rate": base,
        "precision_rule": rule,
        "precision_baseline": baseline,
        "precision_leading": leading,
        "rule_minus_base": rule - base,
        "baseline_minus_base": baseline - base,
        "leading_minus_base": leading - base,
        "leading_minus_rule": leading - rule,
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


def from_db(con, start, end) -> dict:
    cols = ["signal_month", "n_eligible", "n_worsened", "n_rule", "n_rule_hits",
            "n_baseline_hits", "n_leading", "n_leading_hits"]
    data = con.execute(
        f"SELECT {', '.join(cols)} FROM q6_months WHERE signal_month BETWEEN ? AND ? ORDER BY signal_month",
        [start, end],
    ).fetchall()
    rows = [dict(zip(cols, r)) for r in data]
    return bootstrap(rows)
