"""Periods and events: the reading of the data next to what happened in the country.

* data/periods.csv: named periods that cover the whole window without gaps. They change at the
  start of the pandemic and, since then, at each turn of the Selic cycle (the first hike after cuts
  or the first cut after hikes, read from SGS series 432). The criterion is in decisions.md.
* data/events.csv: dated events with a primary source or reference press.

Period rates are ratios of sums over all months of the period (the portfolio-weighted mean of the
monthly rates), like every other rate in the project. The index divides each month's rate by the
rate of the first period (before the pandemic) and multiplies by 100, so that modalities with very
different levels can be compared on one scale.
"""

from __future__ import annotations

import csv
import statistics
from datetime import date
from decimal import ROUND_HALF_UP, Decimal

from . import backtest_ci
from .config import Settings

def _month(text: str) -> date:
    year, month = text.split("-")[:2]
    return date(int(year), int(month), 1)


def load_periods(settings: Settings, last: date) -> list[dict]:
    rows = []
    with settings.periods_csv.open(encoding="utf-8") as handle:
        for row in csv.DictReader(handle, delimiter=";"):
            rows.append({
                "id": row["period_id"], "start": _month(row["start_month"]),
                "end": _month(row["end_month"]) if row["end_month"] else last,
                "open": not row["end_month"],
                "label_pt": row["label_pt"], "label_en": row["label_en"],
                "short_pt": row.get("short_pt") or row["label_pt"], "short_en": row.get("short_en") or row["label_en"],
                "starts_with_event": row["starts_with_event"] or None,
            })
    return rows


def check_periods(periods: list[dict], first: date, last: date) -> list[str]:
    """Problems with the period table: gaps, overlaps, or a window not fully covered."""
    problems = []
    if not periods:
        return ["no periods"]
    if periods[0]["start"] > first:
        problems.append(f"first period starts in {periods[0]['start']:%Y-%m}, after {first:%Y-%m}")
    for a, b in zip(periods, periods[1:]):
        nxt = date(a["end"].year + (a["end"].month == 12), a["end"].month % 12 + 1, 1)
        if b["start"] != nxt:
            problems.append(f"{a['id']} ends {a['end']:%Y-%m} but {b['id']} starts {b['start']:%Y-%m}")
    if periods[-1]["end"] < last:
        problems.append(f"last period ends in {periods[-1]['end']:%Y-%m}, before {last:%Y-%m}")
    for p in periods:
        if p["end"] < p["start"]:
            problems.append(f"{p['id']} ends before it starts")
    return problems


def load_events(settings: Settings) -> list[dict]:
    rows = []
    with settings.events_csv.open(encoding="utf-8") as handle:
        for row in csv.DictReader(handle, delimiter=";"):
            rows.append({k: (v if v != "" else None) for k, v in row.items()})
    for row in rows:
        row["importance"] = int(row["importance"])
        row["highlight"] = row.get("highlight") == "1"
    return rows


def period_of(periods: list[dict], month: date) -> str | None:
    for p in periods:
        if p["start"] <= month <= p["end"]:
            return p["id"]
    return None


def modality_groups(con, top: int = 5) -> dict[tuple[str, str], str]:
    """The `top` modalities of each client type by portfolio in the last month; the rest are 'other'."""
    rows = con.execute("""
        SELECT client, modality_id, row_number() OVER (PARTITION BY client ORDER BY portfolio DESC) AS rk
        FROM series WHERE level = 'client_modality' AND month = (SELECT max(month) FROM series)""").fetchall()
    return {(c, m): (m if rk <= top else "other") for c, m, rk in rows}


def _grouped(con, groups: dict[tuple[str, str], str]) -> str:
    """SQL for monthly sums by series: country, client type and client by modality group."""
    values = ", ".join(f"('{c}', '{m}', '{g}')" for (c, m), g in sorted(groups.items())) or "(NULL, NULL, NULL)"
    return f"""
        WITH mg(client, modality_id, grp) AS (VALUES {values}),
        base AS (
            SELECT 'Total' AS client, '' AS grp, month, delinquent, portfolio, overdue_15_90
            FROM series WHERE level = 'br'
            UNION ALL
            SELECT client, '', month, delinquent, portfolio, overdue_15_90 FROM series WHERE level = 'client'
            UNION ALL
            SELECT s.client, mg.grp, s.month, s.delinquent, s.portfolio, s.overdue_15_90
            FROM series s JOIN mg USING (client, modality_id) WHERE s.level = 'client_modality'),
        monthly AS (
            SELECT client, grp, month, sum(delinquent) AS delinquent, sum(portfolio) AS portfolio,
                   sum(overdue_15_90) AS overdue_15_90
            FROM base GROUP BY ALL)"""


