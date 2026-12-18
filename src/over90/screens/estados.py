"""Chapter 5, "Onde?": the map of the 27 states in squares, for the total, individuals or businesses.
"Ver por tipo de crédito" (calor) is a detail inside this screen: one small map per credit group.

Every sentence is written here, for the three client types, from facts.json (states, states.pf and
states.pj) and the squares from states.json; the states take their prepositions from common.uf_in. The
browser only swaps the prepared texts and colours, writes the readout of the state under the mouse
(site/js/charts/map.js) and draws the detail (heatmap.js)."""

from __future__ import annotations

import json
import re
from decimal import ROUND_HALF_UP, Decimal

from markupsafe import Markup

from ..render import (BREAKS, FALL, FLAT, RISE, fill, frac, join_names, lc_first, link_term, money, move_year, num, pct,
                      points, pp, signed, uf_in)

GROUPS = ("Total", "PF", "PJ")
CLIENTS = ("PF", "PJ")

# Diverging scale of the maps (render.RISE, FALL, FLAT, BREAKS): five classes of half a point on each side
# of zero, from the site red and its blue at the same lightness steps. STEP is the size of a class.
STEP = BREAKS[0]
INK, PAPER = "#1C1B18", "#F5F2EB"
TICKS = [-2, -1, 0, 1, 2]


def shown(v) -> float:
    """The value as the map shows it, one decimal, half away from zero (render.signed rounds the same way)."""
    return float(Decimal(repr(float(v))).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP))


def fill_of(d) -> str:
    if d is None or shown(d) == 0:
        return FLAT
    step = sum(1 for b in BREAKS if abs(d) >= b)
    return (RISE if d > 0 else FALL)[step]


