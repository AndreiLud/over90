"""Render the documents that cite numbers (both READMEs and the credit memo) from facts.json.

Like the site pages, every number and every word that depends on the direction of a change is
filled in here, so the documents stay true after each monthly update. The names the documents share
with the site (chapter questions, detail buttons, the three criteria of the backtest and their
verdicts, the names of the credit groups) are read from the site's locale files, so a document never
calls a thing by another name than the page does. A test renders the documents again and compares
them with the committed files.
"""

from __future__ import annotations

import json
from pathlib import Path

from jinja2 import Environment, FileSystemLoader, StrictUndefined

from . import render
from .config import Settings
from .screens import lista as lista_screen

DOCS = {
    "README.md.j2": ("README.md", "en"),
    "README.pt-BR.md.j2": ("README.pt-BR.md", "pt"),
    "credit_memo.md.j2": ("project_docs/credit_memo.md", "en"),
}

WORDS = {
    "en": {"up": "up", "down": "down", "flat": "unchanged",
           "rose": {"up": "rose", "down": "fell", "flat": "held steady"},
           "range": {"above": "above its normal range", "below": "below its normal range",
                     "within": "within its normal range"},
           "range_pl": {"above": "above their normal range", "below": "below their normal range",
                        "within": "within their normal range"},
           "and": "and", "to": "to"},
    "pt": {"up": "alta", "down": "queda", "flat": "estabilidade",
           "rose": {"up": "subiu", "down": "caiu", "flat": "ficou estável"},
           "range": {"above": "acima da faixa normal", "below": "abaixo da faixa normal",
                     "within": "dentro da faixa normal"},
           "range_pl": {"above": "acima da faixa normal", "below": "abaixo da faixa normal",
                        "within": "dentro da faixa normal"},
           "and": "e", "to": "a"},
}

# Verdict of the 90% interval of a difference (facts.backtest.main.*_minus_draw) to the words of the
# test chapter (teste.json verdict).
VERDICT = {"above_zero": "above", "includes_zero": "tie", "below_zero": "below"}
CRITERIA = ("leading", "rule", "baseline")


def range_position(block: dict, change_key: str = "change_pp") -> str:
    change = block[change_key]
    if change > block["band_hi_pp"]:
        return "above"
    if change < block["band_lo_pp"]:
        return "below"
    return "within"


def load_all(settings: Settings) -> dict:
    data = settings.site_data_dir
    read = lambda name: json.loads((data / name).read_text(encoding="utf-8"))  # noqa: E731
    manifest = json.loads(settings.manifest_path.read_text(encoding="utf-8")) if settings.manifest_path.exists() else {}
    return {"facts": read("facts.json"), "labels": read("labels.json"), "manifest": manifest}


