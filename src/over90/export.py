"""Export the site JSON files, facts.json and the Power BI Parquet tables.

Every number the site or the READMEs quote in text is in site/data/facts.json, with a
direction field ("up", "down" or "flat") wherever a sentence needs a rise and a fall version.
Charts read the other JSON files.

Units: rates in percent; changes in percentage points (keys ending in _pp or named d);
shares, precision, coverage and base rates as fractions from 0 to 1; amounts in reais.
Level ranges are range_lo / range_hi (percent); change ranges are band_lo_pp / band_hi_pp.

Files are written to a temporary folder first and moved into place only when the whole export
succeeded, so a failure never leaves a mix of old and new files.
"""

from __future__ import annotations

import json
import math
import shutil
from datetime import date
from pathlib import Path

from . import backtest_ci, context
from . import periods as period_tools
from .config import Settings


def _clean(value, digits=4):
    if isinstance(value, bool) or value is None or isinstance(value, (int, str)):
        return value
    if isinstance(value, float):
        if math.isnan(value) or math.isinf(value):
            return None
        return round(value, digits)
    if isinstance(value, date):
        return value.strftime("%Y-%m")
    if isinstance(value, dict):
        return {k: _clean(v, digits) for k, v in value.items()}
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


def _sign(x) -> int:
    return 1 if (x or 0) >= 0 else -1


def labels(con) -> dict:
    return {
        "client": {r["client"]: r for r in rows(con, "SELECT client, sort, label_pt, label_en, short_pt, short_en FROM dim_client")},
        "modality": {r["modality_id"]: r for r in rows(con, "SELECT modality_id, sort, label_pt, label_en, short_pt, short_en FROM dim_modality ORDER BY sort")},
        "size": {r["size_id"]: r for r in rows(con, "SELECT size_id, client, sort, unavailable, label_pt, label_en, short_pt, short_en FROM dim_size ORDER BY client, sort")},
        "uf": {r["uf"]: r for r in rows(con, "SELECT uf, name, region_id, region_pt, region_en, grid_x, grid_y FROM dim_uf ORDER BY uf")},
    }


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


def _compare(a, b, tol=0.005):
    """'above', 'below' or 'same' for two fractions."""
    if a is None or b is None:
        return None
    return "above" if a - b > tol else ("below" if b - a > tol else "same")