def _lum(hexcolor: str) -> float:
    c = [int(hexcolor[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    c = [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c]
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]


def ink_of(hexcolor: str) -> str:
    """Ink or paper, whichever reads better on the colour."""
    lum = _lum(hexcolor)
    on_ink = (lum + 0.05) / (_lum(INK) + 0.05)
    on_paper = (_lum(PAPER) + 0.05) / (lum + 0.05)
    return INK if on_ink >= on_paper else PAPER


def ramp() -> list[str]:
    return FALL[::-1] + [FLAT] + RISE


def ramp_at(v: float) -> float:
    """Position of a value on the legend ramp (11 equal chips), in % of its width."""
    edges = [-2.5, -2.0, -1.5, -1.0, -0.5, -0.05, 0.05, 0.5, 1.0, 1.5, 2.0, 2.5]
    v = max(edges[0], min(edges[-1], v))
    for i in range(11):
        lo, hi = edges[i], edges[i + 1]
        if v <= hi or i == 10:
            return round(100 * (i + (v - lo) / (hi - lo)) / 11, 2)
    return 100.0


def tick_at(v: int) -> float:
    """Whole points sit on the edges between chips; zero in the middle of the flat chip."""
    edge = 5.5 if v == 0 else (6 + 2 * v if v > 0 else 5 + 2 * v)
    return round(100 * edge / 11, 2)


# Data per client type --------------------------------------------------------------------

def national(D: dict, group: str) -> dict:
    return D["facts"]["national"][group.lower()]


def summary(D: dict, group: str) -> dict:
    """Counts, top three and the largest contribution for one client type, from facts.json (states for the
    total, states.pf and states.pj), counted on the change as the map shows it (one decimal). The top three
    follow the direction of that client type's change: the largest rises, or the largest falls."""
    f = D["facts"]["states"]
    blk = f if group == "Total" else f[group.lower()]
    up = national(D, group)["change_pp"] >= 0
    lc = blk["largest_contribution"]
    moved = [t["uf"] for t in (blk["top"] if up else blk["bottom"]) if (shown(t["change_pp"]) > 0 if up else shown(t["change_pp"]) < 0)]
    st = D["states"]["states"]
    largest = max(st, key=lambda uf: st[uf][group]["portfolio"])
    return {"n": blk["n"], "n_up": blk["n_up"], "n_down": blk["n_down"], "up": up, "top": moved[:3],
            "lead": lc["uf"], "lead_share": lc["share_of_change"] or 0.0, "lead_largest": lc["uf"] == largest}


def uf_subject(uf: str, lang: str, L: dict) -> str:
    """A state as the subject of a clause, from common.uf_in without its preposition: "no Tocantins" → "o
    Tocantins", "na Bahia" → "a Bahia", "em São Paulo" → "São Paulo" / "in the Federal District" → "the
    Federal District"."""
    text = uf_in(uf, lang, L)
    if lang == "pt":
        for prep, article in (("no ", "o "), ("na ", "a "), ("em ", "")):
            if text.startswith(prep):
                return article + text[len(prep):]
        return text
    return text[3:] if text.startswith("in ") else text


def term_parts(text: str, L: dict, term_id: str = "ponto") -> list[str]:
    """[before, word, after] around the first mention of a glossary term (common.terms), so the template and
    map.js can link the word (macro term) when the text changes with the client type."""
    forms = sorted((w for w in L["common"]["terms"][term_id].split("|") if w), key=len, reverse=True)
    m = re.search(r"(?<!\w)(" + "|".join(re.escape(w) for w in forms) + r")(?!\w)", text, re.I)
    return [text, "", ""] if not m else [text[:m.start()], m.group(0), text[m.end():]]


def title_key(sm: dict) -> str:
    n, n_up, n_down = sm["n"], sm["n_up"], sm["n_down"]
    if n_up == n:
        return "all_up"
    if n_down == n:
        return "all_down"
    if n_up >= n_down:
        return "most_up_some_down" if n_down else "most_up"
    return "most_down_some_up" if n_up else "most_down"


def variant(D: dict, lang: str, L: dict, ctx: dict, group: str) -> dict:
    """Title, support, legend reference, top three and tiles of one client type."""
    E = L["estados"]
    labels = D["labels"]["uf"]
    st = D["states"]["states"]
    name = lambda uf: labels[uf]["name"]  # noqa: E731
    sm = summary(D, group)
    nat = national(D, group)
    title = fill(E["title"][title_key(sm)], {"who": E["who"][group], "n": sm["n"], "n_up": sm["n_up"],
                                              "n_down": sm["n_down"]})
    # The largest rises (or falls) with their prepositions; the state that weighed most, and whether it has the
    # largest portfolio of that client type (so the sentence can say why it weighs, without a number).
    support = fill(E["support"][("up" if sm["up"] else "down") + ("" if sm["lead_largest"] else "_other")],
                   {"tops": join_names([uf_in(uf, lang, L) for uf in sm["top"]], lang, L),
                    "lead": uf_subject(sm["lead"], lang, L), "share": frac(sm["lead_share"], 1, lang)})
    top = set(sm["top"])
    month, acc = D["states"]["month"], D["facts"]["accounting_change"]["month"]
    tiles = {}
    for uf in labels:
        s = st[uf][group]
        color = fill_of(s["d"])
        tiles[uf] = [color, ink_of(color), signed(s["d"], 1, lang),
                     fill(E["tile_label"], {"name": name(uf), "change": move_year(month, s["d"], lang, L, acc, span=E["in_12"]),
                                            "rate": pct(s["rate"], 1, lang)}), uf in top]
    br = fill(E["legend_br"], {"change": pp(nat["change_pp"], 1, lang, L)})
    return {
        "title": title, "support": support,
        "legend": E["legend_up" if sm["n_down"] == 0 else "legend"],
        "br": br, "br_parts": term_parts(br, L), "br_at": ramp_at(nat["change_pp"]),
        "none_down": sm["n_down"] == 0,
        "key_title": E["key_title"]["up" if sm["up"] else "down"],
        "key": [{"uf": uf, "name": name(uf), "value": signed(st[uf][group]["d"], 1, lang),
                 "fill": tiles[uf][0], "ink": tiles[uf][1]} for uf in sm["top"]],
        "tiles": tiles,
        "table_caption": fill(E["table_caption"], {"group": E["groups"][group], "prev": ctx["prev_month_short"],
                                                    "last": ctx["month_short"]}),
        "group": group,
    }


def tile_grid(D: dict, v: dict) -> list[dict]:
    out = []
    for uf, meta in sorted(D["labels"]["uf"].items(), key=lambda kv: (kv[1]["grid_y"], kv[1]["grid_x"])):
        color, ink, value, label, top = v["tiles"][uf]
        out.append({"uf": uf, "x": meta["grid_x"] + 1, "y": meta["grid_y"] + 1, "fill": color, "ink": ink,
                    "value": value, "label": label, "top": top})
    return out


def state_rows(D: dict, lang: str, L: dict, group: str) -> list[dict]:
    E = L["estados"]
    nat = national(D, group)["change_pp"]
    rows = []
    for uf, by_group in D["states"]["states"].items():
        s = by_group[group]
        usual = fill(E["range"], {"lo": signed(s["band_lo_pp"], 1, lang), "hi": signed(s["band_hi_pp"], 1, lang)})
        rows.append({"name": D["labels"]["uf"][uf]["name"], "rate": pct(s["rate"], 1, lang),
                     "prev": pct(s["prev_rate"], 1, lang), "d": signed(s["d"], 1, lang), "d_raw": s["d"],
                     "range": usual, "above": s["above_range"],
                     "part": frac(s["contribution_pp"] / nat, 1, lang) if nat else "",
                     "portfolio": money(s["portfolio"], lang, L)})
    return sorted(rows, key=lambda r: -r["d_raw"])


# Detail: by type of credit ----------------------------------------------------------------

def group_labels(D: dict, lang: str, client: str) -> list[dict]:
    lab, short = ("label_pt", "short_pt") if lang == "pt" else ("label_en", "short_en")
    return [{"id": g["id"], "label": g[lab], "short": g[short]} for g in D["labels"]["modality_groups"][client]]


def count_text(C: dict, b: dict) -> str:
    """"X de N em alta" under a small map, N being the states with a portfolio large enough to compare; the
    hatched ones are counted apart, so a reader does not take them for states that did not rise."""
    n_small = b["n_states_all"] - b["n_states"]
    if n_small > 0:
        return fill(C["count_small"], {"n_up": b["n_up"], "n": b["n_states"], "n_small": n_small})
    return fill(C["count"], {"n_up": b["n_up"], "n": b["n_states"]})


def calor_variant(D: dict, lang: str, L: dict, ctx: dict, client: str) -> dict:
    """Title, support and the "X de 27 em alta" line of each small map, from facts.heatmap.<client>.by_group."""
    C = L["estados"]["calor"]
    heat = D["facts"]["heatmap"][client.lower()]
    by = heat["by_group"]
    groups = group_labels(D, lang, client)
    named = [g for g in groups if g["id"] != "outras"]
    n_all = max(b["n_states_all"] for b in by.values())
    all_up = [g for g in named if by[g["id"]]["n_up"] == by[g["id"]]["n_states"] == by[g["id"]]["n_states_all"] == n_all]
    who = C["who"][client]
    if all_up:
        title = fill(C["title"]["all_up"], {"who": who, "names": join_names([lc_first(g["label"]) for g in all_up], lang, L),
                                            "n": n_all})
    else:
        lead = next(g for g in groups if g["id"] == heat["lead_group"])
        b = by[lead["id"]]
        title = fill(C["title"]["lead_up" if b["n_up"] >= b["n_down"] else "lead_down"],
                     {"who": who, "name": lc_first(lead["label"]), "n_up": b["n_up"], "n_down": b["n_down"],
                      "n": b["n_states"]})
    # Support: the named group where the states split the most (most falls), if any.
    shown_ids = {g["id"] for g in all_up} | ({heat["lead_group"]} if not all_up else set())
    split = sorted([g for g in named if g["id"] not in shown_ids and by[g["id"]]["n_down"] and by[g["id"]]["n_up"]],
                   key=lambda g: (-min(by[g["id"]]["n_up"], by[g["id"]]["n_down"]), -by[g["id"]]["n_down"]))
    if split:
        g = split[0]
        b = by[g["id"]]
        # Up, down and unchanged add up to the comparable states; the unchanged are named when there are any.
        counted = lambda key, n: fill(C["support"][key]["one" if n == 1 else "other"], {"n": n})  # noqa: E731
        support = fill(C["support"]["split_flat" if b["n_flat"] else "split"],
                       {"name": lc_first(g["label"]), "n_up": b["n_up"], "n_down": b["n_down"],
                        "down": counted("down", b["n_down"]), "flat": counted("flat", b["n_flat"]) if b["n_flat"] else ""})
    else:
        support = C["support"]["same"]
    counts = {g["id"]: count_text(C, by[g["id"]]) for g in groups}
    return {"title": title, "support": support, "groups": [g | {"count": counts[g["id"]]} for g in groups],
            "table_caption": fill(C["table_caption"], {"client": L["estados"]["groups"][client],
                                                       "prev": ctx["prev_month_short"], "last": ctx["month_short"]})}


# Screen ----------------------------------------------------------------------------------

def texts(D: dict, lang: str, L: dict, ctx: dict) -> dict:
    E = L["estados"]
    C = E["calor"]
    variants = {g: variant(D, lang, L, ctx, g) for g in GROUPS}
    calor = {c: calor_variant(D, lang, L, ctx, c) for c in CLIENTS}
    tables = {g: state_rows(D, lang, L, g) for g in GROUPS}
    att = D["facts"]["attention"]
    first = variants["Total"]
    browser = {
        "palette": {"rise": RISE, "fall": FALL, "flat": FLAT, "breaks": BREAKS, "ink": INK, "paper": PAPER},
        "variants": {g: {k: v[k] for k in ("title", "support", "legend", "br", "br_parts", "br_at", "none_down",
                                            "key_title", "key", "tiles")}
                     for g, v in variants.items()},
        "calor": calor,
    }
    return {
        "title": first["title"],
        "support": first["support"],
        "variants": variants,
        "tiles": tile_grid(D, first),
        "ramp": [{"fill": c, "fall": i < 5} for i, c in enumerate(ramp())],
        "ticks": [{"text": signed(t, 0, lang) if t else num(0, 0, lang), "at": tick_at(t)} for t in TICKS],
        "unit": L["common"]["fmt"]["points"],
        "tables": tables,
        "groups": [{"id": g, "label": E["groups"][g]} for g in GROUPS],
        "seg": [(g, E["groups"][g]) for g in GROUPS],
        "caption": fill(E["caption"], {"prev": ctx["prev_month_short"], "last": ctx["month_short"]}),
        # "Como ler"; the first mention of the portfolio links to its entry in the glossary.
        "how_to_read": [link_term(p, "carteira", L) if i == 0 else p for i, p in enumerate(
            fill(p, {"step": points(STEP, 1, lang, L), "prev": ctx["prev_month_short"], "last": ctx["month_short"],
                     "times": num(10 * att["band_hi_q"], 0, lang)}) for p in E["how"])],
        "calor": calor,
        "calor_caption": fill(C["caption"], {"prev": ctx["prev_month_short"], "last": ctx["month_short"],
                                             "min": ctx["min_portfolio"].replace(" ", "\u00a0")}),
        "data_json": Markup(json.dumps(browser, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")),
    }
