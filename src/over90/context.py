"""Long history and macro context: the inputs of the screens organised by period.

* history: the national rate (total, individuals, businesses), the 15 to 90 day ratio, the Selic
  target and the unemployment rate, month by month over the whole window.
* associations: the lagged association between the 12-month change of the rate and the 12-month
  change of each macro series (see lags.py).
"""

from __future__ import annotations

from datetime import date

from . import lags
from .config import Settings

GROUPS = ("Total", "PF", "PJ")


def _month_key(d: date) -> str:
    return d.strftime("%Y-%m")


def rate_series(con) -> dict[str, dict[date, float]]:
    out: dict[str, dict[date, float]] = {g: {} for g in GROUPS}
    for grp, month, rate in con.execute("SELECT grp, month, rate FROM q1_national ORDER BY month").fetchall():
        out[grp][month] = rate
    return out


def macro_series(con) -> dict[str, dict[date, float]]:
    out: dict[str, dict[date, float]] = {}
    for series, month, value in con.execute("SELECT series, month, value FROM macro_series ORDER BY month").fetchall():
        out.setdefault(series, {})[month] = value
    return out


def history(con, settings: Settings) -> dict:
    """Monthly values from the first month of the window to the last month of SCR.data."""
    last = con.execute("SELECT max(month) FROM fact_credit").fetchone()[0]
    rows = con.execute("""SELECT grp, month, rate, rate_1590 FROM q1_national ORDER BY grp, month""").fetchall()
    national: dict[str, list] = {}
    for grp, month, rate, r1590 in rows:
        national.setdefault(grp, []).append([_month_key(month), rate, r1590])
    macro = {}
    for series, values in macro_series(con).items():
        macro[series] = [[_month_key(m), v] for m, v in sorted(values.items()) if settings.first_month <= m <= last]
    return {"first_month": _month_key(settings.first_month), "last_month": _month_key(last),
            "break_month": _month_key(settings.break_month), "national": national, "macro": macro}


def crosses_break(settings: Settings):
    """Rate changes ending from the break month to 11 months later compare two accounting rules."""
    start = settings.break_month
    end = lags.shift(start, -11)
    return lambda t: start <= t <= end


def associations(con, settings: Settings, pandemic: dict | None = None) -> dict:
    """For each macro series and client group: lag profile, best lag, interval, surrogate p, months used.

    Two windows test whether the association holds on both sides of the pandemic: rate changes that
    end before it starts, and changes that start after it ends (and end before the accounting change).
    Each window is analysed on its own months only and read at the main lag. The association is
    called stable when it is told apart from chance overall and, in both windows, has the same sign at
    the main lag with |r| of at least 0.3.
    """
    last = con.execute("SELECT max(month) FROM fact_credit").fetchone()[0]
    rates = rate_series(con)
    macros = macro_series(con)
    main_excluded = crosses_break(settings)
    common = dict(max_lag=settings.lag_max, reps=settings.lag_reps, block=settings.lag_block,
                  seed=settings.lag_seed, level=settings.lag_level)
    windows = {}
    if pandemic:
        # first = data month 12 months before the first change used; last = last change used.
        windows["before_pandemic"] = (settings.first_month, lags.shift(pandemic["start"], 1))
        after_first_change = lags.shift(pandemic["end"], -13)
        windows["after_pandemic"] = (lags.shift(after_first_change, 12), lags.shift(settings.break_month, 1))
    out = {"max_lag": settings.lag_max, "method": "pearson on 12-month changes", "groups": {},
           "windows": {name: {"first_change": lags.shift(a, -12), "last_change": b} for name, (a, b) in windows.items()}}
    for series, values in sorted(macros.items()):
        for grp in GROUPS:
            main = lags.analyse(rates[grp], values, settings.first_month, last, main_excluded, **common)
            main["sensitivity"] = {}
            for name, (first, end) in windows.items():
                alt = lags.analyse(rates[grp], values, first, end, lambda t: False, **common)
                at_main = (lags.analyse(rates[grp], values, first, end, lambda t: False, fixed_lag=main["best_lag"], **common)
                           if main.get("best_lag") is not None else {})
                main["sensitivity"][name] = {"best_lag": alt.get("best_lag"), "r": alt.get("r"), "n_months": alt.get("n_months"),
                                             "strength": alt.get("strength"), "p_value": alt.get("p_value"),
                                             "r_at_main_lag": at_main.get("r"), "ci": alt.get("ci")}
            main["stable"] = _stable(main)
            out["groups"].setdefault(series, {})[grp] = main
    return out


def _stable(main: dict) -> bool | None:
    sens = main.get("sensitivity", {})
    if "before_pandemic" not in sens or main.get("r") is None:
        return None
    if main.get("strength") in ("none", "indistinct"):
        return False
    for name in ("before_pandemic", "after_pandemic"):
        r = sens[name].get("r_at_main_lag")
        if r is None or abs(r) < 0.3 or (r > 0) != (main["r"] > 0):
            return False
    return True


def summary(assoc: dict) -> dict:
    """The part of the associations that goes to facts.json (no full profiles)."""
    out = {"max_lag": assoc["max_lag"], "method": assoc["method"], "windows": assoc.get("windows")}
    for series, groups in assoc["groups"].items():
        out[series] = {}
        for grp, a in groups.items():
            ci = a.get("ci") or {}
            out[series][grp.lower()] = {
                "best_lag": a["best_lag"], "r": a["r"], "ci_low": ci.get("low"), "ci_high": ci.get("high"),
                "lag_low": ci.get("lag_low"), "lag_high": ci.get("lag_high"), "share_near_lag": ci.get("share_near_lag"),
                "n_months": a["n_months"], "first_month": _month_key(a["first_month"]) if a.get("first_month") else None,
                "last_month": _month_key(a["last_month"]) if a.get("last_month") else None,
                "direction": a.get("direction"), "strength": a["strength"], "stable": a.get("stable"),
                "p_value": a.get("p_value"), "shifts": a.get("shifts"),
                "sensitivity": {name: {k: v.get(k) for k in ("best_lag", "r", "n_months", "strength", "p_value", "r_at_main_lag")}
                                for name, v in a.get("sensitivity", {}).items()},
            }
    return out