def build_facts(con, settings: Settings, ci_main: dict) -> dict:
    last = one(con, "SELECT max(month) AS m FROM fact_credit")["m"]
    nat = {r["grp"]: r for r in rows(con, "SELECT * FROM q1_national WHERE month = ?", [last])}
    curve = {r["grp"]: r for r in rows(con, """
        SELECT grp, arg_min(month, rate) AS low_month, min(rate) AS low_rate,
               arg_max(month, rate) AS high_month, max(rate) AS high_rate,
               arg_min(rate, month) AS first_rate, min(month) AS first_month
        FROM q1_national WHERE in_site_window GROUP BY grp""")}
    decomp = {r["grp"]: r for r in rows(con, "SELECT * FROM q4_summary")}
    total_change = decomp["Total"]["change_pp"]

    states = rows(con, "SELECT * FROM q2_uf WHERE grp = 'Total' AND big_enough ORDER BY rank_rise")
    # Contributions are ordered in the direction of the national change, so the first item is
    # always the state that pushed the most toward it (rise or fall).
    contrib_uf = rows(con, "SELECT * FROM q4_by_uf WHERE grp = 'Total' ORDER BY total_effect * ? DESC, uf",
                      [_sign(total_change)])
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
        out.update({
            "start": base["w_start"], "end": base["w_end"], "months": base["n_months"],
            "eligible": base["n_eligible"], "without_outcome": base["n_without_outcome"],
            "worsened": base["n_worsened"], "base_rate": base["base_rate"],
            "base_rate_weighted": base["base_rate_weighted"],
            "rule_vs_base": _compare(out["rule"]["precision"], base["base_rate"]),
            "baseline_vs_base": _compare(out["baseline"]["precision"], base["base_rate"]),
            "leading_vs_base": _compare(out["leading"]["precision"], base["base_rate"]),
            "rule_vs_baseline": _compare(out["rule"]["precision"], out["baseline"]["precision"]),
            "leading_vs_rule": _compare(out["leading"]["precision"], out["rule"]["precision"]),
        })
        return out

    def ci_verdict(name):
        m = ci_main.get("metrics", {}).get(name)
        if not m or m["low"] is None:
            return None
        return "above_zero" if m["low"] > 0 else ("below_zero" if m["high"] < 0 else "includes_zero")

    top_uf = contrib_uf[0] if contrib_uf else None
    before = [b for b in breaks if not b["is_break"] and not b["after_break"]]
    at_break = next((b for b in breaks if b["is_break"]), None)
    after = [b for b in breaks if b["after_break"]]

    facts = {
        "meta": {
            "last_month": last, "prev_month": date(last.year - 1, last.month, 1),
            "first_month": settings.first_month, "site_months": settings.site_months,
            "source": "SCR.data, Banco Central do Brasil", "license": "ODbL 1.0",
            "units": "rates in percent; changes in percentage points; shares and precision as fractions from 0 to 1; amounts in reais",
            "sgs_alert_pp": settings.sgs_range_alert_pp,
        },
        "national": {"total": nat_block("Total"), "pf": nat_block("PF"), "pj": nat_block("PJ")},
        "states": {
            "n": len(states),
            "n_up": sum(1 for s in states if direction(s["d_rate"]) == "up"),
            "n_down": sum(1 for s in states if direction(s["d_rate"]) == "down"),
            "n_above_range": sum(1 for s in states if s["above_range"]),
            "top": [_state_item(s) for s in states[:3]],
            "bottom": [_state_item(s) for s in states[-3:]][::-1],
            "largest_contribution": None if not top_uf else {
                "uf": top_uf["uf"], "contribution_pp": top_uf["total_effect"],
                "direction": direction(top_uf["total_effect"]),
                "share_of_change": top_uf["total_effect"] / total_change if abs(total_change) > 1e-9 else None},
        },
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
                                                "leading_minus_rule": ci_verdict("leading_minus_rule")},
            "recent_2024": bt_block("recent_2024"),
            "recent_2025": bt_block("recent_2025"),
        },
        "sgs": {g.lower(): {"mean_diff_pp": s["mean_diff"], "min_diff_pp": s["min_diff"], "max_diff_pp": s["max_diff"],
                            "range_pp": s["range_diff"], "month_min": s["month_min_diff"], "month_max": s["month_max_diff"],
                            "alert": s["alert"]} for g, s in sgs_sum.items()},
        "reclassification": {"events": events.get("n"), "events_12m": events.get("n_12m"),
                             "largest_12m_reais": events.get("largest_12m")},
        "accounting_change": {
            "month": settings.break_month,
            "dec_to_jan_pp": at_break["dec_to_jan_pp"] if at_break else None,
            "dec_to_jan_max_before_pp": max((b["dec_to_jan_pp"] for b in before), default=None),
            "dec_to_jan_after": [{"year": b["year"], "pp": b["dec_to_jan_pp"]} for b in after],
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

def site_files(con, settings: Settings, facts: dict, out: Path) -> dict:
    sizes = {}
    last = one(con, "SELECT max(month) AS m FROM fact_credit")["m"]
    sizes["facts.json"] = _write_json(out / "facts.json", facts)
    sizes["labels.json"] = _write_json(out / "labels.json", labels(con))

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
    sizes["states.json"] = _write_json(out / "states.json", {"month": last, "states": states})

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
               max(pf) FILTER (WHERE month = (SELECT max(month) FROM fact_credit)) AS portfolio,
               min(pf) >= {float(settings.min_portfolio)} AND count(*) = 2 AS big_enough
        FROM s GROUP BY uf, client"""
    other = {}
    for r in rows(con, other_sql):
        other.setdefault(r["client"], {})[r["uf"]] = [r["rate"], r["d"], None, None, r["portfolio"], r["big_enough"], False]
    sizes["heatmap.json"] = _write_json(out / "heatmap.json", {
        "month": last, "columns": ["rate", "d", "band_lo_pp", "band_hi_pp", "portfolio", "big_enough", "above_range"],
        "min_portfolio": settings.min_portfolio, "cells": heat, "other": other, "top": top4,
        "modalities": {g: [m["modality_id"] for m in mods if m["client"] == g] for g in ("PF", "PJ")},
        "national": {m["client"] + "|" + m["modality_id"]: [m["rate"], m["d_rate"], m["share_of_client"], m["big_enough"]] for m in mods}})

    sizes["decomposition.json"] = _write_json(out / "decomposition.json", {
        "month": last,
        "summary": rows(con, "SELECT * FROM q4_summary"),
        "by_modality": rows(con, "SELECT * FROM q4_by_modality"),
        "by_uf": rows(con, "SELECT * FROM q4_by_uf"),
        "by_size": rows(con, "SELECT * FROM q4_by_size"),
        "sizes": rows(con, "SELECT client, size_id, rate, prev_rate, d_rate, share_of_client, size_unavailable, big_enough, reclassified FROM q3_size"),
        "modality_size": rows(con, "SELECT client, modality_id, size_id, rate, d_rate, portfolio, big_enough, reclassified FROM q3_modality_size")})

    cut_rows = rows(con, """SELECT position, uf, client, modality_id AS modality, size_id AS size, portfolio,
                                   rate, prev_rate, d_rate AS d, band_lo AS band_lo_pp, band_hi AS band_hi_pp,
                                   threshold AS threshold_pp, excess_pp, excess_reais, rate_1590, d_1590,
                                   flagged_1590 AS also_leading, reclassified
                            FROM q5_list ORDER BY position""")
    sizes["attention.json"] = _write_json(out / "attention.json", {
        "month": last, "rule": {k: v for k, v in facts["attention"].items() if k != "top"},
        "sensitivity": rows(con, "SELECT * FROM q5_sensitivity"), "cuts": cut_rows})

    sizes["backtest.json"] = _write_json(out / "backtest.json", {
        "summary": rows(con, "SELECT * FROM q6_summary ORDER BY bt_window, method"),
        "sensitivity": rows(con, "SELECT * FROM q6_sensitivity"),
        "by_year": rows(con, "SELECT * FROM q6_by_year"),
        "months": rows(con, "SELECT * FROM q6_months"),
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
        sizes[f"uf/{uf}.json"] = _write_json(out / "uf" / f"{uf}.json", {
            "uf": uf, "columns": ["month", "rate", "portfolio"], "series": series,
            "modalities": mods_uf, "cuts": [c for c in cut_rows if c["uf"] == uf]})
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


def powerbi_files(con, out: Path) -> dict:
    out.mkdir(parents=True, exist_ok=True)
    sizes = {}
    for name, sql in POWERBI_TABLES.items():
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


def export_all(con, settings: Settings) -> dict:
    ci = backtest_ci.from_db(con, settings.bt_start, settings.bt_end)
    facts = build_facts(con, settings, ci)
    last = con.execute("SELECT max(month) FROM fact_credit").fetchone()[0]
    periods = period_tools.load_periods(settings, last)
    problems = period_tools.check_periods(periods, settings.first_month, last)
    if problems:
        raise ValueError("data/periods.csv: " + "; ".join(problems))
    pandemic = next((p for p in periods if p["id"] == "pandemic"), None)
    assoc = context.associations(con, settings, pandemic)
    facts["associations"] = context.summary(assoc)
    events = period_tools.load_events(settings)
    groups = period_tools.modality_groups(con)
    p_rates = period_tools.period_rates(con, periods, groups)
    p_index = period_tools.index_series(con, periods[0], groups)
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
    staging = settings.interim_dir / "export_staging"
    if staging.exists():
        shutil.rmtree(staging)
    site = site_files(con, settings, facts, staging / "site_data")
    site["history.json"] = _write_json(staging / "site_data" / "history.json", context.history(con, settings))
    site["lags.json"] = _write_json(staging / "site_data" / "lags.json", assoc)
    site["periods.json"] = _write_json(staging / "site_data" / "periods.json", {
        "periods": [{k: p[k] for k in ("id", "start", "end", "open", "label_pt", "label_en", "short_pt", "short_en", "starts_with_event")}
                    for p in periods],
        "events": events,
        "groups": {f"{c}|{m}": g for (c, m), g in groups.items()},
        "rates": [[r["client"], r["group"], r["period"], r["rate"], r["rate_1590"], r["months"]] for r in p_rates],
        "index": [[r["client"], r["group"], r["month"], r["index"], r["rate"]] for r in p_index],
        "watch_list": [[h["month"], h["eligible"], h["flagged"], h["share"], h["cross_rule"]] for h in p_history],
        "backtest": facts["periods"]["backtest_by_period"],
    })
    pbi = powerbi_files(con, staging / "powerbi_data")
    write_notice(staging / "site_data")
    write_notice(staging / "powerbi_data")
    _swap(staging / "site_data", settings.site_data_dir)
    _swap(staging / "powerbi_data", settings.powerbi_data_dir)
    shutil.rmtree(staging, ignore_errors=True)
    return {"site": site, "powerbi": pbi, "facts": facts}
