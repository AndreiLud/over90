"""Export the site JSON files, facts.json and the Power BI Parquet tables.

Every number the site or the READMEs quote in text is in site/data/facts.json, with a
direction field ("up", "down" or "flat") wherever a sentence needs a rise and a fall version.
Charts read the other JSON files.

Units: rates in percent; changes in percentage points (keys ending in _pp or named d);
shares, precision, coverage and base rates as fractions from 0 to 1; amounts in reais.
Level ranges are range_lo / range_hi (percent); change ranges are band_lo_pp / band_hi_pp.

Floats keep 4 decimals. These keep 8, so that the number on screen is rounded once, from the
exact value:
* fractions from 0 to 1 shown as percents with one decimal (shares, precision, coverage, base rates,
  same-month draws: the keys of PRECISE_KEY, and the share columns of heatmap.json and periods.json watch_list).
  With 4 decimals a share of 0.3294646 would be written 0.3295 and shown as 33.0% instead of 32.9%;
* the backtest metrics and their intervals, shown in points with one decimal;
* the correlations and p-values of the lag analysis (lags.json and facts.associations), shown with
  two decimals.

Modality breakdowns use the modality groups of groups.py (one set, names and order for every
screen). The keys that use them are new; the keys that list single modalities keep their meaning.

Files are written to a temporary folder first and moved into place only when the whole export
succeeded, so a failure never leaves a mix of old and new files.
"""

from __future__ import annotations

import json
import math
import re
import shutil
from datetime import date, timezone
from decimal import ROUND_HALF_UP, Decimal
from email.utils import parsedate_to_datetime
from pathlib import Path

from . import backtest_ci, context
from . import groups as group_tools
from . import periods as period_tools
from .config import SGS_NATIONAL, Settings

PRECISE_DIGITS = 8
# Keys whose values are fractions from 0 to 1 shown as percents: share, share_of_client, typical_share,
# eligible_share_portfolio, precision_rule, coverage_weighted, base_rate, draw, draw_leading and so on.
# Every float under such a key, at any depth, is written with PRECISE_DIGITS decimals.
PRECISE_KEY = re.compile(r"(?:^|_)(?:share|precision|coverage|base_rate|draw)(?:_|$)")


class Precise(float):
    """A float written with PRECISE_DIGITS decimals instead of the default."""


