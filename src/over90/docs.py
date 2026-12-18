"""Render the documents that cite numbers (both READMEs and the credit memo) from facts.json.

Like the site pages, every number and every word that depends on the direction of a change is
filled in here, so the documents stay true after each monthly update. A test renders them again
and compares with the committed files.
"""

from __future__ import annotations

import json
from pathlib import Path

from jinja2 import Environment, FileSystemLoader, StrictUndefined

from . import render
from .config import Settings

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
    L = json.loads((Path(__file__).resolve().parents[2] / "site" / "locales"
                    / ("pt-BR.json" if lang == "pt" else "en.json")).read_text(encoding="utf-8"))
    lab = "label_pt" if lang == "pt" else "label_en"
    na = "n/d" if lang == "pt" else "n/a"
    pct = lambda v, d=1: na if v is None else render.pct(v, d, lang)  # noqa: E731
    pp = lambda v, d=1: na if v is None else render.pp(v, d, lang)  # noqa: E731
    frac = lambda v, d=1: na if v is None else render.frac(v, d, lang)  # noqa: E731
    signed = lambda v, d=1: na if v is None else render.signed(v, d, lang)  # noqa: E731
    hundred = lambda v: None if v is None else 100 * v  # noqa: E731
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

    def interval(key):
        m = ci[key]
        return f"{frac(m['low'])} {W['to']} {frac(m['high'])}"

    def signed_interval(key):
        m = ci[key]
        return (f"{signed(hundred(m['low']))} {W['to']} {signed(hundred(m['high']))}"
                + (" p.p." if lang == "pt" else " pp"))

    def segment(c):
        size = labels["size"][c["size"]][lab]
        client = labels["client"][c["client"]][lab]
        return {
            "name": f"{uf_name(c['uf'])}, {client.lower() if lang == 'en' else client.lower()}, "
                    f"{labels['modality'][c['modality']][lab].lower()}, {size[:1].lower() + size[1:]}",
            "uf": uf_name(c["uf"]),
            "rate": pct(c["rate"]), "prev_rate": pct(c["prev_rate"]), "change": pp(c["change_pp"]),
            "band": f"{render.signed(c['band_lo_pp'], 1, lang)} {W['to']} {render.signed(c['band_hi_pp'], 1, lang)}",
            "portfolio": money(c["portfolio"]), "excess": money(c["excess_reais"]),
            "exit_rate": pct(c["exit_rate"]), "leading": c["also_leading"], "reclassified": c["reclassified"],
        }

    zip_bytes = sum(z.get("bytes", 0) for z in D["manifest"].get("zips", []))
    return {
        "lang": lang,
        "month": month(f["meta"]["last_month"]),
        "month_short": short(f["meta"]["last_month"]),
        "first_month": short(f["meta"]["first_month"]),
        "rate": pct(T["rate"]), "prev_rate": pct(T["prev_rate"]), "change": pp(T["change_pp"]),
        "record": bool(T.get("record", {}).get("is_series_high")), "start_year": f["meta"]["first_month"][:4],
        "rose": W["rose"][T["direction"]],
        "range": W["range"][range_position(T)],
        "n_states": st["n"], "n_up": st["n_up"], "n_down": st["n_down"], "n_above": st["n_above_range"],
        "pf_rate": pct(PF["rate"]), "pf_change": pp(PF["change_pp"]), "pf_range": W["range_pl"][range_position(PF)],
        "pj_rate": pct(PJ["rate"]), "pj_change": pp(PJ["change_pp"]), "pj_range": W["range_pl"][range_position(PJ)],
        "pf_leads": abs(PF["change_pp"]) >= abs(PJ["change_pp"]),
        "rate_effect": pp(dec["rate_effect_pp"], 2), "mix_effect": pp(dec["mix_effect_pp"], 2),
        "rate_leads": abs(dec["rate_effect_pp"]) >= abs(dec["mix_effect_pp"]),
        "top_states": render.join_names([f"{uf_name(s['uf'])} ({pp(s['change_pp'])})" for s in st["top"]], lang),
        "lc_name": uf_name(lc["uf"]), "lc_share_credit": frac(lc_share(D, lc["uf"]), 0),
        "lc_share_change": frac(lc["share_of_change"], 0),
        "change_direction": T["direction"],
        "min_portfolio": money(att["min_portfolio"]),
        "band_hi_pct": num(100 * att["band_hi_q"]), "max_jump": render.num(att["max_monthly_jump"], 1, lang),
        "top_first_up": bool(st["top"]) and st["top"][0]["change_pp"] > 0,
        "sgs_alert_pp": render.num(f["meta"]["sgs_alert_pp"], 1, lang) + (" p.p." if lang == "pt" else " pp"),
        "flagged": num(att["flagged"]), "eligible": num(att["eligible"]),
        "flagged_portfolio": money(att["flagged_portfolio"]), "flagged_share": frac(att["flagged_share_portfolio"]),
        "flagged_leading": num(att["flagged_leading"]), "flagged_both": num(att["flagged_both"]),
        "segments": [segment(c) for c in att["top"][:3]],
        "ci_level": frac(bt["ci"]["level"], 0), "ci_block": num(bt["ci"]["block_months"]),
        "bt_start": short(bt["start"]), "bt_end": short(bt["end"]), "bt_eligible": num(bt["eligible"]),
        "base_rate": frac(bt["base_rate"]), "base_ci": interval("base_rate"),
        "rule_precision": frac(bt["rule"]["precision"]), "rule_ci": interval("precision_rule"),
        "baseline_precision": frac(bt["baseline"]["precision"]), "baseline_ci": interval("precision_baseline"),
        "leading_precision": frac(bt["leading"]["precision"]), "leading_ci": interval("precision_leading"),
        "rule_minus_base": bt["rule_minus_base"],
        "leading_minus_base": bt["leading_minus_base"],
        "leading_minus_rule": bt["leading_minus_rule"],
        "leading_gain": pp(hundred(ci["leading_minus_rule"]["estimate"])),
        "leading_gain_ci": signed_interval("leading_minus_rule"),
        "rule_gain": pp(hundred(ci["rule_minus_base"]["estimate"])),
        "rule_gain_ci": signed_interval("rule_minus_base"),
        "break_month": month(f["accounting_change"]["month"]),
        "bcb_share": frac(f["accounting_change"]["bcb_share_rise_dec2024_dec2025"], 0),
        "sgs_mean": pp(f["sgs"]["total"]["mean_diff_pp"], 2), "sgs_range": render.num(f["sgs"]["total"]["range_pp"], 2, lang)
        + (" p.p." if lang == "pt" else " pp"),
        "sgs_alert": f["sgs"]["total"]["alert"],
        "reclass_12m": num(f["reclassification"]["events_12m"]),
        "download_gb": render.num(zip_bytes / 1e9, 1, lang) + " GB" if zip_bytes else "",
    }


def lc_share(D: dict, uf: str) -> float:
    states = json.loads((D["_site_data"] / "states.json").read_text(encoding="utf-8"))
    return states["states"][uf]["Total"]["share"]


def render_docs(settings: Settings, out_root: Path | None = None) -> list[Path]:
    root = settings.root
    out_root = out_root or settings.out
    env = Environment(loader=FileSystemLoader(str(root / "templates" / "docs")), undefined=StrictUndefined,
                      autoescape=False, trim_blocks=True, lstrip_blocks=True, keep_trailing_newline=True)
    D = load_all(settings)
    D["_site_data"] = settings.site_data_dir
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