def period_rates(con, periods: list[dict], groups: dict[tuple[str, str], str]) -> list[dict]:
    """Ratio of sums per period for the country, each client type and each client and modality group."""
    cases = " ".join(f"WHEN month BETWEEN DATE '{p['start']}' AND DATE '{p['end']}' THEN '{p['id']}'" for p in periods)
    rows = con.execute(_grouped(con, groups) + f"""
        SELECT client, grp, CASE {cases} END AS period, 100 * sum(delinquent) / sum(portfolio) AS rate,
               100 * sum(overdue_15_90) / sum(portfolio) AS rate_1590, avg(portfolio) AS mean_portfolio,
               count(*) AS months
        FROM monthly GROUP BY client, grp, period HAVING period IS NOT NULL ORDER BY client, grp, period""").fetchall()
    keys = ("client", "group", "period", "rate", "rate_1590", "mean_portfolio", "months")
    return [dict(zip(keys, r)) for r in rows]


def index_series(con, base: dict, groups: dict[tuple[str, str], str]) -> list[dict]:
    """Monthly rate as an index: rate of the base period (before the pandemic) = 100."""
    rows = con.execute(_grouped(con, groups) + f""",
        b AS (
            SELECT client, grp, sum(delinquent) / sum(portfolio) AS base_rate FROM monthly
            WHERE month BETWEEN DATE '{base['start']}' AND DATE '{base['end']}' GROUP BY ALL)
        SELECT m.client, m.grp, m.month, 100 * (m.delinquent / m.portfolio) / b.base_rate AS idx,
               100 * m.delinquent / m.portfolio AS rate
        FROM monthly m JOIN b USING (client, grp)
        WHERE b.base_rate > 0 AND m.portfolio > 0
        ORDER BY m.client, m.grp, m.month""").fetchall()
    keys = ("client", "group", "month", "index", "rate")
    return [dict(zip(keys, r)) for r in rows]


def list_history(con, min_band_obs: int, break_month: date | None = None) -> list[dict]:
    """Size of the watch list in each month, from the first month in which the rule can judge a cut.

    Months whose 12-month change compares two accounting rules (the break month and the 11 after it)
    are marked `cross_rule`, like in the normal range and the backtest.
    """
    rows = con.execute(f"""
        SELECT month, count(*) FILTER (WHERE eligible) AS eligible, count(*) FILTER (WHERE flagged) AS flagged,
               sum(portfolio) FILTER (WHERE flagged) / sum(portfolio) AS flagged_share_portfolio
        FROM series_rule WHERE level = 'cut'
        GROUP BY month HAVING count(*) FILTER (WHERE eligible AND band_n >= {int(min_band_obs)}) > 0
        ORDER BY month""").fetchall()
    out = []
    for month, eligible, flagged, share_pf in rows:
        cross = False
        if break_month is not None:
            months_after = (month.year - break_month.year) * 12 + month.month - break_month.month
            cross = 0 <= months_after <= 11
        out.append({"month": month, "eligible": eligible, "flagged": flagged,
                    "share": flagged / eligible if eligible else None, "share_portfolio": share_pf, "cross_rule": cross})
    return out


def backtest_by_period(con, periods: list[dict], start: date, end: date) -> list[dict]:
    """The backtest metrics for the signal months of each period inside the main test window.

    Signals after the main window have outcomes under the accounting rules of 2025, so they stay out,
    as in the main test.
    """
    months = backtest_ci.months(con, start, end)
    out = []
    for p in periods:
        rows = [m for m in months if p["start"] <= m["signal_month"] <= p["end"]]
        if not rows:
            continue
        ci = backtest_ci.bootstrap(rows)
        out.append({"period": p["id"], "months": len(rows), "first": rows[0]["signal_month"],
                    "last": rows[-1]["signal_month"], "ci": ci})
    return out


def pre_rule_max(con, break_month: date) -> dict:
    """For the country and each client type: the highest monthly rate before the accounting change."""
    out = {}
    for grp, month, rate in con.execute("""
            SELECT grp, arg_max(month, rate), max(rate) FROM q1_national WHERE month < ? GROUP BY grp""",
            [break_month]).fetchall():
        out[grp.lower()] = {"rate": rate, "month": month}
    return out


def record_1590(con) -> dict:
    """For the country and each client type: the highest 15 to 90 day ratio of the series, its month,
    and whether the last month is that high."""
    out = {}
    for grp in ("Total", "PF", "PJ"):
        rows = con.execute("SELECT month, rate_1590 FROM q1_national WHERE grp = ? AND rate_1590 IS NOT NULL ORDER BY month",
                           [grp]).fetchall()
        if not rows:
            continue
        month, rate = max(rows, key=lambda r: (r[1], r[0]))
        out[grp.lower()] = {"rate": rate, "month": month, "is_series_high": month == rows[-1][0]}
    return out


