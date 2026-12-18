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
SECTIONS = ["brasil", "curva", "estados", "modalidades", "mistura", "lista", "teste", "estado", "metodo"]

# Diverging palette (checked in OKLCH): five classes of 0.5 p.p. on each side of zero.
RISE = ["#E2947C", "#D67556", "#C75530", "#B03B0F", "#912A00"]
FALL = ["#8FAED0", "#6B98C6", "#4C81B6", "#2F6BA4", "#1B558A"]
FLAT = "#D9D4CA"
BREAKS = [0.5, 1.0, 1.5, 2.0]
SITE_URL = "https://over90.andreiludescher.com"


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
            ("facts.json", "labels.json", "states.json", "national.json", "attention.json", "heatmap.json")}


def context(D: dict, lang: str, L: dict) -> dict:
    f = D["facts"]
    labels = D["labels"]
    lab = "label_pt" if lang == "pt" else "label_en"
    T = f["national"]["total"]
    PF, PJ = f["national"]["pf"], f["national"]["pj"]
    last, prev = f["meta"]["last_month"], f["meta"]["prev_month"]
    uf_name = lambda uf: labels["uf"][uf]["name"]  # noqa: E731
    mod_label = lambda m: labels["modality"][m][lab]  # noqa: E731
    st = f["states"]
    lc = st["largest_contribution"] or {}
    lc_state = D["states"]["states"].get(lc.get("uf", ""), {}).get("Total", {})
    pf_mods = f["modalities"]["pf"]["top"]
    pj_mods = f["modalities"]["pj"]["top"]
    dec = f["decomposition"]["total"]
    att = f["attention"]
    bt = f["backtest"]["main"]
    sens = [r["n_flagged"] for r in D["attention"]["sensitivity"]]
    ctx = {
        "month_long": month_long(last, lang, L), "month_short": month_short(last, lang, L),
        "prev_month_short": month_short(prev, lang, L),
        "n": st["n"], "n_up": st["n_up"], "n_down": st["n_down"], "n_above": st["n_above_range"],
        "rate": pct(T["rate"], 1, lang), "prev_rate": pct(T["prev_rate"], 1, lang), "change": pp(T["change_pp"], 1, lang),
        "pf_rate": pct(PF["rate"], 1, lang), "pf_high": pct(PF["curve_high_rate"], 1, lang),
        "tops": join_names([uf_name(x["uf"]) for x in st["top"][:3]], lang),
        "lc_name": uf_name(lc["uf"]) if lc else "", "lc_share": frac(lc_state.get("share", 0), 0, lang),
        "lc_share_of_change": frac(lc.get("share_of_change") or 0, 0, lang),
        "mod1": mod_label(pf_mods[0]["modality"]) if pf_mods else "",
        "mod2_lc": lc_first(mod_label(pf_mods[1]["modality"])) if len(pf_mods) > 1 else "",
        "mod_pj1_lc": lc_first(mod_label(pj_mods[0]["modality"])) if pj_mods else "",
        "rate_effect": pp(dec["rate_effect_pp"], 2, lang), "mix_effect": pp(dec["mix_effect_pp"], 2, lang),
        "n_flagged": num(att["flagged"], 0, lang), "n_cards": 6,
        "min_portfolio": ("R$ 500 milhões" if lang == "pt" else "R$ 500 million") if att["min_portfolio"] == 5e8 else money(att["min_portfolio"], lang),
        "base_rate": frac(bt["base_rate"], 0, lang), "lead_prec": frac(bt["leading"]["precision"], 0, lang),
        "bt_start": month_short(bt["start"], lang, L), "bt_end": month_short(bt["end"], lang, L),
        "bcb_share": frac(f["accounting_change"]["bcb_share_rise_dec2024_dec2025"], 0, lang),
        "sgs_mean": signed(f["sgs"]["total"]["mean_diff_pp"], 2, lang),
        "min_n": num(min(sens), 0, lang), "max_n": num(max(sens), 0, lang),
        "band_hi_pct": num(100 * att["band_hi_q"], 0, lang), "band_lo_pct": num(100 * att["band_lo_q"], 0, lang),
        "start": month_short(D["national"]["series"]["Total"][0][0], lang, L), "end": month_short(last, lang, L),
    }
    return ctx


