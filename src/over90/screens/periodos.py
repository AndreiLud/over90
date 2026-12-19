"""Chapter 2, "Quem piorou mais?": individuals against businesses, before the pandemic and now. The title
names who got worse, the support gives the average rate of both client types from and to, and the slope
chart (site/js/charts/periods.js) joins the average of the first period to the average of the latest one,
two columns only. The periods in between are in the table, written here, so it also shows without
JavaScript; "Como ler" points to the month by month curve of chapter 1. The title variant also goes to the page
(data-variant on the title), so the chart gives the thicker line and the bold name to the client type the
title talks about."""

from __future__ import annotations

from markupsafe import Markup, escape

from ..render import fill, month_range, num, period_name, pct, pp
from . import SCREENS


def _range(p: dict, lang: str, L: dict) -> str:
    """Months of a period: "jun/2016 a fev/2020"; within one year "mar a out/2026" / "Mar to Oct 2026"."""
    return month_range(p["start"], p["end"], lang, L)


def _shown(v: float) -> float:
    """The value as the page shows it, with one decimal."""
    return float(num(v, 1, "en").replace("−", "-").replace(",", ""))


def _with_link(template: str, values: dict, key: str, href: str, label: str) -> Markup:
    """The sentence with the placeholder {key} replaced by a link (the rest filled and escaped)."""
    before, _, after = template.partition("{" + key + "}")
    link = Markup('<a href="{}">{}</a>').format(href, label)
    return escape(fill(before, values)) + link + escape(fill(after, values))


def _variant(d_pf: float, d_pj: float) -> str:
    """Who got worse, for the title: "both" when the smaller rise is at least half the larger one; "pf" or
    "pj" when one rose much more ("sobretudo"), "pf_only" or "pj_only" when the other did not rise."""
    hi, lo = max(d_pf, d_pj), min(d_pf, d_pj)
    if _shown(hi) <= 0:
        return "none"
    if _shown(lo) > 0 and lo >= hi / 2:
        return "both"
    who = "pf" if d_pf >= d_pj else "pj"
    return who if _shown(lo) > 0 else f"{who}_only"


def texts(D: dict, lang: str, L: dict, ctx: dict) -> dict:
    f = D["facts"]
    P = L["periodos"]
    R = P["read"]
    plist = f["periods"]["list"]
    meta = {p["id"]: p for p in D["periods"]["periods"]}
    # The left column is the period before the pandemic (found by id), the right one the latest period.
    k0 = next((i for i, p in enumerate(plist) if p["id"] == "pre_pandemic"), 0)
    cols = plist[k0:]
    first, last = cols[0], cols[-1]
    d_pf, d_pj = last["pf"] - first["pf"], last["pj"] - first["pj"]
    variant = _variant(d_pf, d_pj)

    values = {
        "pf_from": pct(first["pf"], 1, lang), "pf_to": pct(last["pf"], 1, lang), "pf_change": pp(d_pf, 1, lang, L),
        "pj_from": pct(first["pj"], 1, lang), "pj_to": pct(last["pj"], 1, lang), "pj_change": pp(d_pj, 1, lang, L),
        "first_range": _range(first, lang, L), "last_range": _range(last, lang, L),
        "pf_month": pct(f["national"]["pf"]["rate"], 1, lang),
    }
    v = ctx | values

    # Como ler: the rate, how to read the two columns, where the periods in between went, why a column is an
    # average, the accounting rule, the rounding (only when it shows), how to use the chart.
    read = [R["rate"], fill(R["lines"], v)]
    n_middle = len(cols) - 2
    if n_middle > 0:
        brasil = next(s["n"] for s in SCREENS if s["id"] == "brasil")
        chapter = fill(R["chapter"], {"n": num(brasil, 0, lang)})
        read.append(_with_link(R["middle_one" if n_middle == 1 else "middle_many"], {"n_middle": num(n_middle, 0, lang)},
                               "chapter", "#brasil", chapter))
    read.append(fill(R["average"], v))
    acc = f["accounting_change"]["month"]
    if last["start"] >= acc:
        read.append(fill(R["rule_all"], v))
    elif last["end"] >= acc:
        read.append(fill(R["rule_part"], v))
    # A change shown in points can differ from the difference of the two rounded rates (2,8% to 3,0% is
    # +0,3 ponto when the rates are 2,75% and 3,03%); say so only when it happens.
    off = [(a, b) for a, b in ((first["pf"], last["pf"]), (first["pj"], last["pj"]))
           if abs(_shown(b) - _shown(a) - _shown(b - a)) > 1e-9]
    if off:
        a, b = off[0]
        read.append(fill(R["rounding"], {"from": pct(a, 1, lang), "to": pct(b, 1, lang), "change": pp(b - a, 1, lang, L)}))
    read.append(R["touch"])

    rows = [{
        "name": period_name(meta.get(p["id"], p), lang, L),
        "dates": _range(p, lang, L),
        "months": P["month_one"] if p["months"] == 1 else fill(P["months_n"], {"n": num(p["months"], 0, lang)}),
        "pf": pct(p["pf"], 1, lang), "pj": pct(p["pj"], 1, lang), "total": pct(p["total"], 1, lang),
    } for p in plist]

    return {
        "title": fill(P["title"][variant], v),
        "support": fill(P["support"], v),
        "caption": fill(P["caption"], v),
        "read": read,
        "method": R["method"],
        "table_caption": P["table_caption"],
        "table_rows": rows,
        "variant": variant,
    }