def typical_share(history: list[dict]) -> dict:
    """Median monthly share of the eligible cuts on the list, without the months whose 12-month change
    crosses the accounting change (as for the peak)."""
    shares = [h["share"] for h in history if not h.get("cross_rule") and h["share"] is not None]
    return {"typical_share": statistics.median(shares) if shares else None, "typical_n_months": len(shares)}


def above_as_shown(index: float) -> bool:
    """True when an index (base = 100) reads above 1,0 in times with one decimal, as the screens show it:
    the value as written to the JSON (4 decimals) over 100, rounded half away from zero. 101.03 reads 1,0
    and is not above; 105 reads 1,1 (render.num and lib.js fmt round the same way)."""
    shown = Decimal(repr(round(float(index), 4) / 100)).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP)
    return shown > 1


def group_facts(rates: list[dict], index: list[dict], periods: list[dict], last: date,
                order: dict[str, list[str]], rest_id: str, base_id: str | None = None) -> dict:
    """Period numbers by modality group (every group, the rest group included).

    * movers_by_group: for each client type, the change of every group from the first period to the
      last, the group that rose the most and the one that rose the least (or fell), among all groups
      (`worst`, `best`) and among the named groups only (`worst_named`, `best_named`).
    * index_by_group: the index of every group in the last month (rate in the base period = 100), sorted
      from the highest, the id of the base period, and per client type the count above 100 and the count
      that reads above 1,0x with one decimal (n_above_shown).
    """
    by = {}
    for r in rates:
        by.setdefault((r["client"], r["group"]), {})[r["period"]] = r["rate"]
    first, final = periods[0]["id"], periods[-1]["id"]
    last_index = {(r["client"], r["group"]): (r["index"], r["rate"]) for r in index if r["month"] == last}
    movers, idx_rows, by_client = {}, [], {}
    for client in ("PF", "PJ"):
        items = []
        for g in order.get(client, []):
            vals = by.get((client, g), {})
            if first in vals and final in vals and vals[first] is not None and vals[final] is not None:
                items.append({"group": g, "first": vals[first], "last": vals[final], "change_pp": vals[final] - vals[first],
                              "ratio": vals[final] / vals[first] if vals[first] else None})
        ranked = sorted(items, key=lambda x: x["change_pp"], reverse=True)
        named = [x for x in ranked if x["group"] != rest_id]
        movers[client.lower()] = {
            "groups": items, "worst": ranked[0] if ranked else None, "best": ranked[-1] if ranked else None,
            "worst_named": named[0] if named else None, "best_named": named[-1] if named else None,
            "n_worse": sum(1 for x in items if x["change_pp"] > 0), "n": len(items)}
        rows = [{"client": client, "group": g, "index": last_index[(client, g)][0], "rate": last_index[(client, g)][1]}
                for g in order.get(client, []) if (client, g) in last_index]
        idx_rows += rows
        ranked_idx = sorted(rows, key=lambda x: x["index"], reverse=True)
        named_idx = [x for x in ranked_idx if x["group"] != rest_id]
        by_client[client] = {"n_above_100": sum(1 for x in rows if x["index"] > 100),
                             "n_above_shown": sum(1 for x in rows if above_as_shown(x["index"])), "n_groups": len(rows),
                             "top": ranked_idx[0] if ranked_idx else None, "top_named": named_idx[0] if named_idx else None}
    idx_rows.sort(key=lambda x: x["index"], reverse=True)
    return {
        "movers_by_group": movers,
        "index_by_group": {"month": last, "base_period_id": base_id, "groups": idx_rows,
                           "n_above_100": sum(1 for x in idx_rows if x["index"] > 100),
                           "n_above_shown": sum(1 for x in idx_rows if above_as_shown(x["index"])), "n_groups": len(idx_rows),
                           "by_client": by_client},
    }


def record_since(con) -> dict:
    """For the country and each client type: is the last rate the highest of the series, and since when."""
    out = {}
    for grp in ("Total", "PF", "PJ"):
        rows = con.execute("SELECT month, rate FROM q1_national WHERE grp = ? ORDER BY month", [grp]).fetchall()
        last_month, last_rate = rows[-1]
        higher = [m for m, r in rows[:-1] if r >= last_rate]
        out[grp.lower()] = {"is_series_high": not higher, "higher_last": max(higher) if higher else None,
                            "series_start": rows[0][0]}
    return out


BT_ESTIMATES = ("base_rate", "precision_rule", "precision_baseline", "precision_leading", "rule_minus_base",
                "leading_minus_base", "draw_rule", "draw_baseline", "draw_leading", "rule_minus_draw",
                "baseline_minus_draw", "leading_minus_draw")