def texts(D: dict, lang: str, L: dict) -> dict:
    """Pick the rise or fall version of every sentence and fill its numbers."""
    f = D["facts"]
    ctx = context(D, lang, L)
    T = f["national"]["total"]
    st = f["states"]
    dirn = T["direction"]
    if st["n_up"] == st["n"]:
        s1_title = "all_up"
    elif st["n_down"] == st["n"]:
        s1_title = "all_down"
    else:
        s1_title = "most_up" if dirn != "down" else "most_down"
    n_above = st["n_above_range"]
    PF = f["national"]["pf"]
    dec = f["decomposition"]["total"]
    rate_dominates = abs(dec["rate_effect_pp"]) >= abs(dec["mix_effect_pp"])
    down = dec["direction"] == "down"
    s5 = ("rate" if rate_dominates else "mix") + ("_down" if down else "")
    bt = f["backtest"]["main"]
    pf_dir = f["modalities"]["pf"]["change_direction"]
    t = {
        "s1_kicker": fill(L["s1"]["kicker"], ctx),
        "s1_title": fill(L["s1"]["title"][s1_title], ctx),
        "s1_delta": fill(L["s1"]["hero_delta"], ctx),
        "s1_support": fill(L["s1"]["support"]["none" if n_above == 0 else "one" if n_above == 1 else "some"], ctx),
        "s2_title": fill(L["s2"]["title"]["pf_high" if PF["curve_high_month"] == f["meta"]["last_month"] else "pf_below"], ctx),
        "s2_support": fill(L["s2"]["support"], ctx),
        "s2_caption": fill(L["s2"]["caption"], ctx),
        "s3_title": fill(L["s3"]["title"]["up" if st["top"] and st["top"][0]["change_pp"] > 0 else "down"], ctx),
        "s3_support": fill(L["s3"]["support"]["down" if dirn == "down" else "up"], ctx),
        "s3_caption": fill(L["s3"]["caption"], ctx),
        "s4_title": fill(L["s4"]["title"][("down" if pf_dir == "down" else "up")
                                         + ("" if len(f["modalities"]["pf"]["top"]) > 1 else "_one")], ctx),
        "s4_support": fill(L["s4"]["support"], ctx),
        "s4_caption": fill(L["s4"]["caption"], ctx),
        "s5_title": fill(L["s5"]["title"][s5], ctx),
        "s5_support": fill(L["s5"]["support"], ctx),
        "s6_title": fill(L["s6"]["title"], ctx),
        "s6_support": fill(L["s6"]["support"], ctx),
        "s6_caption": fill(L["s6"]["caption"], ctx),
        "s6_all": fill(L["s6"]["all_table"], {"n": ctx["n_flagged"]}),
        "s6_sensitivity": fill(L["s6"]["sensitivity"], ctx),
        "s7_title": fill(L["s7"]["title"][bt.get("rule_minus_base") or "includes_zero"], ctx),
        "s7_support": fill(L["s7"]["support"]["lead_better" if bt.get("leading_minus_base") == "above_zero" else "lead_same"], ctx),
        "s7_caption": fill(L["s7"]["caption"], ctx),
        "s9_items": [fill(x, ctx) for x in L["s9"]["items"]],
        "source": fill(L["common"]["source"], ctx),
        "s1_dir": "down" if dirn == "down" else "up",
    }
    return t | {"ctx": ctx}