def context(D: dict, lang: str) -> dict:
    f, labels = D["facts"], D["labels"]
    W = WORDS[lang]
    L = render.load_locale(Path(__file__).resolve().parents[2], lang)
    na = "n/d" if lang == "pt" else "n/a"
    pct = lambda v, d=1: na if v is None else render.pct(v, d, lang)  # noqa: E731
    pp = lambda v, d=1: na if v is None else render.pp(v, d, lang)  # noqa: E731
    frac = lambda v, d=1: na if v is None else render.frac(v, d, lang)  # noqa: E731
    hundred = lambda v: None if v is None else 100 * v  # noqa: E731
    per100 = lambda v: na if v is None else render.num(100 * v, 1, lang)  # noqa: E731
    num = lambda v, d=0: render.num(v, d, lang)  # noqa: E731
    money = lambda v: render.money(v, lang)  # noqa: E731
    month = lambda key: render.month_long(key, lang, L)  # noqa: E731
    short = lambda key: render.month_short(key, lang, L)  # noqa: E731
    uf_name = lambda uf: labels["uf"][uf]["name"]  # noqa: E731

    T, PF, PJ = (f["national"][k] for k in ("total", "pf", "pj"))
    st = f["states"]
    dec = f["decomposition"]["total"]
    att = f["attention"]
    bt = f["backtest"]["main"]
    ci = bt["ci"]["metrics"]
    lc = st["largest_contribution"]
    acc = f["accounting_change"]
    sgs = f["sgs"]
    lag_boot = f["associations"]["bootstrap"]
    teste = L["teste"]

    def interval(key):
        m = ci[key]
        return f"{frac(m['low'])} {W['to']} {frac(m['high'])}"

    def span(lo, hi, d=1):
        """A range of changes with one unit word: "−13,2 a +10,5 pontos" / "−2.0 to +1.3 points"."""
        word = render.point_word(max(abs(lo), abs(hi)), d, lang)
        return f"{render.signed(lo, d, lang)} {W['to']} {render.signed(hi, d, lang)} {word}"

    def signed_interval(key):
        m = ci[key]
        return na if m["low"] is None else span(hundred(m["low"]), hundred(m["high"]))

    def comes(v, d=1):
        """Verb after an amount of points: "1,0 ponto vem" / "2,0 pontos vêm" (English: "comes")."""
        if lang != "pt":
            return "comes"
        return "vem" if render.point_word(v, d, lang) == render.POINT_WORDS["pt"][0] else "vêm"

    def segment(c):
        # The same words as the cards and the full list of chapter 8 (screens/lista.py): the state, then the
        # site's type of credit ("Other (export financing)" for a member of the rest group) and the band.
        names = lista_screen._group(c, D, lang, L["lista"])
        return {
            "name": f"{names['state']}, {render.lc_first(names['credit'])}",
            "uf": uf_name(c["uf"]),
            "rate": pct(c["rate"]), "prev_rate": pct(c["prev_rate"]), "change": pp(c["change_pp"]),
            "band": span(c["band_lo_pp"], c["band_hi_pp"]),
            "portfolio": money(c["portfolio"]), "excess": money(c["excess_reais"]),
            "exit_rate": pct(c["exit_rate"]), "leading": c["also_leading"], "reclassified": c["reclassified"],
        }

    def criterion(key):
        """One row of the backtest as the test chapter shows it: name, hits in every 100 flagged, the
        criterion's same-month draw, the difference with its 90% interval and the verdict."""
        verdict = bt.get(f"{key}_minus_draw")
        return {
            "key": key, "name": teste["names"][key], "name_lc": teste["names_lc"][key],
            "precision": per100(bt[key]["precision"]), "precision_pct": frac(bt[key]["precision"]),
            "precision_ci": interval(f"precision_{key}"),
            "draw": per100(bt[f"draw_{key}"]), "draw_pct": frac(bt[f"draw_{key}"]),
            "diff": pp(hundred(ci[f"{key}_minus_draw"]["estimate"])), "diff_ci": signed_interval(f"{key}_minus_draw"),
            "verdict": teste["verdict"][VERDICT[verdict]] if verdict in VERDICT else na,
        }

    criteria = sorted((criterion(k) for k in CRITERIA),
                      key=lambda c: -1 if bt[c["key"]]["precision"] is None else -bt[c["key"]]["precision"])

    # The check against the official SGS series, with one decimal as on the method chapter.
    group_name = {"total": L["common"]["series_total"], "pf": L["common"]["pf"].lower(), "pj": L["common"]["pj"].lower()}
    sgs_alerts = [group_name[g] for g in ("total", "pf", "pj") if sgs.get(g, {}).get("alert")]

    pj_far = min(sgs["pj"]["min_diff_pp"], sgs["pj"]["max_diff_pp"], key=lambda v: -abs(v))
    pre = T.get("pre_rule_max") or {}
    zip_bytes = sum(z.get("bytes", 0) for z in D["manifest"].get("zips", []))
    chapters = render.chapter_list(L)
    return {
        "lang": lang,
        "month": month(f["meta"]["last_month"]),
        "month_short": short(f["meta"]["last_month"]),
        "first_month": short(f["meta"]["first_month"]),
        "first_month_long": month(f["meta"]["first_month"]),
        "rate": pct(T["rate"]), "prev_rate": pct(T["prev_rate"]), "change": pp(T["change_pp"]),
        "record": bool(T.get("record", {}).get("is_series_high")), "start_year": f["meta"]["first_month"][:4],
        "pre_max": pct(pre["rate"]) if pre.get("rate") is not None else "",
        "pre_max_month": month(pre["month"]) if pre.get("month") else "",
        "rose": W["rose"][T["direction"]],
        "range": W["range"][range_position(T)],
        "n_states": st["n"], "n_up": st["n_up"], "n_down": st["n_down"], "n_above": st["n_above_range"],
        "pf_rate": pct(PF["rate"]), "pf_change": pp(PF["change_pp"]), "pf_range": W["range_pl"][range_position(PF)],
        "pj_rate": pct(PJ["rate"]), "pj_change": pp(PJ["change_pp"]), "pj_range": W["range_pl"][range_position(PJ)],
        "pf_leads": abs(PF["change_pp"]) >= abs(PJ["change_pp"]),
        "rate_effect": pp(dec["rate_effect_pp"]), "mix_effect": pp(dec["mix_effect_pp"]),
        "rate_verb": comes(dec["rate_effect_pp"]), "mix_verb": comes(dec["mix_effect_pp"]),
        "rate_leads": abs(dec["rate_effect_pp"]) >= abs(dec["mix_effect_pp"]),
        "top_states": render.join_names([f"{uf_name(s['uf'])} ({pp(s['change_pp'])})" for s in st["top"]], lang),
        "lc_name": uf_name(lc["uf"]), "lc_share_change": frac(lc["share_of_change"]),
        "change_direction": T["direction"],
        "min_portfolio": money(att["min_portfolio"]),
        "band_hi_pct": num(100 * att["band_hi_q"]), "min_band_obs": num(att["min_band_obs"]),
        "max_jump": render.num(att["max_monthly_jump"], 1, lang),
        "top_first_up": bool(st["top"]) and st["top"][0]["change_pp"] > 0,
        "sgs_alert_pp": render.points(f["meta"]["sgs_alert_pp"], 1, lang),
        "flagged": num(att["flagged"]), "eligible": num(att["eligible"]), "cuts": num(att["cuts"]),
        "flagged_portfolio": money(att["flagged_portfolio"]), "flagged_share": frac(att["flagged_share_portfolio"]),
        "eligible_share": frac(att["eligible_share_portfolio"]),
        "flagged_leading": num(att["flagged_leading"]), "flagged_both": num(att["flagged_both"]),
        "segments": [segment(c) for c in att["top"][:3]],
        "ci_level": frac(bt["ci"]["level"], 0), "ci_block": num(bt["ci"]["block_months"]),
        "ci_reps": num(bt["ci"]["replications"]),
        "lag_level": frac(lag_boot["level"], 0), "lag_block": num(lag_boot["block_months"]),
        "lag_reps": num(lag_boot["replications"]), "max_lag": num(f["associations"]["max_lag"]),
        "bt_start": short(bt["start"]), "bt_end": short(bt["end"]), "bt_eligible": num(bt["eligible"]),
        "criteria": criteria,
        "crit": {c["key"]: c for c in criteria},
        "rule_minus_draw": bt["rule_minus_draw"],
        "leading_minus_draw": bt["leading_minus_draw"],
        "leading_minus_rule": bt["leading_minus_rule"],
        "leading_gain": pp(hundred(ci["leading_minus_rule"]["estimate"])),
        "leading_gain_ci": signed_interval("leading_minus_rule"),
        "break_month": month(acc["month"]), "break_year": acc["month"][:4],
        # The Banco Central's two estimates: the first half of the first year, and December before the
        # change to December a year later.
        "bcb_share_h1": frac(acc["bcb_share_rise_h1_2025"], 0),
        "bcb_share": frac(acc["bcb_share_rise_dec2024_dec2025"], 0),
        "bcb_from": month(shift(acc["month"], -1)),
        "bcb_to": month(shift(acc["month"], 11)),
        "sgs_code_total": sgs["codes"]["total"], "sgs_code_pf": sgs["codes"]["pf"], "sgs_code_pj": sgs["codes"]["pj"],
        "sgs_span": span(sgs["total"]["min_diff_pp"], sgs["total"]["max_diff_pp"]),
        "sgs_range_total": render.points(sgs["total"]["range_pp"], 1, lang),
        "sgs_range_pf": render.points(sgs["pf"]["range_pp"], 1, lang),
        "sgs_range_pj": render.points(sgs["pj"]["range_pp"], 1, lang),
        # Businesses: the gap furthest from zero, its side of the official series and its month.
        "sgs_pj_far": render.points(abs(pj_far), 1, lang),
        "sgs_pj_far_below": pj_far < 0,
        "sgs_pj_far_month": month(sgs["pj"]["month_min" if pj_far < 0 else "month_max"]),
        "sgs_alerts": render.join_names(sgs_alerts, lang) if sgs_alerts else "",
        "sgs_alert_all": len(sgs_alerts) == 3,
        "reclass_12m": num(f["reclassification"]["events_12m"]),
        "download_gb": render.num(zip_bytes / 1e9, 1, lang) + " GB" if zip_bytes else "",
        # The site's chapters in reading order, with their questions, and the labels of the two details
        # that used to be screens of their own (the decomposition and the heat map).
        "chapters": [c for c in chapters if c["n"]],
        "method_q": next(c["q"] for c in chapters if not c["n"]),
        "mix_button": L["modalidades"]["mistura"]["button"][T["direction"]],
        "heat_button": L["estados"]["calor"]["button"],
    }


def shift(key: str, months: int) -> str:
    """A YYYY-MM month moved by a number of months: shift("2025-01", -1) is "2024-12"."""
    year, month = map(int, key[:7].split("-"))
    k = year * 12 + month - 1 + months
    return f"{k // 12}-{k % 12 + 1:02d}"


def render_docs(settings: Settings, out_root: Path | None = None) -> list[Path]:
    root = settings.root
    out_root = out_root or settings.out
    env = Environment(loader=FileSystemLoader(str(root / "templates" / "docs")), undefined=StrictUndefined,
                      autoescape=False, trim_blocks=True, lstrip_blocks=True, keep_trailing_newline=True)
    D = load_all(settings)
    written = []
    for template, (target, lang) in DOCS.items():
        text = env.get_template(template).render(**context(D, lang))
        path = out_root / target
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_suffix(path.suffix + ".tmp")
        tmp.write_text(text, encoding="utf-8")
        tmp.replace(path)
        written.append(path)
    return written