def backtest_period_item(b: dict) -> dict:
    """One period of the backtest: the estimates at the top level (the old keys and the same-month draw of
    each criterion with its difference) and the bootstrap of the period under `ci`.

    A period with no more signal months than the block length has a single block to resample, so every
    replication repeats the period and the interval would only repeat the estimate: its `low` and `high`
    are left empty (`ci.resampled` false)."""
    ci = b["ci"]
    m = ci["metrics"]
    resampled = b["months"] > ci["block_months"]
    return ({"period": b["period"], "months": b["months"], "first": b["first"], "last": b["last"]}
            | {k: m[k]["estimate"] for k in BT_ESTIMATES}
            | {"ci": {"level": ci["level"], "block_months": ci["block_months"], "replications": ci["replications"],
                      "resampled": resampled,
                      "metrics": {k: {"estimate": v["estimate"], "low": v["low"] if resampled else None,
                                      "high": v["high"] if resampled else None} for k, v in m.items()}}})


def build_facts(periods: list[dict], rates: list[dict], index: list[dict], history: list[dict],
                bt_periods: list[dict], last: date) -> dict:
    """Numbers of the period screens that appear in text."""
    by = {}
    for r in rates:
        by.setdefault((r["client"], r["group"]), {})[r["period"]] = r["rate"]
    first, final = periods[0]["id"], periods[-1]["id"]
    plist = []
    for p in periods:
        plist.append({"id": p["id"], "start": p["start"], "end": p["end"], "open": p["open"],
                      "months": (p["end"].year - p["start"].year) * 12 + p["end"].month - p["start"].month + 1,
                      "total": by.get(("Total", ""), {}).get(p["id"]), "pf": by.get(("PF", ""), {}).get(p["id"]),
                      "pj": by.get(("PJ", ""), {}).get(p["id"])})
    movers = {}
    for client in ("PF", "PJ"):
        changes = []
        for (c, g), vals in by.items():
            if c == client and g and g != "other" and first in vals and final in vals:
                changes.append({"group": g, "first": vals[first], "last": vals[final], "change_pp": vals[final] - vals[first],
                                "ratio": vals[final] / vals[first] if vals[first] else None})
        changes.sort(key=lambda x: x["change_pp"], reverse=True)
        movers[client.lower()] = {"worst": changes[0] if changes else None, "best": changes[-1] if changes else None,
                                  "n_worse": sum(1 for x in changes if x["change_pp"] > 0), "n": len(changes)}
    last_index = {(r["client"], r["group"]): r["index"] for r in index if r["month"] == last}
    groups_idx = [{"client": c, "group": g, "index": v} for (c, g), v in last_index.items() if g and g != "other"]
    groups_idx.sort(key=lambda x: x["index"], reverse=True)
    comparable = [h for h in history if not h.get("cross_rule")]
    peak = max(comparable, key=lambda h: h["share"] or 0) if comparable else None
    # The lowest share after the peak (comparable months only, the first one on a tie).
    after = [h for h in comparable if peak and h["month"] > peak["month"] and h["share"] is not None]
    low = min(after, key=lambda h: h["share"]) if after else None
    bt = [backtest_period_item(b) for b in bt_periods]
    return {
        "list": plist, "first": first, "last": final,
        "change_pf_pp": plist[-1]["pf"] - plist[0]["pf"], "change_pj_pp": plist[-1]["pj"] - plist[0]["pj"],
        "movers": movers,
        "index": {"month": last, "total": last_index.get(("Total", "")), "pf": last_index.get(("PF", "")),
                  "pj": last_index.get(("PJ", "")), "groups": groups_idx,
                  "n_above_100": sum(1 for x in groups_idx if x["index"] > 100), "n_groups": len(groups_idx),
                  "by_client": {c: {"n_above_100": sum(1 for x in groups_idx if x["client"] == c and x["index"] > 100),
                                    "n_groups": sum(1 for x in groups_idx if x["client"] == c)} for c in ("PF", "PJ")}},
        "watch_list_history": None if not history else {
            "first_month": history[0]["month"], "peak_month": peak["month"], "peak_share": peak["share"],
            "peak_flagged": peak["flagged"], "peak_eligible": peak["eligible"],
            "low_month": low["month"] if low else None, "low_share": low["share"] if low else None,
            "last_share": history[-1]["share"], "last_flagged": history[-1]["flagged"]} | typical_share(history),
        "backtest_by_period": bt,
    }


def selic_turns(values: list[tuple[str, float]]) -> list[tuple[str, str]]:
    """Months in which the Selic target starts to move the other way: (YYYY-MM, 'hike' or 'cut').

    `values` are month-end targets in time order. The first change of the series counts as a turn.
    """
    turns, last_dir, prev = [], None, None
    for month, value in values:
        if prev is not None and value != prev:
            direction = "hike" if value > prev else "cut"
            if direction != last_dir:
                turns.append((month[:7], direction))
                last_dir = direction
        prev = value
    return turns
