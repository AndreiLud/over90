"""Render the site pages (Portuguese at the root, English under /en/) from the templates, the
translation files and site/data. Every number in the text comes from facts.json; each sentence
has a rise and a fall version chosen here, so the text stays true after each monthly update.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

from jinja2 import Environment, FileSystemLoader, StrictUndefined

from .config import Settings

MINUS = "−"
LANGS = {"pt": {"locale": "pt-BR", "dir": "", "file": "pt-BR.json"},
         "en": {"locale": "en", "dir": "en", "file": "en.json"}}
SECTIONS = ["brasil", "periodos", "indice", "juros", "estados", "modalidades", "calor", "mistura", "lista", "teste", "estado", "metodo"]

# Diverging palette (checked in OKLCH): five classes of 0.5 p.p. on each side of zero.
RISE = ["#E2947C", "#D67556", "#C75530", "#B03B0F", "#912A00"]
FALL = ["#8FAED0", "#6B98C6", "#4C81B6", "#2F6BA4", "#1B558A"]
FLAT = "#D9D4CA"
BREAKS = [0.5, 1.0, 1.5, 2.0]
SITE_URL = "https://over90.andreiludescher.com"
# Periods with fewer signal months than this are left out of the backtest sentence and chart.
MIN_PERIOD_MONTHS = 6


# Number formatting ----------------------------------------------------------------------

def num(v, d, lang):
    s = f"{abs(v):,.{d}f}"
    if lang == "pt":
        s = s.replace(",", "\x00").replace(".", ",").replace("\x00", ".")
    return s


def signed(v, d, lang):
    if v is None:
        return ""
    sign = "+" if v > 0.5 * 10 ** -d else (MINUS if v < -0.5 * 10 ** -d else "")
    return sign + num(v, d, lang)


def pct(v, d, lang):
    return num(v, d, lang) + "%"


def pp(v, d, lang):
    return signed(v, d, lang) + (" p.p." if lang == "pt" else " pp")


def frac(v, d, lang):
    return num(100 * v, d, lang) + "%"


def money(v, lang):
    units = [(1e12, "tri", "tn"), (1e9, "bi", "bn"), (1e6, "mi", "mn")]
    for size, pt_u, en_u in units:
        if abs(v) >= size:
            x = v / size
            d = 2 if (size == 1e12 or x < 10) else 0
            if size == 1e9 and x < 10:
                d = 1
            return f"R$ {num(x, d, lang)} {pt_u if lang == 'pt' else en_u}"
    return f"R$ {num(v, 0, lang)}"


def month_long(key, lang, L):
    y, m = key.split("-")
    name = L["common"]["months"][int(m) - 1]
    return f"{name} de {y}" if lang == "pt" else f"{name} {y}"


def month_short(key, lang, L):
    y, m = key.split("-")
    name = L["common"]["months_short"][int(m) - 1]
    return f"{name}/{y}" if lang == "pt" else f"{name} {y}"


def lc_first(text):
    return text[:1].lower() + text[1:] if text and not text[:2].isupper() else text


def join_names(names, lang):
    names = [n for n in names if n]
    if len(names) <= 1:
        return "".join(names)
    return ", ".join(names[:-1]) + (" e " if lang == "pt" else " and ") + names[-1]


def fill(template: str, ctx: dict) -> str:
    def rep(m):
        key = m.group(1)
        if key not in ctx:
            raise KeyError(f"missing placeholder {key!r} in {template!r}")
        return str(ctx[key])
    return re.sub(r"\{(\w+)\}", rep, template)


# Colours --------------------------------------------------------------------------------

def class_fill(d):
    if d is None or abs(d) < 0.05:
        return FLAT
    step = sum(1 for b in BREAKS if abs(d) >= b)
    return (RISE if d > 0 else FALL)[step]


def _lum(hexcolor):
    c = [int(hexcolor[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    c = [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c]
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]


def ink_on(hexcolor):
    lum = _lum(hexcolor)
    return "#FFFFFF" if (1.05) / (lum + 0.05) >= (lum + 0.05) / 0.05 else "#000000"


# Context --------------------------------------------------------------------------------

def load(settings: Settings):
    data = settings.site_data_dir
    read = lambda name: json.loads((data / name).read_text(encoding="utf-8"))  # noqa: E731
    return {name.split(".")[0]: read(name) for name in
            ("facts.json", "labels.json", "states.json", "national.json", "attention.json", "heatmap.json",
             "history.json", "periods.json")}


def context(D: dict, lang: str, L: dict) -> dict:
    """Every formatted number and name that the page texts can use, from facts.json and labels."""
    f = D["facts"]
    labels = D["labels"]
    lab = "label_pt" if lang == "pt" else "label_en"
    T = f["national"]["total"]
    PF, PJ = f["national"]["pf"], f["national"]["pj"]
    last, prev = f["meta"]["last_month"], f["meta"]["prev_month"]
    uf_name = lambda uf: labels["uf"][uf]["name"]  # noqa: E731
    mod_label = lambda m: labels["modality"][m][lab]  # noqa: E731
    st = f["states"]
    pf_mods = f["modalities"]["pf"]["top"]
    pj_mods = f["modalities"]["pj"]["top"]
    dec = f["decomposition"]["total"]
    att = f["attention"]
    bt = f["backtest"]["main"]
    sens = [r["n_flagged"] for r in D["attention"]["sensitivity"]]
    per = f["periods"]
    plist = per["list"]
    assoc = f["associations"]
    sel = assoc["selic"]["total"]
    rec = T["record"]
    hist = per["watch_list_history"] or {}
    worst = per["movers"]["pf"]["worst"] or {}
    top_idx = per["index"]["groups"][0] if per["index"]["groups"] else None
    heat = f.get("heatmap", {}).get("pf", {})
    bt_periods = sorted([b for b in per["backtest_by_period"] if b["rule_minus_base"] is not None and b["months"] >= MIN_PERIOD_MONTHS],
                        key=lambda b: b["rule_minus_base"])
    period_name = {p["id"]: (p["label_pt"] if lang == "pt" else p["label_en"]) for p in D["periods"]["periods"]}
    client_lc = lambda c: L["common"]["pf" if c == "PF" else "pj"].lower()  # noqa: E731
    pandemic = next((p for p in D["periods"]["periods"] if p["id"] == "pandemic"), None)
    health_end = next((e["start_date"][:7] for e in D["periods"]["events"] if e["event_id"] == "fim_espin_2022"), None)
    ctx = {
        "month_long": month_long(last, lang, L), "month_short": month_short(last, lang, L),
        "prev_month_short": month_short(prev, lang, L),
        "start": month_short(f["meta"]["first_month"], lang, L), "end": month_short(last, lang, L),
        "start_year": f["meta"]["first_month"][:4],
        "higher_short": month_short(rec["higher_last"], lang, L) if rec.get("higher_last") else "",
        "n": st["n"], "n_up": st["n_up"], "n_down": st["n_down"], "n_above": st["n_above_range"],
        "rate": pct(T["rate"], 1, lang), "prev_rate": pct(T["prev_rate"], 1, lang), "change": pp(T["change_pp"], 1, lang),
        "pre_rate": pct(plist[0]["total"], 1, lang),
        "tops": join_names([uf_name(x["uf"]) for x in st["top"][:3]], lang),
        "mod1": mod_label(pf_mods[0]["modality"]) if pf_mods else "",
        "mod2_lc": lc_first(mod_label(pf_mods[1]["modality"])) if len(pf_mods) > 1 else "",
        "mod_pj1_lc": lc_first(mod_label(pj_mods[0]["modality"])) if pj_mods else "",
        "rate_effect": pp(dec["rate_effect_pp"], 2, lang), "mix_effect": pp(dec["mix_effect_pp"], 2, lang),
        "pf_two": pp(sum(x.get("contribution_pp") or 0 for x in pf_mods[:2]), 2, lang),
        "pf_change": pp(PF["change_pp"], 2, lang),
        "pf_first": pct(plist[0]["pf"], 1, lang), "pf_last": pct(plist[-1]["pf"], 1, lang),
        "worst_lc": lc_first(mod_label(worst["group"])) if worst.get("group") else "",
        "worst_first": pct(worst.get("first", 0), 1, lang), "worst_last": pct(worst.get("last", 0), 1, lang),
        "group": mod_label(top_idx["group"]) if top_idx else "", "client_lc": client_lc(top_idx["client"]) if top_idx else "",
        "times": num(top_idx["index"] / 100, 1, lang) if top_idx else "", "index": num(top_idx["index"], 0, lang) if top_idx else "",
        "n_above_100": per["index"]["n_above_100"], "n_groups": per["index"]["n_groups"],
        "lag": sel["best_lag"], "max_lag": assoc["max_lag"],
        "assoc_n": sel["n_months"], "assoc_first": month_short(sel["first_month"], lang, L) if sel.get("first_month") else "",
        "assoc_last": month_short(sel["last_month"], lang, L) if sel.get("last_month") else "",
        "heat_mod": mod_label(heat["modality"]) if heat else "", "heat_up": heat.get("n_up", 0), "heat_down": heat.get("n_down", 0),
        "heat_states": heat.get("n_states", 0),
        "n_flagged": num(att["flagged"], 0, lang), "n_cards": 6,
        "min_portfolio": ("R$ 500 milhões" if lang == "pt" else "R$ 500 million") if att["min_portfolio"] == 5e8 else money(att["min_portfolio"], lang),
        "band_hi_pct": num(100 * att["band_hi_q"], 0, lang), "band_lo_pct": num(100 * att["band_lo_q"], 0, lang),
        "last_share": frac(hist.get("last_share") or 0, 0, lang), "peak_share": frac(hist.get("peak_share") or 0, 0, lang),
        "peak_month": month_short(hist["peak_month"], lang, L) if hist.get("peak_month") else "",
        "list_first": month_short(hist["first_month"], lang, L) if hist.get("first_month") else "",
        "base_rate": frac(bt["base_rate"], 0, lang), "lead_prec": frac(bt["leading"]["precision"], 0, lang),
        "bt_start": month_short(bt["start"], lang, L), "bt_end": month_short(bt["end"], lang, L),
        "worst_value": pp(100 * bt_periods[0]["rule_minus_base"], 1, lang) if bt_periods else "",
        "worst_period": period_name.get(bt_periods[0]["period"], "") if bt_periods else "",
        "best_value": pp(100 * bt_periods[-1]["rule_minus_base"], 1, lang) if bt_periods else "",
        "best_period": period_name.get(bt_periods[-1]["period"], "") if bt_periods else "",
        "bcb_share": frac(f["accounting_change"]["bcb_share_rise_dec2024_dec2025"], 0, lang),
        "break_month": month_short(f["accounting_change"]["month"], lang, L), "break_year": f["accounting_change"]["month"][:4],
        "pandemic_start": month_short(pandemic["start"], lang, L) if pandemic else "",
        "health_end": month_short(health_end, lang, L) if health_end else "",
        "min_months": MIN_PERIOD_MONTHS,
        "sgs_mean": signed(f["sgs"]["total"]["mean_diff_pp"], 2, lang),
        "min_n": num(min(sens), 0, lang), "max_n": num(max(sens), 0, lang),
    }
    return ctx


def texts(D: dict, lang: str, L: dict) -> dict:
    """Pick the version of every sentence that fits the data and fill its numbers."""
    f = D["facts"]
    ctx = context(D, lang, L)
    T = f["national"]["total"]
    st = f["states"]
    dirn = T["direction"]
    rec = T["record"]
    last_key = f["meta"]["last_month"]
    months_back = lambda key: (int(last_key[:4]) - int(key[:4])) * 12 + int(last_key[5:7]) - int(key[5:7])  # noqa: E731
    long_since = rec.get("higher_last") and months_back(rec["higher_last"]) >= 12
    hero = "record" if rec["is_series_high"] else ("since" if long_since and dirn == "up" else ("down" if dirn == "down" else "up"))
    if st["n_up"] == st["n"]:
        map_title = "all_up"
    elif st["n_down"] == st["n"]:
        map_title = "all_down"
    else:
        map_title = "most_up" if dirn != "down" else "most_down"
    per = f["periods"]
    pf_rates = [p["pf"] for p in per["list"]]
    pand = next((i for i, p in enumerate(per["list"]) if p["id"] == "pandemic"), None)
    # "Rose in each period" only when no compared period reaches the accounting change.
    before_break = all(p["end"] < f["accounting_change"]["month"] for p in per["list"][pand:]) if pand is not None else False
    rises = (pand is not None and before_break and len(pf_rates) > pand + 1
             and all(b > a for a, b in zip(pf_rates[pand:], pf_rates[pand + 1:])))
    period_title = "rises" if rises else ("down" if per["change_pf_pp"] < 0 else "up")
    top_idx = per["index"]["groups"][0] if per["index"]["groups"] else None
    sel = f["associations"]["selic"]["total"]
    unemp = f["associations"]["unemployment"]["total"]
    dec = f["decomposition"]["total"]
    rate_dominates = abs(dec["rate_effect_pp"]) >= abs(dec["mix_effect_pp"])
    s5 = ("rate" if rate_dominates else "mix") + ("_down" if dec["direction"] == "down" else "")
    pf_dir = f["modalities"]["pf"]["change_direction"]
    hist = per["watch_list_history"] or {}
    bt = f["backtest"]["main"]
    lead_ok, rule_ok = bt.get("leading_minus_base") == "above_zero", bt.get("rule_minus_base") == "above_zero"
    test_title = "both" if lead_ok and rule_ok else "lead_only" if lead_ok else "rule_only" if rule_ok else "none"
    heat = f.get("heatmap", {}).get("pf", {})
    if sel["strength"] in ("strong", "moderate") and sel.get("stable"):
        juros_title = "opposite" if sel.get("direction") == "opposite" else sel["strength"]
    else:
        juros_title = "indistinct" if sel["strength"] in ("indistinct", "none") else "weak"
    t = {
        "brasil_kicker": fill(L["brasil"]["kicker"], ctx),
        "brasil_title": fill(L["brasil"]["title"][hero], ctx),
        "brasil_delta": fill(L["brasil"]["hero_delta"], ctx),
        "brasil_support": fill(L["brasil"]["support"], ctx),
        "brasil_caption": fill(L["brasil"]["caption"], ctx),
        "periodos_title": fill(L["periodos"]["title"][period_title], ctx),
        "periodos_support": fill(L["periodos"]["support"]["worse" if (per["movers"]["pf"]["worst"] or {}).get("change_pp", 0) > 0 else "none_worse"], ctx),
        "periodos_caption": fill(L["periodos"]["caption"], ctx),
        "indice_title": fill(L["indice"]["title"]["times" if top_idx and top_idx["index"] >= 150 else "points"], ctx),
        "indice_support": fill(L["indice"]["support"], ctx | {
            "n_above": f["periods"]["index"]["by_client"]["PF"]["n_above_100"],
            "n_groups": f["periods"]["index"]["by_client"]["PF"]["n_groups"], "client_lc": L["common"]["pf"].lower()}),
        "indice_caption": fill(L["indice"]["caption"], ctx),
        "juros_title": fill(L["juros"]["title"][juros_title], ctx),
        "juros_support": fill(L["juros"]["support"]["stable" if unemp.get("stable") else "unstable"], ctx),
        "juros_caption": fill(L["juros"]["caption"], ctx | {"n": ctx["assoc_n"], "first": ctx["assoc_first"], "last": ctx["assoc_last"]}),
        "juros_note": L["juros"]["note"],
        "estados_title": fill(L["estados"]["title"][map_title], ctx),
        "estados_support": fill(L["estados"]["support"]["up" if st["top"] and st["top"][0]["change_pp"] > 0 else "down"], ctx),
        "modalidades_title": fill(L["modalidades"]["title"][("down" if pf_dir == "down" else "up")
                                                           + ("" if len(f["modalities"]["pf"]["top"]) > 1 else "_one")], ctx),
        "modalidades_support": fill(L["modalidades"]["support"], ctx),
        "modalidades_caption": fill(L["modalidades"]["caption"], ctx),
        "calor_title": fill(L["calor"]["title"]["down" if heat.get("n_down", 0) > heat.get("n_up", 0) else "up"],
                            ctx | {"mod": ctx["heat_mod"], "n_up": ctx["heat_up"], "n_down": ctx["heat_down"], "n_states": ctx["heat_states"]}),
        "calor_support": L["calor"]["support"].replace("{mod_lc}", ctx["heat_mod"].lower()),
        "calor_caption": fill(L["calor"]["caption"], ctx),
        "mistura_title": fill(L["mistura"]["title"][s5], ctx),
        "mistura_support": fill(L["mistura"]["support"], ctx),
        "mistura_caption": fill(L["mistura"]["caption"], ctx),
        "lista_title": fill(L["lista"]["title"]["peak" if hist.get("peak_month") == hist.get("last_month", f["meta"]["last_month"]) else "lower"], ctx),
        "lista_support": fill(L["lista"]["support"], ctx),
        "lista_caption": fill(L["lista"]["caption"], ctx | {"first": ctx["list_first"], "last": ctx["month_short"]}),
        "lista_top": fill(L["lista"]["top_caption"], ctx),
        "lista_all": fill(L["lista"]["all_table"], {"n": ctx["n_flagged"]}),
        "lista_sensitivity": fill(L["lista"]["sensitivity"], ctx),
        "teste_title": L["teste"]["title"][test_title],
        "teste_support": fill(L["teste"]["support"], ctx),
        "teste_caption": fill(L["teste"]["caption"], ctx),
        "teste_note": L["teste"]["note"],
        "estado_caption": fill(L["estado"]["caption"], ctx),
        "metodo_items": [fill(x, ctx) for x in L["metodo"]["items"]],
        "source": fill(L["common"]["source"], ctx),
    }
    return t | {"ctx": ctx}


def tiles(D: dict, lang: str, L: dict, group: str = "Total") -> list[dict]:
    ranked = sorted(D["states"]["states"].items(), key=lambda kv: -kv[1][group]["d"])
    up = ranked and ranked[0][1][group]["d"] > 0
    top = {uf for uf, _ in (ranked if up else ranked[::-1])[:3]}
    out = []
    for uf, meta in sorted(D["labels"]["uf"].items(), key=lambda kv: (kv[1]["grid_y"], kv[1]["grid_x"])):
        s = D["states"]["states"][uf][group]
        color = class_fill(s["d"])
        label = fill(L["estados"]["tile_label"], {"name": meta["name"], "rate": pct(s["rate"], 1, lang),
                                                   "change": pp(s["d"], 1, lang)})
        out.append({"uf": uf, "x": meta["grid_x"] + 1, "y": meta["grid_y"] + 1, "fill": color, "ink": ink_on(color),
                    "value": signed(s["d"], 1, lang), "label": label, "top": uf in top})
    return out


def state_rows(D: dict, lang: str, group: str = "Total") -> list[dict]:
    rows = []
    for uf, by_group in D["states"]["states"].items():
        s = by_group[group]
        rows.append({"name": D["labels"]["uf"][uf]["name"], "rate": pct(s["rate"], 1, lang),
                     "prev": pct(s["prev_rate"], 1, lang), "d": signed(s["d"], 1, lang), "d_raw": s["d"],
                     "range": f"{signed(s['band_lo_pp'], 1, lang)} {'a' if lang == 'pt' else 'to'} {signed(s['band_hi_pp'], 1, lang)}",
                     "portfolio": money(s["portfolio"], lang)})
    return sorted(rows, key=lambda r: -r["d_raw"])


def top_cuts(D: dict, lang: str, L: dict, n: int = 6) -> list[dict]:
    """The segments with the most money above their normal range, for the table under the list."""
    labels = D["labels"]
    lab = "label_pt" if lang == "pt" else "label_en"
    out = []
    for c in D["attention"]["cuts"][:n]:
        notes = [L["lista"]["leading"]] if c.get("also_leading") else []
        if c.get("reclassified"):
            notes.append(L["lista"]["reclass"])
        out.append({
            "cut": f"{labels['uf'][c['uf']]['name']} · {L['common']['pf' if c['client'] == 'PF' else 'pj']} · "
                   f"{labels['modality'][c['modality']][lab]} · {labels['size'][c['size']][lab]}",
            "rate": pct(c["rate"], 1, lang), "d": signed(c["d"], 1, lang), "excess": money(c["excess_reais"], lang),
            "exit": pct(c["prev_rate"] + c["threshold_pp"], 1, lang), "notes": "; ".join(notes),
        })
    return out


def events_list(D: dict, lang: str, L: dict) -> list[dict]:
    """Every event with its date, label and source, for the method section."""
    out = []
    for e in sorted(D["periods"]["events"], key=lambda e: e["start_date"]):
        start = month_short(e["start_date"][:7], lang, L)
        end = month_short(e["end_date"][:7], lang, L) if e.get("end_date") else None
        out.append({"when": f"{start} {L['common']['to']} {end}" if end and end != start else start,
                    "label": e["label_pt"] if lang == "pt" else e["label_en"],
                    "detail": e["detail_pt"] if lang == "pt" else e["detail_en"], "url": e["source_url"]})
    return out


def all_cuts(D: dict, lang: str, L: dict) -> list[dict]:
    labels = D["labels"]
    lab = "label_pt" if lang == "pt" else "label_en"
    rows = []
    for c in D["attention"]["cuts"]:
        rows.append({"cut": f"{c['uf']} · {L['common']['pf' if c['client'] == 'PF' else 'pj']} · "
                            f"{labels['modality'][c['modality']][lab]} · {labels['size'][c['size']][lab]}",
                     "rate": pct(c["rate"], 1, lang), "prev": pct(c["prev_rate"], 1, lang),
                     "d": signed(c["d"], 1, lang), "excess": money(c["excess_reais"], lang),
                     "portfolio": money(c["portfolio"], lang)})
    return rows


def runtime_strings(L: dict, lang: str, D: dict) -> dict:
    """The subset of strings the browser needs for tooltips, toggles and charts."""
    skip = {"meta", "notfound", "metodo"}
    keep = {k: v for k, v in L.items() if k not in skip}
    keep["lang"] = lang
    keep["locale"] = LANGS[lang]["locale"]
    return keep


def render_site(settings: Settings, out_root: Path | None = None) -> list[Path]:
    root = settings.root
    out_root = out_root or (settings.out / "site")
    env = Environment(loader=FileSystemLoader(str(root / "templates")), undefined=StrictUndefined,
                      autoescape=True, trim_blocks=True, lstrip_blocks=True)
    D = load(settings)
    written = []
    for lang, info in LANGS.items():
        L = json.loads((root / "site" / "locales" / info["file"]).read_text(encoding="utf-8"))
        t = texts(D, lang, L)
        base = "/" if lang == "pt" else "/en/"
        page = env.get_template("page.html.j2").render(
            lang=lang, L=L, t=t, ctx=t["ctx"], base=base, site_url=SITE_URL, sections=SECTIONS,
            tiles=tiles(D, lang, L), rows=state_rows(D, lang), top=top_cuts(D, lang, L),
            cuts=all_cuts(D, lang, L), legend=FALL[::-1] + [FLAT] + RISE, events=events_list(D, lang, L),
            strings=json.dumps(runtime_strings(L, lang, D), ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/"),
            minus=MINUS,
        )
        target = out_root / info["dir"] / "index.html"
        target.parent.mkdir(parents=True, exist_ok=True)
        tmp = target.with_suffix(".tmp")
        tmp.write_text(page, encoding="utf-8")
        tmp.replace(target)
        written.append(target)
        notfound = env.get_template("404.html.j2").render(lang=lang, L=L, base=base, site_url=SITE_URL)
        nf = out_root / info["dir"] / "404.html"
        nf.write_text(notfound, encoding="utf-8")
        written.append(nf)
    return written


if __name__ == "__main__":
    for p in render_site(Settings()):
        print(p, p.stat().st_size)