def tiles(D: dict, lang: str, L: dict, group: str = "Total") -> list[dict]:
    out = []
    for uf, meta in sorted(D["labels"]["uf"].items(), key=lambda kv: (kv[1]["grid_y"], kv[1]["grid_x"])):
        s = D["states"]["states"][uf][group]
        color = class_fill(s["d"])
        label = fill(L["s1"]["tile_label"], {"name": meta["name"], "rate": pct(s["rate"], 1, lang),
                                              "change": pp(s["d"], 1, lang)})
        if s["above_range"]:
            label += ", " + L["s1"]["tile_above"]
        out.append({"uf": uf, "x": meta["grid_x"] + 1, "y": meta["grid_y"] + 1, "fill": color, "ink": ink_on(color),
                    "value": signed(s["d"], 1, lang), "above": s["above_range"], "label": label})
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


def sparkline(D: dict, width=320, height=64, pad=4) -> dict:
    rows = D["national"]["series"]["Total"]
    vals = [r[1] for r in rows]
    lo, hi = min(vals), max(vals)
    x = lambda i: pad + i * (width - 2 * pad) / (len(rows) - 1)  # noqa: E731
    y = lambda v: height - pad - (v - lo) * (height - 2 * pad) / (hi - lo)  # noqa: E731
    path = "".join(f"{'L' if i else 'M'}{x(i):.1f},{y(r[1]):.1f}" for i, r in enumerate(rows))
    bi = next((i for i, r in enumerate(rows) if r[0] == D["national"]["break_month"]), None)
    return {"w": width, "h": height, "path": path, "end_x": f"{x(len(rows) - 1):.1f}", "end_y": f"{y(vals[-1]):.1f}",
            "break_x": f"{x(bi):.1f}" if bi is not None else None,
            "start": rows[0][0], "end": rows[-1][0]}


def cards(D: dict, lang: str, L: dict, n: int = 6) -> list[dict]:
    labels = D["labels"]
    lab = "label_pt" if lang == "pt" else "label_en"
    out = []
    for c in D["attention"]["cuts"][:n]:
        lo, hi, d = c["band_lo_pp"], c["band_hi_pp"], c["d"]
        span_lo, span_hi = min(lo, 0, d) - 0.5, max(hi, d) + 0.5
        pos = lambda v: 100 * (v - span_lo) / (span_hi - span_lo)  # noqa: E731
        out.append({
            "state": labels["uf"][c["uf"]]["name"],
            "modality": labels["modality"][c["modality"]][lab],
            "client": L["common"]["pf" if c["client"] == "PF" else "pj"],
            "size": labels["size"][c["size"]][lab],
            "rate": pct(c["rate"], 1, lang),
            "was": fill(L["s6"]["was"], {"value": pct(c["prev_rate"], 1, lang)}),
            "change": fill(L["s6"]["change"], {"value": pp(d, 1, lang)}),
            "excess": fill(L["s6"]["excess"], {"value": money(c["excess_reais"], lang)}),
            "normal": fill(L["s6"]["normal"], {"lo": signed(lo, 1, lang), "hi": signed(hi, 1, lang)}),
            "exit": fill(L["s6"]["exit"], {"value": pct(c["prev_rate"] + c["threshold_pp"], 1, lang)}),
            "band_left": f"{pos(lo):.1f}", "band_width": f"{pos(hi) - pos(lo):.1f}",
            "zero": f"{pos(0):.1f}", "marker": f"{pos(d):.1f}",
            "leading": c.get("also_leading"), "reclass": c.get("reclassified"),
            "portfolio": money(c["portfolio"], lang),
        })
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
    keep = {k: L[k] for k in ("common", "s1", "s2", "s3", "s4", "s5", "s7", "s8")}
    keep["lang"] = lang
    keep["locale"] = LANGS[lang]["locale"]
    keep["s6"] = {k: L["s6"][k] for k in ("leading", "reclass")}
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
            tiles=tiles(D, lang, L), rows=state_rows(D, lang), spark=sparkline(D), cards=cards(D, lang, L),
            cuts=all_cuts(D, lang, L), legend=FALL[::-1] + [FLAT] + RISE,
            strings=json.dumps(runtime_strings(L, lang, D), ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/"),
            minus=MINUS,
            spark_start=month_short(D["national"]["series"]["Total"][0][0], lang, L),
            spark_end=month_short(D["facts"]["meta"]["last_month"], lang, L),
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