def precise(value):
    """The same structure with every float marked as Precise."""
    if isinstance(value, bool) or value is None:
        return value
    if isinstance(value, (float, Decimal)):
        return Precise(value)
    if isinstance(value, dict):
        return {k: precise(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [precise(v) for v in value]
    return value


def _clean(value, digits=4, key: str | None = None):
    if key is not None and PRECISE_KEY.search(key):
        value = precise(value)
    if isinstance(value, bool) or value is None or isinstance(value, (int, str)):
        return value
    if isinstance(value, Precise):
        if math.isnan(value) or math.isinf(value):
            return None
        return round(float(value), max(digits, PRECISE_DIGITS))
    if isinstance(value, float):
        if math.isnan(value) or math.isinf(value):
            return None
        return round(value, digits)
    if isinstance(value, date):
        return value.strftime("%Y-%m")
    if isinstance(value, dict):
        return {k: _clean(v, digits, k) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [_clean(v, digits) for v in value]
    return round(float(value), digits)  # Decimal


def rows(con, sql: str, params=None) -> list[dict]:
    cur = con.execute(sql, params or [])
    cols = [d[0] for d in cur.description]
    return [dict(zip(cols, r)) for r in cur.fetchall()]


def one(con, sql: str, params=None) -> dict:
    found = rows(con, sql, params)
    return found[0] if found else {}


def _write_json(path: Path, data) -> int:
    path.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(_clean(data), ensure_ascii=False, separators=(",", ":"))
    path.write_text(text + "\n", encoding="utf-8")
    return len(text.encode("utf-8"))


def direction(change, tol: float = 0.005) -> str:
    """'up', 'down' or 'flat' for a change in percentage points (tolerance 0.005 p.p.)."""
    if change is None:
        return "flat"
    return "up" if change > tol else ("down" if change < -tol else "flat")


def shown_direction(change, decimals: int = 1) -> str:
    """'up', 'down' or 'flat' as a change reads on screen: the value as written to the JSON (4 decimals),
    rounded to `decimals` half away from zero like render.py and lib.js. With one decimal, +0.0499 is
    'flat' (shown as 0,0) and +0.05 is 'up' (shown as +0,1)."""
    if change is None:
        return "flat"
    shown = Decimal(round(float(change), 4)).quantize(Decimal(1).scaleb(-decimals), rounding=ROUND_HALF_UP)
    return "up" if shown > 0 else ("down" if shown < 0 else "flat")


def _sign(x) -> int:
    return 1 if (x or 0) >= 0 else -1


def labels(con, modality_groups: dict | None = None) -> dict:
    out = {
        "client": {r["client"]: r for r in rows(con, "SELECT client, sort, label_pt, label_en, short_pt, short_en FROM dim_client")},
        "modality": {r["modality_id"]: r for r in rows(con, "SELECT modality_id, sort, label_pt, label_en, short_pt, short_en FROM dim_modality ORDER BY sort")},
        "size": {r["size_id"]: r for r in rows(con, "SELECT size_id, client, sort, unavailable, label_pt, label_en, short_pt, short_en FROM dim_size ORDER BY client, sort")},
        "uf": {r["uf"]: r for r in rows(con, "SELECT uf, name, region_id, region_pt, region_en, grid_x, grid_y FROM dim_uf ORDER BY uf")},
    }
    if modality_groups is not None:
        # Per client type, the ordered groups: id, sort, labels and member modalities (see groups.py).
        out["modality_groups"] = modality_groups
    return out


# Facts ------------------------------------------------------------------------------------

def _state_item(r):
    return {"uf": r["uf"], "rate": r["rate"], "prev_rate": r["prev_rate"], "change_pp": r["d_rate"],
            "direction": direction(r["d_rate"]), "share": r["share_of_national"], "above_range": r["above_range"]}


def _modality_item(r):
    return {"modality": r["modality_id"], "rate": r["rate"], "prev_rate": r["prev_rate"], "change_pp": r["d_rate"],
            "direction": direction(r["d_rate"]), "share": r["share_of_client"],
            "contribution_pp": r["total_effect"], "contribution_direction": direction(r["total_effect"]),
            "rate_effect_pp": r["rate_effect"], "above_range": r["above_range"]}


def _size_item(r):
    return {"size": r["size_id"], "rate": r["rate"], "prev_rate": r["prev_rate"], "change_pp": r["d_rate"],
            "direction": direction(r["d_rate"]), "share": r["share_of_client"], "reclassified": r["reclassified"]}


def _cut_item(r):
    return {"uf": r["uf"], "client": r["client"], "modality": r["modality_id"], "size": r["size_id"],
            "portfolio": r["portfolio"], "rate": r["rate"], "prev_rate": r["prev_rate"],
            "change_pp": r["d_rate"], "direction": direction(r["d_rate"]),
            "band_lo_pp": r["band_lo"], "band_hi_pp": r["band_hi"], "threshold_pp": r["threshold"],
            "excess_pp": r["excess_pp"], "excess_reais": r["excess_reais"],
            # The cut leaves the list when its 12-month change falls back to the threshold,
            # that is, when its rate is at or below this level (rate a year before + threshold).
            "exit_rate": r["prev_rate"] + r["threshold"],
            "also_leading": r["flagged_1590"], "reclassified": r["reclassified"]}


def _number(v):
    """None for a missing value or NaN (a ratio with nothing below it), the value otherwise."""
    return None if v is None or v != v else v


def with_draw(summary: list[dict], backtest: dict) -> list[dict]:
    """The rows of q6_summary with the same-month draw of their method next to the pooled base rate
    (`draw`, from facts.backtest.<window>.draw_<method>) and the difference `precision_minus_draw`."""
    out = []
    for r in summary:
        block = backtest.get(r["bt_window"]) or {}
        draw = block.get(f"draw_{r['method']}")
        row = {}
        for k, v in r.items():
            row[k] = v
            if k == "base_rate":
                row["draw"] = draw
                row["precision_minus_draw"] = None if draw is None or r["precision"] is None else r["precision"] - draw
        out.append(row)
    return out


def january_jumps(breaks: list[dict]) -> dict:
    """The December to January change of the national rate (rows of q_break, Total) at the accounting change
    (`dec_to_jan_pp`), the largest one before it (`dec_to_jan_max_before_pp`) and each one after it
    (`dec_to_jan_after`: year of the January and the change), in percentage points."""
    before = [b for b in breaks if not b["is_break"] and not b["after_break"]]
    at_break = next((b for b in breaks if b["is_break"]), None)
    after = [b for b in breaks if b["after_break"]]
    return {
        "dec_to_jan_pp": at_break["dec_to_jan_pp"] if at_break else None,
        "dec_to_jan_max_before_pp": max((b["dec_to_jan_pp"] for b in before), default=None),
        "dec_to_jan_after": [{"year": b["year"], "pp": b["dec_to_jan_pp"]} for b in after],
    }


def _compare(a, b, tol=0.005):
    """'above', 'below' or 'same' for two fractions."""
    if a is None or b is None:
        return None
    return "above" if a - b > tol else ("below" if b - a > tol else "same")


def source_published(settings: Settings) -> str | None:
    """Day the Banco Central last changed a SCR.data file this run used: the newest Last-Modified among the
    yearly zips of data/manifest.json that reach the site window, as 'YYYY-MM-DD' (UTC). None without a
    manifest (offline runs)."""
    path = settings.manifest_path
    if not path.exists():
        return None
    first = settings.first_month.strftime("%Y-%m")
    days = []
    for z in json.loads(path.read_text(encoding="utf-8")).get("zips", []):
        if z.get("last_modified") and (z.get("last_month") or "9999") >= first:
            days.append(parsedate_to_datetime(z["last_modified"]).astimezone(timezone.utc).date())
    return max(days).isoformat() if days else None


def build_facts(con, settings: Settings, ci_main: dict) -> dict:
    last = one(con, "SELECT max(month) AS m FROM fact_credit")["m"]
    nat = {r["grp"]: r for r in rows(con, "SELECT * FROM q1_national WHERE month = ?", [last])}
    curve = {r["grp"]: r for r in rows(con, """
        SELECT grp, arg_min(month, rate) AS low_month, min(rate) AS low_rate,
               arg_max(month, rate) AS high_month, max(rate) AS high_rate,
               arg_min(rate, month) AS first_rate, min(month) AS first_month
        FROM q1_national WHERE in_site_window GROUP BY grp""")}
    decomp = {r["grp"]: r for r in rows(con, "SELECT * FROM q4_summary ORDER BY ALL")}

    def state_block(g):
        """The states for one client type ('Total', 'PF', 'PJ'): counts as the map shows the changes (one
        decimal, so up + down + flat = n), the three largest rises and falls, and the state that pushed the
        most toward that client type's change. Contributions are ordered in the direction of the change, so
        the first item is always the state that pushed the most toward it (rise or fall)."""
        sts = rows(con, "SELECT * FROM q2_uf WHERE grp = ? AND big_enough ORDER BY rank_rise", [g])
        change = decomp[g]["change_pp"]
        contrib = rows(con, "SELECT * FROM q4_by_uf WHERE grp = ? ORDER BY total_effect * ? DESC, uf", [g, _sign(change)])
        lead = contrib[0] if contrib else None
        shown = [shown_direction(s["d_rate"]) for s in sts]
        return {
            "n": len(sts), "n_up": shown.count("up"), "n_down": shown.count("down"), "n_flat": shown.count("flat"),
            "n_above_range": sum(1 for s in sts if s["above_range"]),
            "top": [_state_item(s) for s in sts[:3]],
            "bottom": [_state_item(s) for s in sts[-3:]][::-1],
            "largest_contribution": None if not lead else {
                "uf": lead["uf"], "contribution_pp": lead["total_effect"],
                "direction": direction(lead["total_effect"]),
                "share_of_change": lead["total_effect"] / change if abs(change) > 1e-9 else None},
        }
    mods = {g: rows(con, """
        SELECT m.*, b.rate_effect, b.mix_effect, b.total_effect
        FROM q3_modality m JOIN q4_by_modality b ON b.grp = m.client AND b.modality_id = m.modality_id
        WHERE m.client = ? AND m.big_enough
        ORDER BY b.total_effect * ? DESC, m.modality_id""", [g, _sign(decomp[g]["change_pp"])]) for g in ("PF", "PJ")}
    sizes = {g: rows(con, """SELECT * FROM q3_size WHERE client = ? AND NOT size_unavailable AND big_enough
                             ORDER BY d_rate DESC, size_id""", [g]) for g in ("PF", "PJ")}
    unreported = {g: one(con, "SELECT * FROM q3_size WHERE client = ? AND size_unavailable", [g]) for g in ("PF", "PJ")}
    counts = one(con, "SELECT * FROM q5_counts")
    cuts = rows(con, "SELECT * FROM q5_list ORDER BY position")
    bt = {(r["bt_window"], r["method"]): r for r in rows(con, "SELECT * FROM q6_summary")}
    sgs_sum = {r["grp"]: r for r in rows(con, "SELECT * FROM sgs_national_summary")}
    breaks = rows(con, "SELECT * FROM q_break WHERE grp = 'Total' ORDER BY year")
    events = one(con, """SELECT count(*) AS n, count(*) FILTER (WHERE month > (SELECT max(month) FROM fact_credit) - INTERVAL 12 MONTH) AS n_12m,
                                max(moved) FILTER (WHERE month > (SELECT max(month) FROM fact_credit) - INTERVAL 12 MONTH) AS largest_12m
                         FROM reclass_events""")

    def nat_block(g):
        r = nat[g]
        return {
            "rate": r["rate"], "prev_rate": r["prev_rate"], "change_pp": r["d_rate"], "direction": direction(r["d_rate"]),
            "band_lo_pp": r["band_lo"], "band_hi_pp": r["band_hi"],
            "above_range": r["d_rate"] > max(r["band_hi"], 0),
            "portfolio": r["portfolio"], "delinquent": r["delinquent"],
            "rate_1590": r["rate_1590"], "change_1590_pp": r["d_1590"], "direction_1590": direction(r["d_1590"]),
            "curve_first_month": curve[g]["first_month"], "curve_first_rate": curve[g]["first_rate"],
            "curve_low_month": curve[g]["low_month"], "curve_low_rate": curve[g]["low_rate"],
            "curve_high_month": curve[g]["high_month"], "curve_high_rate": curve[g]["high_rate"],
            "curve_change_pp": r["rate"] - curve[g]["first_rate"],
            "curve_direction": direction(r["rate"] - curve[g]["first_rate"]),
        }

    def bt_block(window):
        if (window, "rule") not in bt:
            return None
        out = {}
        for method in ("rule", "baseline", "leading"):
            r = bt[(window, method)]
            out[method] = {"flagged": r["n_flagged"], "hits": r["n_hits"], "precision": r["precision"],
                           "coverage": r["coverage"], "precision_weighted": r["precision_weighted"],
                           "mean_change_after_pp": r["mean_change_after_flagged"]}
        base = bt[(window, "rule")]
        # Same-month draw of each criterion (see backtest_ci): the reference the site compares with.
        same = backtest_ci.metrics(backtest_ci.months(con, base["w_start"], base["w_end"]))
        draw = {m: _number(same[f"draw_{m}"]) for m in ("rule", "baseline", "leading")}
        out.update({
            "start": base["w_start"], "end": base["w_end"], "months": base["n_months"],
            "eligible": base["n_eligible"], "without_outcome": base["n_without_outcome"],
            "worsened": base["n_worsened"], "base_rate": base["base_rate"],
            "base_rate_weighted": base["base_rate_weighted"],
            "draw_rule": draw["rule"], "draw_baseline": draw["baseline"], "draw_leading": draw["leading"],
            "rule_vs_base": _compare(out["rule"]["precision"], base["base_rate"]),
            "baseline_vs_base": _compare(out["baseline"]["precision"], base["base_rate"]),
            "leading_vs_base": _compare(out["leading"]["precision"], base["base_rate"]),
            "rule_vs_baseline": _compare(out["rule"]["precision"], out["baseline"]["precision"]),
            "leading_vs_rule": _compare(out["leading"]["precision"], out["rule"]["precision"]),
            "rule_vs_draw": _compare(out["rule"]["precision"], draw["rule"]),
            "baseline_vs_draw": _compare(out["baseline"]["precision"], draw["baseline"]),
            "leading_vs_draw": _compare(out["leading"]["precision"], draw["leading"]),
        })
        return out

    def ci_verdict(name):
        m = ci_main.get("metrics", {}).get(name)
        if not m or m["low"] is None:
            return None
        return "above_zero" if m["low"] > 0 else ("below_zero" if m["high"] < 0 else "includes_zero")

    facts = {
        "meta": {
            "last_month": last, "prev_month": date(last.year - 1, last.month, 1),
            "first_month": settings.first_month, "site_months": settings.site_months,
            "source": "SCR.data, Banco Central do Brasil", "license": "ODbL 1.0",
            "units": "rates in percent; changes in percentage points; shares and precision as fractions from 0 to 1; amounts in reais",
            "sgs_alert_pp": settings.sgs_range_alert_pp,
            "source_published": source_published(settings),
        },
        "national": {"total": nat_block("Total"), "pf": nat_block("PF"), "pj": nat_block("PJ")},
        # The total at the top level (the old keys), individuals and businesses under pf and pj.
        "states": state_block("Total") | {"pf": state_block("PF"), "pj": state_block("PJ")},
        "modalities": {g.lower(): {"change_direction": direction(decomp[g]["change_pp"]),
                                   "top": [_modality_item(r) for r in mods[g][:3]]} for g in ("PF", "PJ")},
        "sizes": {g.lower(): {"top": [_size_item(r) for r in sizes[g][:2]],
                              "bottom": [_size_item(r) for r in sizes[g][-1:]],
                              "unreported": _size_item(unreported[g]) if unreported[g] else None,
                              "any_reclassified": any(r["reclassified"] for r in sizes[g])}
                  for g in ("PF", "PJ")},
        "decomposition": {
            g.lower(): {"change_pp": decomp[g]["change_pp"], "rate_effect_pp": decomp[g]["rate_effect"],
                        "mix_effect_pp": decomp[g]["mix_effect"],
                        "rate_share": decomp[g]["rate_effect"] / decomp[g]["change_pp"] if abs(decomp[g]["change_pp"]) > 1e-9 else None,
                        "direction": direction(decomp[g]["change_pp"]),
                        "rate_direction": direction(decomp[g]["rate_effect"]),
                        "mix_direction": direction(decomp[g]["mix_effect"])}
            for g in ("Total", "PF", "PJ")
        },
        "attention": {
            "min_portfolio": settings.min_portfolio, "band_hi_q": settings.band_hi_q, "band_lo_q": settings.band_lo_q,
            "min_band_obs": settings.min_band_obs, "max_monthly_jump": settings.max_monthly_jump,
            "cuts": counts["n_cuts"], "eligible": counts["n_eligible"], "unstable": counts["n_unstable"],
            "share_of_all": counts["n_flagged"] / counts["n_cuts"] if counts["n_cuts"] else None,
            "eligible_share_portfolio": counts["share_eligible"],
            "flagged": counts["n_flagged"], "flagged_share_portfolio": counts["share_flagged"],
            "flagged_leading": counts["n_flagged_1590"], "flagged_both": counts["n_flagged_both"],
            "flagged_portfolio": sum(r["portfolio"] for r in cuts),
            "excess_reais": sum(r["excess_reais"] for r in cuts),
            "top": [_cut_item(r) for r in cuts[:3]],
        },
        "backtest": {
            "main": (bt_block("main") or {}) | {"ci": ci_main,
                                                "rule_minus_base": ci_verdict("rule_minus_base"),
                                                "leading_minus_base": ci_verdict("leading_minus_base"),
                                                "leading_minus_rule": ci_verdict("leading_minus_rule"),
                                                "rule_minus_draw": ci_verdict("rule_minus_draw"),
                                                "baseline_minus_draw": ci_verdict("baseline_minus_draw"),
                                                "leading_minus_draw": ci_verdict("leading_minus_draw")},
            "recent_2024": bt_block("recent_2024"),
            "recent_2025": bt_block("recent_2025"),
        },
        "sgs": {g.lower(): {"mean_diff_pp": s["mean_diff"], "min_diff_pp": s["min_diff"], "max_diff_pp": s["max_diff"],
                            "range_pp": s["range_diff"], "month_min": s["month_min_diff"], "month_max": s["month_max_diff"],
                            "alert": s["alert"]} for g, s in sgs_sum.items()}
               | {"codes": {g.lower(): code for g, code in SGS_NATIONAL.items()}},
        "reclassification": {"events": events.get("n"), "events_12m": events.get("n_12m"),
                             "largest_12m_reais": events.get("largest_12m")},
        "accounting_change": {
            "month": settings.break_month,
            **january_jumps(breaks),
            # Published by the Banco Central (cited, not computed here): share of the rise in the
            # national rate associated with the new rules.
            "bcb_share_rise_h1_2025": 0.70,
            "bcb_share_rise_dec2024_dec2025": 0.51,
            "bcb_sources": [
                "https://www.bcb.gov.br/content/ri/relatorioinflacao/202509/rpm202509b6p.pdf",
                "https://www.bcb.gov.br/content/publicacoes/boletimregional/202512/br202512c3p.pdf",
            ],
        },
    }
    return facts


# Site files ---------------------------------------------------------------------------------

def _group_cell(c: dict) -> list:
    """A group cell in the column order of heatmap.json: rate, d, band_lo_pp, band_hi_pp, portfolio, big_enough, above_range."""
    return [c["rate"], c["d_rate"], c["band_lo"], c["band_hi"], c["portfolio"], c["big_enough"], c["above_range"]]


def state_extras(con, settings: Settings, base: dict | None) -> dict:
    """For each state and group (Total, PF, PJ): the rate of the base period (before the pandemic) as a
    ratio of sums, and the rank of the 12-month change among all states with a change (1 = largest rise;
    ties share a rank)."""
    out: dict[str, dict[str, dict]] = {}
    if base:
        for uf, grp, rate in con.execute("""
                SELECT uf, coalesce(client, 'Total'), 100 * sum(delinquent) / nullif(sum(portfolio), 0)
                FROM series WHERE level IN ('uf', 'uf_client') AND month BETWEEN ? AND ? GROUP BY ALL""",
                [base["start"], base["end"]]).fetchall():
            out.setdefault(uf, {}).setdefault(grp, {})["pre_pandemic_rate"] = rate
    changes: dict[str, list] = {}
    for uf, grp, d in con.execute("SELECT uf, grp, d_rate FROM q2_uf WHERE d_rate IS NOT NULL").fetchall():
        changes.setdefault(grp, []).append((uf, d))
    for grp, items in changes.items():
        for uf, d in items:
            rank = 1 + sum(1 for _, other in items if other > d)
            out.setdefault(uf, {}).setdefault(grp, {}).update({"rank_change": rank, "n_ranked": len(items)})
    return out


def site_files(con, settings: Settings, facts: dict, out: Path, G: dict | None = None) -> dict:
    """G (from export_all): the modality groups (defs, mapping, cells, decomposition rows), the base period
    and the state extras. Without G, only the keys that existed before the groups are written."""
    G = G or {}
    defs, gmap = G.get("defs") or {}, G.get("mapping") or {}
    cells = G.get("cells") or []
    extras = G.get("states") or {}
    sizes = {}
    last = one(con, "SELECT max(month) AS m FROM fact_credit")["m"]
    sizes["facts.json"] = _write_json(out / "facts.json", facts)
    sizes["labels.json"] = _write_json(out / "labels.json", labels(con, defs if G else None))

    national = {}
    for r in rows(con, "SELECT * FROM q1_national WHERE in_site_window ORDER BY grp, month"):
        national.setdefault(r["grp"], []).append(
            [r["month"], r["rate"], r["range_lo"], r["range_hi"], r["rate_1590"], r["portfolio"]])
    sizes["national.json"] = _write_json(out / "national.json", {
        "columns": ["month", "rate", "range_lo", "range_hi", "rate_1590", "portfolio"],
        "break_month": settings.break_month, "series": national})

    states = {}
    for r in rows(con, """SELECT q.*, c.total_effect FROM q2_uf q
                          LEFT JOIN q4_by_uf c ON c.uf = q.uf AND c.grp = q.grp"""):
        states.setdefault(r["uf"], {})[r["grp"]] = {
            "rate": r["rate"], "prev_rate": r["prev_rate"], "d": r["d_rate"],
            "band_lo_pp": r["band_lo"], "band_hi_pp": r["band_hi"], "above_range": r["above_range"],
            "portfolio": r["portfolio"], "share": r["share_of_national"], "rank": r["rank_rise"],
            "contribution_pp": r["total_effect"]}
        if G:
            x = extras.get(r["uf"], {}).get(r["grp"], {})
            states[r["uf"]][r["grp"]].update({"pre_pandemic_rate": x.get("pre_pandemic_rate"),
                                              "rank_change": x.get("rank_change"), "n_ranked": x.get("n_ranked")})
    state_file = {"month": last, "states": states}
    if G and G.get("base"):
        state_file["pre_pandemic"] = {"start": G["base"]["start"], "end": G["base"]["end"]}
    sizes["states.json"] = _write_json(out / "states.json", state_file)

    heat = {}
    for r in rows(con, "SELECT * FROM q3_uf_modality ORDER BY client, uf, modality_id"):
        heat.setdefault(r["client"], {}).setdefault(r["uf"], {})[r["modality_id"]] = [
            r["rate"], r["d_rate"], r["band_lo"], r["band_hi"], r["portfolio"], r["big_enough"], r["above_range"]]
    mods = rows(con, "SELECT * FROM q3_modality ORDER BY client, share_of_client DESC")
    # Heatmap columns: the four largest modalities of each client type and "other" for the rest,
    # summed as a ratio of sums per state (now and 12 months before).
    top4 = {g: [m["modality_id"] for m in mods if m["client"] == g][:4] for g in ("PF", "PJ")}
    keep = " OR ".join(f"(client = '{g}' AND modality_id IN ({', '.join(repr(x) for x in ids)}))"
                       for g, ids in top4.items() if ids) or "FALSE"
    other_sql = f"""
        WITH s AS (
            SELECT coalesce(uf, 'BR') AS uf, client, month, sum(delinquent) AS dl, sum(portfolio) AS pf
            FROM series
            WHERE level IN ('uf_client_modality', 'client_modality') AND NOT ({keep})
              AND month IN ((SELECT max(month) FROM fact_credit), (SELECT max(month) FROM fact_credit) - INTERVAL 12 MONTH)
            GROUP BY ALL)
        SELECT uf, client,
               100 * max(dl) FILTER (WHERE month = (SELECT max(month) FROM fact_credit))
                   / max(pf) FILTER (WHERE month = (SELECT max(month) FROM fact_credit)) AS rate,
               100 * max(dl) FILTER (WHERE month = (SELECT max(month) FROM fact_credit))
                   / max(pf) FILTER (WHERE month = (SELECT max(month) FROM fact_credit))
               - 100 * max(dl) FILTER (WHERE month < (SELECT max(month) FROM fact_credit))
                   / max(pf) FILTER (WHERE month < (SELECT max(month) FROM fact_credit)) AS d,
               round(max(pf) FILTER (WHERE month = (SELECT max(month) FROM fact_credit)), 2) AS portfolio,
               min(pf) >= {float(settings.min_portfolio)} AND count(*) = 2 AS big_enough
        FROM s GROUP BY uf, client ORDER BY client, uf"""
    other = {}
    for r in rows(con, other_sql):
        other.setdefault(r["client"], {})[r["uf"]] = [r["rate"], r["d"], None, None, r["portfolio"], r["big_enough"], False]
    heat_file = {
        "month": last, "columns": ["rate", "d", "band_lo_pp", "band_hi_pp", "portfolio", "big_enough", "above_range"],
        "min_portfolio": settings.min_portfolio, "cells": heat, "other": other, "top": top4,
        "modalities": {g: [m["modality_id"] for m in mods if m["client"] == g] for g in ("PF", "PJ")},
        "national": {m["client"] + "|" + m["modality_id"]: [m["rate"], m["d_rate"], precise(m["share_of_client"]), m["big_enough"]]
                     for m in mods}}
    if G:
        # The same columns by modality group: one column per group, in the order of labels.modality_groups.
        totals = group_tools.client_portfolio(con)
        group_cells: dict = {}
        group_national = {}
        for c in cells:
            if c["uf"] == "BR":
                share = c["portfolio"] / totals[c["client"]] if totals.get(c["client"]) else None
                group_national[f"{c['client']}|{c['group']}"] = [c["rate"], c["d_rate"], precise(share), c["big_enough"]]
            else:
                group_cells.setdefault(c["client"], {}).setdefault(c["uf"], {})[c["group"]] = _group_cell(c)
        heat_file |= {"groups": {client: group_tools.order(defs, client) for client in defs},
                      "group_cells": group_cells, "group_national": group_national}
    sizes["heatmap.json"] = _write_json(out / "heatmap.json", heat_file)

    sizes["decomposition.json"] = _write_json(out / "decomposition.json", {
        "month": last,
        "summary": rows(con, "SELECT * FROM q4_summary ORDER BY ALL"),
        "by_modality": rows(con, "SELECT * FROM q4_by_modality ORDER BY ALL"),
        "by_uf": rows(con, "SELECT * FROM q4_by_uf ORDER BY ALL"),
        "by_size": rows(con, "SELECT * FROM q4_by_size ORDER BY ALL"),
        "sizes": rows(con, "SELECT client, size_id, rate, prev_rate, d_rate, share_of_client, size_unavailable, big_enough, reclassified FROM q3_size ORDER BY client, size_id"),
        "modality_size": rows(con, "SELECT client, modality_id, size_id, rate, d_rate, portfolio, big_enough, reclassified FROM q3_modality_size ORDER BY client, modality_id, size_id")}
        | ({"by_group": G.get("decomposition", [])} if G else {}))

    cut_rows = rows(con, """SELECT position, uf, client, modality_id AS modality, size_id AS size, portfolio,
                                   rate, prev_rate, d_rate AS d, band_lo AS band_lo_pp, band_hi AS band_hi_pp,
                                   threshold AS threshold_pp, excess_pp, excess_reais, rate_1590, d_1590,
                                   flagged_1590 AS also_leading, reclassified
                            FROM q5_list ORDER BY position""")
    if G:
        for c in cut_rows:
            c["group"] = gmap.get((c["client"], c["modality"]))
    sizes["attention.json"] = _write_json(out / "attention.json", {
        "month": last, "rule": {k: v for k, v in facts["attention"].items() if k != "top"},
        "sensitivity": rows(con, "SELECT * FROM q5_sensitivity ORDER BY portfolio_factor, threshold_factor"), "cuts": cut_rows})

    sizes["backtest.json"] = _write_json(out / "backtest.json", {
        "summary": with_draw(rows(con, "SELECT * FROM q6_summary ORDER BY bt_window, method"), facts["backtest"]),
        "sensitivity": rows(con, "SELECT * FROM q6_sensitivity ORDER BY portfolio_factor, threshold_factor, method"),
        "by_year": rows(con, "SELECT * FROM q6_by_year ORDER BY ALL"),
        "months": rows(con, "SELECT * FROM q6_months ORDER BY ALL"),
        "ci_main": facts["backtest"]["main"]["ci"]})

    for uf in [r["uf"] for r in rows(con, "SELECT uf FROM dim_uf ORDER BY uf")]:
        series = {}
        # The whole window, so the state can be read by period like the country.
        for r in rows(con, """SELECT coalesce(client, 'Total') AS grp, month, rate, portfolio
                              FROM series_rule WHERE level IN ('uf', 'uf_client') AND uf = ?
                              ORDER BY grp, month""", [uf]):
            series.setdefault(r["grp"], []).append([r["month"], r["rate"], r["portfolio"]])
        mods_uf = rows(con, """SELECT client, modality_id AS modality, rate, d_rate AS d, band_lo AS band_lo_pp,
                                      band_hi AS band_hi_pp, portfolio, big_enough
                               FROM q3_uf_modality WHERE uf = ? ORDER BY client, portfolio DESC""", [uf])
        uf_file = {"uf": uf, "columns": ["month", "rate", "portfolio"], "series": series,
                   "modalities": mods_uf, "cuts": [c for c in cut_rows if c["uf"] == uf]}
        if G:
            # Modality groups of the state, in the order of labels.modality_groups.
            mine = {(c["client"], c["group"]): c for c in cells if c["uf"] == uf}
            uf_file["groups"] = [
                {"client": client, "group": gid, "rate": c["rate"], "d": c["d_rate"], "band_lo_pp": c["band_lo"],
                 "band_hi_pp": c["band_hi"], "portfolio": c["portfolio"], "big_enough": c["big_enough"],
                 "above_range": c["above_range"]}
                for client in defs for gid in group_tools.order(defs, client)
                if (c := mine.get((client, gid))) is not None]
            meta = {grp: {k: (states.get(uf, {}).get(grp) or {}).get(k)
                          for k in ("rate", "prev_rate", "d", "rank", "rank_change", "n_ranked", "pre_pandemic_rate")}
                    for grp in ("Total", "PF", "PJ")}
            if G.get("base"):
                meta["pre_pandemic"] = {"start": G["base"]["start"], "end": G["base"]["end"]}
            uf_file["meta"] = meta
        sizes[f"uf/{uf}.json"] = _write_json(out / "uf" / f"{uf}.json", uf_file)
    return sizes


# Power BI -----------------------------------------------------------------------------------

POWERBI_TABLES = {
    "fact_credit": """SELECT month, uf, client, modality_id, size_id, portfolio, delinquent, overdue_15_90, overdue_90
                      FROM fact_credit ORDER BY month, uf, client, modality_id, size_id""",
    "dim_date": "SELECT * FROM dim_date ORDER BY month",
    "dim_uf": "SELECT uf, name, region_id, region_pt, grid_x, grid_y FROM dim_uf ORDER BY uf",
    "dim_client": "SELECT client, sort, label_pt, short_pt FROM dim_client ORDER BY sort",
    "dim_modality": "SELECT modality_id, sort, label_pt, short_pt FROM dim_modality ORDER BY sort",
    "dim_size": "SELECT size_id, client, sort, unavailable, label_pt, short_pt FROM dim_size ORDER BY client, sort",
    "attention_list": """SELECT position, month, uf, client, modality_id, size_id, portfolio, rate, prev_rate,
                                d_rate, band_lo, band_hi, threshold, excess_pp, excess_reais
                         FROM q5_list ORDER BY position""",
    "backtest_summary": "SELECT * FROM q6_summary ORDER BY bt_window, method",
}


# Context tables: periods, events and the monthly macro series, and the modality groups of the site.
# They are built in temporary tables of the connection from data/periods.csv, data/events.csv and
# groups.py, then written by the same COPY as the tables above.
# * dim_month_period gives the period of each month of dim_date (one row per month), so dim_period
#   filters dim_date and the facts through it.
# * dim_modality_group has one key column, client_modality ("PF|emprestimos"), for a relationship
#   with the same column added to fact_credit in Power BI (see project_docs/data_dictionary.md).
POWERBI_CONTEXT_TABLES = {
    "dim_period": "SELECT * FROM pbi_dim_period ORDER BY sort",
    "dim_month_period": """SELECT d.month, p.period_id, p.sort AS period_sort
                           FROM dim_date d JOIN pbi_dim_period p ON d.month BETWEEN p.start_month AND p.end_month
                           ORDER BY d.month""",
    "dim_event": "SELECT * FROM pbi_dim_event ORDER BY start_date, event_id",
    "fact_macro": "SELECT * FROM pbi_fact_macro ORDER BY month",
    "dim_modality_group": "SELECT * FROM pbi_dim_modality_group ORDER BY client, group_sort, modality_id",
}


def _month_of(text: str | None):
    return date.fromisoformat(text[:10]) if text else None


def _insert(con, table: str, values: list[tuple]) -> None:
    if values:
        con.executemany(f"INSERT INTO {table} VALUES ({', '.join('?' * len(values[0]))})", values)


def powerbi_context(con, settings: Settings, periods: list[dict], events: list[dict], defs: dict) -> None:
    """Temporary tables behind POWERBI_CONTEXT_TABLES. Labels in Portuguese, like the other dimensions."""
    con.execute("""CREATE OR REPLACE TEMP TABLE pbi_dim_period (
        period_id VARCHAR, sort INTEGER, start_month DATE, end_month DATE, is_open BOOLEAN,
        label_pt VARCHAR, short_pt VARCHAR, short_unique_pt VARCHAR, starts_with_event VARCHAR)""")
    # short_pt repeats (two "Juros ↑", two "Juros ↓"), and a Power BI axis merges equal labels;
    # short_unique_pt adds the start year to the repeated ones ("Juros ↑ 2021", "Juros ↑ 2024").
    repeated = {p["short_pt"] for p in periods if sum(q["short_pt"] == p["short_pt"] for q in periods) > 1}
    _insert(con, "pbi_dim_period", [
        (p["id"], i + 1, p["start"], p["end"], p["open"], p["label_pt"], p["short_pt"],
         f"{p['short_pt']} {p['start'].year}" if p["short_pt"] in repeated else p["short_pt"], p["starts_with_event"])
        for i, p in enumerate(periods)])
    con.execute("""CREATE OR REPLACE TEMP TABLE pbi_dim_event (
        event_id VARCHAR, start_date DATE, end_date DATE, start_month DATE, type VARCHAR, label_pt VARCHAR,
        detail_pt VARCHAR, affects VARCHAR, importance INTEGER, highlight BOOLEAN, source_url VARCHAR)""")
    _insert(con, "pbi_dim_event", [
        (e["event_id"], _month_of(e["start_date"]), _month_of(e.get("end_date")),
         _month_of(e["start_date"]).replace(day=1), e["type"], e["label_pt"], e["detail_pt"], e["affects"],
         e["importance"], e["highlight"], e["source_url"]) for e in events])
    con.execute("""CREATE OR REPLACE TEMP TABLE pbi_fact_macro AS
        SELECT month,
               max(value) FILTER (WHERE series = 'selic') AS selic,
               max(value) FILTER (WHERE series = 'unemployment') AS unemployment
        FROM macro_series
        WHERE month BETWEEN ? AND (SELECT max(month) FROM fact_credit)
        GROUP BY month""", [settings.macro_start])
    con.execute("""CREATE OR REPLACE TEMP TABLE pbi_dim_modality_group (
        client_modality VARCHAR, client VARCHAR, modality_id VARCHAR, group_id VARCHAR, group_sort INTEGER,
        group_label_pt VARCHAR, group_short_pt VARCHAR)""")
    _insert(con, "pbi_dim_modality_group", [
        (f"{client}|{m}", client, m, g["id"], g["sort"], g["label_pt"], g["short_pt"])
        for client, groups in defs.items() for g in groups for m in g["members"]])


def powerbi_files(con, out: Path, context_tables: bool = False) -> dict:
    """Write the Parquet tables; with context_tables, also those of POWERBI_CONTEXT_TABLES (see powerbi_context)."""
    out.mkdir(parents=True, exist_ok=True)
    sizes = {}
    tables = POWERBI_TABLES | (POWERBI_CONTEXT_TABLES if context_tables else {})
    for name, sql in tables.items():
        path = out / f"{name}.parquet"
        con.execute(f"COPY ({sql}) TO '{path}' (FORMAT parquet, COMPRESSION snappy)")
        sizes[f"{name}.parquet"] = path.stat().st_size
    return sizes


def _swap(new: Path, target: Path) -> None:
    old = target.with_name(target.name + ".old")
    if old.exists():
        shutil.rmtree(old)
    if target.exists():
        target.rename(old)
    target.parent.mkdir(parents=True, exist_ok=True)
    new.rename(target)
    if old.exists():
        shutil.rmtree(old)


DATA_NOTICE = """Over90 derived data

Contains information from SCR.data, published by the Banco Central do Brasil under the
Open Database License (ODbL) 1.0: https://dadosabertos.bcb.gov.br/dataset/scr_data

The files in this folder are a derived database built from SCR.data. They are made available
under the same license, the Open Database License (ODbL) 1.0:
https://opendatacommons.org/licenses/odbl/1-0/

The code that builds them, under the MIT license, is in the same repository, so the
derived database can be rebuilt from the source.
"""


def write_notice(folder: Path) -> Path:
    path = folder / "LICENSE.txt"
    path.write_text(DATA_NOTICE, encoding="utf-8")
    return path


def group_decomposition(defs: dict, cells: list[dict], contrib: dict, shares: dict) -> list[dict]:
    """decomposition.json by_group: effects, rates and share of each group, per client type, in group order."""
    national = {(c["client"], c["group"]): c for c in cells if c["uf"] == "BR"}
    out = []
    for client, groups in defs.items():
        for g in groups:
            c = national.get((client, g["id"]), {})
            e = contrib.get((client, g["id"]), {})
            out.append({"grp": client, "group": g["id"], "sort": g["sort"],
                        "rate_effect": e.get("rate_effect"), "mix_effect": e.get("mix_effect"), "total_effect": e.get("total_effect"),
                        "rate": c.get("rate"), "prev_rate": c.get("prev_rate"), "d_rate": c.get("d_rate"),
                        "portfolio": c.get("portfolio"), "share": shares.get(client.lower(), {}).get("share", {}).get(g["id"])})
    return out


def group_facts_into(facts: dict, defs: dict, cells: list[dict], contrib: dict, settings: Settings) -> None:
    """New keys by modality group in facts.modalities and facts.heatmap (the old keys keep their meaning)."""
    national = {(c["client"], c["group"]): c for c in cells if c["uf"] == "BR"}
    rest = settings.modality_rest_id
    for client, groups in defs.items():
        key = client.lower()
        sign = 1 if (facts["national"][key]["change_pp"] or 0) >= 0 else -1
        share = facts["modality_groups"][key]["share"]
        items = []
        for g in groups:
            c = national.get((client, g["id"]), {})
            e = contrib.get((client, g["id"]), {})
            items.append({"group": g["id"], "rate": c.get("rate"), "prev_rate": c.get("prev_rate"), "change_pp": c.get("d_rate"),
                          "direction": direction(c.get("d_rate")), "share": share.get(g["id"]),
                          "contribution_pp": e.get("total_effect"), "contribution_direction": direction(e.get("total_effect")),
                          "rate_effect_pp": e.get("rate_effect"), "mix_effect_pp": e.get("mix_effect"),
                          "above_range": c.get("above_range"), "big_enough": c.get("big_enough")})
        ranked = [x["group"] for x in sorted(items, key=lambda x: -sign * (x["contribution_pp"] or 0))]
        block = facts["modalities"].setdefault(key, {})
        # Counts of rises and falls read the changes as the screens show them, with one decimal
        # (shown_direction): a change shown as 0,0 is counted in n_*_flat, never as a rise or a fall,
        # and up + down + flat = n.
        shown = [shown_direction(x["change_pp"]) for x in items]
        block.update({
            "groups": items,
            "groups_by_contribution": ranked,
            "groups_by_contribution_named": [g for g in ranked if g != rest],
            "n_groups": len(items),
            "n_groups_up": shown.count("up"),
            "n_groups_down": shown.count("down"),
            "n_groups_flat": shown.count("flat"),
        })
        by_group = {}
        for g in groups:
            mine = [c for c in cells if c["client"] == client and c["group"] == g["id"] and c["uf"] != "BR"]
            big = [shown_direction(c["d_rate"]) for c in mine if c["big_enough"] and c["d_rate"] is not None]
            known = [shown_direction(c["d_rate"]) for c in mine if c["d_rate"] is not None]
            # n_* use the big-enough rule of the heat map; n_*_all count every state with a change.
            by_group[g["id"]] = {"n_states": len(big), "n_up": big.count("up"), "n_down": big.count("down"),
                                 "n_flat": big.count("flat"),
                                 "n_states_all": len(known), "n_up_all": known.count("up"),
                                 "n_down_all": known.count("down"), "n_flat_all": known.count("flat")}
        named = [g for g in ranked if g != rest]
        facts["heatmap"].setdefault(key, {}).update({"lead_group": named[0] if named else None, "by_group": by_group})


def export_all(con, settings: Settings) -> dict:
    ci = backtest_ci.from_db(con, settings.bt_start, settings.bt_end)
    facts = build_facts(con, settings, ci)
    last = con.execute("SELECT max(month) FROM fact_credit").fetchone()[0]
    periods = period_tools.load_periods(settings, last)
    problems = period_tools.check_periods(periods, settings.first_month, last)
    if problems:
        raise ValueError("data/periods.csv: " + "; ".join(problems))
    pandemic = next((p for p in periods if p["id"] == "pandemic"), None)
    # The base of the index and of the states' rate before the pandemic, by id (never by position).
    base = next((p for p in periods if p["id"] == settings.base_period_id), None)
    if base is None:
        raise ValueError(f"data/periods.csv: no period with id {settings.base_period_id!r}, the base of the index")
    assoc = context.associations(con, settings, pandemic)
    # Correlations and p-values are shown with two decimals: 8 decimals so they are rounded once.
    assoc = precise(assoc)
    facts["associations"] = context.summary(assoc)
    events = period_tools.load_events(settings)
    groups = period_tools.modality_groups(con)
    p_rates = period_tools.period_rates(con, periods, groups)
    p_index = period_tools.index_series(con, base, groups)
    p_history = period_tools.list_history(con, settings.min_band_obs, settings.break_month)
    p_backtest = period_tools.backtest_by_period(con, periods, settings.bt_start, settings.bt_end)
    facts["periods"] = period_tools.build_facts(periods, p_rates, p_index, p_history, p_backtest, last)
    for grp, rec in period_tools.record_since(con).items():
        facts["national"][grp]["record"] = rec
    facts["heatmap"] = {}
    share_rank = con.execute("""SELECT client, modality_id FROM q3_modality ORDER BY client, share_of_client DESC""").fetchall()
    for client in ("PF", "PJ"):
        columns = [m for c, m in share_rank if c == client][:4]
        contrib = {r[0]: r[1] for r in con.execute(
            "SELECT modality_id, total_effect FROM q4_by_modality WHERE grp = ?", [client]).fetchall()}
        sign = 1 if facts["national"][client.lower()]["change_pp"] >= 0 else -1
        ranked = sorted(columns, key=lambda m: -sign * (contrib.get(m) or 0))
        top = ranked[0] if ranked else None
        if not top:
            continue
        n_big, n_up, n_down = con.execute(f"""
            SELECT count(*) FILTER (WHERE big_enough), count(*) FILTER (WHERE big_enough AND d_rate > 0),
                   count(*) FILTER (WHERE big_enough AND d_rate < 0)
            FROM q3_uf_modality WHERE client = '{client}' AND modality_id = '{top}'""").fetchone()
        facts["heatmap"][client.lower()] = {"modality": top, "n_states": n_big, "n_up": n_up, "n_down": n_down}

    # Modality groups: one definition for every breakdown by modality (new keys; see groups.py).
    defs = group_tools.define(con, settings)
    gmap = group_tools.mapping(defs)
    cells = group_tools.latest_cells(con, settings, gmap)
    g_contrib = group_tools.contributions(con, gmap)
    facts["modality_groups"] = {"month": last, **group_tools.shares(con, settings, defs, cells)}
    G = {"defs": defs, "mapping": gmap, "cells": cells, "base": base,
         "states": state_extras(con, settings, base),
         "decomposition": group_decomposition(defs, cells, g_contrib, facts["modality_groups"])}
    group_facts_into(facts, defs, cells, g_contrib, settings)
    g_rates = period_tools.period_rates(con, periods, gmap)
    g_index = period_tools.index_series(con, base, gmap)
    facts["periods"] |= period_tools.group_facts(g_rates, g_index, periods, last,
                                                 {c: group_tools.order(defs, c) for c in defs}, settings.modality_rest_id,
                                                 base_id=base["id"])
    for grp, item in period_tools.pre_rule_max(con, settings.break_month).items():
        facts["national"][grp]["pre_rule_max"] = item
    for grp, item in period_tools.record_1590(con).items():
        facts["national"][grp]["record_1590"] = item
    # Fractions shown in points with one decimal keep 8 decimals (see the module docstring).
    facts["backtest"] = precise(facts["backtest"])
    facts["periods"]["backtest_by_period"] = precise(facts["periods"]["backtest_by_period"])

    staging = settings.interim_dir / "export_staging"
    if staging.exists():
        shutil.rmtree(staging)
    site = site_files(con, settings, facts, staging / "site_data", G)
    site["history.json"] = _write_json(staging / "site_data" / "history.json", context.history(con, settings))
    site["lags.json"] = _write_json(staging / "site_data" / "lags.json", assoc)
    site["periods.json"] = _write_json(staging / "site_data" / "periods.json", {
        "periods": [{k: p[k] for k in ("id", "start", "end", "open", "label_pt", "label_en", "short_pt", "short_en", "starts_with_event")}
                    for p in periods],
        "events": events,
        "groups": {f"{c}|{m}": g for (c, m), g in sorted(groups.items())},
        "rates": [[r["client"], r["group"], r["period"], r["rate"], r["rate_1590"], r["months"]] for r in p_rates],
        "index": [[r["client"], r["group"], r["month"], r["index"], r["rate"]] for r in p_index],
        "watch_list": [[h["month"], h["eligible"], h["flagged"], precise(h["share"]), h["cross_rule"]] for h in p_history],
        "backtest": facts["periods"]["backtest_by_period"],
        # The same rows by modality group (labels.modality_groups): client, group ('' for the client
        # type as a whole), period or month, and the values.
        "group_rates": [[r["client"], r["group"], r["period"], r["rate"], r["rate_1590"], r["months"]] for r in g_rates],
        "group_index": [[r["client"], r["group"], r["month"], r["index"], r["rate"]] for r in g_index],
    })
    powerbi_context(con, settings, periods, events, defs)
    pbi = powerbi_files(con, staging / "powerbi_data", context_tables=True)
    write_notice(staging / "site_data")
    write_notice(staging / "powerbi_data")
    _swap(staging / "site_data", settings.site_data_dir)
    _swap(staging / "powerbi_data", settings.powerbi_data_dir)
    shutil.rmtree(staging, ignore_errors=True)
    return {"site": site, "powerbi": pbi, "facts": facts}
