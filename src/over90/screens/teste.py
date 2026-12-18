"""Chapter 9, "A lista funciona?": the test of the list's rule on the past. Three criteria flag credit
groups month by month (the list's rule, the same rule on arrears of 15 to 90 days, and the groups with the
highest rates); the chart (site/js/charts/backtest.js) shows how many of every 100 flagged groups had a
higher delinquency rate a year later, each against its own draw in the same months (the share of all
tracked groups that got worse in each month, weighted by the groups that criterion flagged that month).
Each criterion's verdict comes from the 90% interval of its difference to that draw
(facts.backtest.main.ci.metrics.<k>_minus_draw); the same rule is in backtest.js, so the title, the red bar
and the words beside the bars always agree.

Every number in a sentence comes from facts.json through the formatters. The details (how to read, the
data table, the results by period and in the recent years) are written here, so they show without
JavaScript."""

from __future__ import annotations

from markupsafe import Markup

from ..render import MIN_PERIOD_MONTHS, fill, join_names, link_term, money, month_short, num, period_name, pp, signed

KEYS = ("leading", "rule", "baseline")      # order on ties; the chart sorts by hit rate
DIFF = {k: f"{k}_minus_draw" for k in KEYS}
RECENT = ("recent_2024", "recent_2025")


def verdict(d: dict | None) -> str | None:
    """"above", "below" or "tie" from the interval of a difference to the draw; None without one."""
    if not d or d.get("low") is None or d.get("high") is None:
        return None
    return "above" if d["low"] > 0 else "below" if d["high"] < 0 else "tie"


def draw_of(bt: dict, k: str) -> float | None:
    """The same-month draw of criterion k (facts.backtest.<window>.draw_<k>, or its ci estimate)."""
    v = bt.get(f"draw_{k}")
    if v is None:
        v = ((bt.get("ci") or {}).get("metrics", {}).get(f"draw_{k}") or {}).get("estimate")
    return v


def lead_key(bt: dict) -> str | None:
    """The criterion the title talks about (the red bar): the one with the highest hit rate, if it beat its
    draw; the leading signal must also beat the list's rule. None otherwise. Same rule as backtest.js."""
    M = bt["ci"]["metrics"]
    prec = {k: bt[k]["precision"] for k in KEYS if bt.get(k) and bt[k].get("precision") is not None}
    if not prec:
        return None
    top = max(prec, key=prec.get)                     # the first of KEYS on a tie, as in backtest.js
    if verdict(M.get(DIFF[top])) != "above":
        return None
    if top == "leading" and "rule" in prec and verdict(M.get("leading_minus_rule")) != "above":
        return None
    return top


NBSP = " "


def glue(text: str) -> str:
    """Words next to a number never break apart in a table cell: "Atraso de 15 a 90 dias" keeps
    "de 15 a 90 dias" on one line (the same rule as chunks() in backtest.js)."""
    words = text.split(" ")
    out = []
    for i, w in enumerate(words):
        if out and (any(c.isdigit() for c in w) or any(c.isdigit() for c in words[i - 1])):
            out[-1] += NBSP + w
        else:
            out.append(w)
    return " ".join(out)


def tail(text: str) -> str:
    """A table sub-line that may wrap on a phone only before its last word and number: "5.977 de 9.176" can
    become "5.977" over "de 9.176", never "5.977 de" over "9.176"."""
    head, _, last = text.rpartition(" ")
    return f"{head}{NBSP}{last}" if head else text


def _per100(f, lang: str) -> str:
    """A fraction as "in every 100" with one decimal: 0.65137 → "65,1"."""
    return num(100 * f, 1, lang)


def _tenths(q: float, lang: str) -> dict:
    """ci level 0.9 → {"level": "9", "of": "10"}; 0.95 → {"level": "95", "of": "100"}."""
    if abs(q * 10 - round(q * 10)) < 1e-9:
        return {"level": num(q * 10, 0, lang), "of": num(10, 0, lang)}
    return {"level": num(q * 100, 0, lang), "of": num(100, 0, lang)}


def _months_between(a: str, b: str) -> int:
    ya, ma = map(int, a.split("-"))
    yb, mb = map(int, b.split("-"))
    return (yb - ya) * 12 + (mb - ma)


def _count(n: int, P: dict, lang: str) -> str:
    words = P["count"]
    return words[n] if 0 <= n < len(words) else num(n, 0, lang)


def _rows(bt: dict, X: dict) -> list[dict]:
    """The three criteria in chart order (highest hit rate first; no hit rate last)."""
    M = bt["ci"]["metrics"]
    rows = []
    for k in KEYS:
        m = bt.get(k) or {}
        d = M.get(DIFF[k]) or {}
        rows.append({"key": k, "name": X["names"][k], "m": m, "prec": m.get("precision"), "draw": draw_of(bt, k),
                     "d": d, "v": verdict(d)})
    return sorted(rows, key=lambda r: -1 if r["prec"] is None else -r["prec"])


def _support(X: dict, L: dict, who_key: str, values: dict) -> Markup:
    """The support line with its glossary links: the criterion (the arrears of 15 to 90 days, also when the
    sentence calls it "esse atraso") and the draw."""
    text = fill(X["support"], values)
    forms = L["common"]["terms"]["atraso_15_90"]
    if who_key in ("leading", "none"):
        forms = f"{forms}|{X['who'][who_key]}"
    return link_term(link_term(text, "atraso_15_90", L, forms), "sorteio", L)


def _read(bt: dict, rows: list[dict], lang: str, L: dict, f: dict, span: int) -> dict:
    X = L["teste"]
    R = X["read"]
    ci = bt["ci"]
    lvl = _tenths(ci["level"], lang)
    start, end = month_short(bt["start"], lang, L), month_short(bt["end"], lang, L)
    q = _tenths(f["attention"]["band_hi_q"], lang)
    diffs = []
    for r in rows:
        d = r["d"]
        if r["v"] is None or d.get("estimate") is None:
            continue
        diffs.append(fill(R["diff_item"], {
            "name": r["name"], "diff": pp(100 * d["estimate"], 1, lang, L),
            "lo": signed(100 * d["low"], 1, lang), "hi": signed(100 * d["high"], 1, lang),
            "verdict": X["verdict"][r["v"]][:1].upper() + X["verdict"][r["v"]][1:]}))
    bars = link_term(link_term(fill(R["bars"], {"start": start, "end": end}), "grupo", L), "over90", L)
    return {
        "bars": bars,
        "draw": link_term(R["draw"], "sorteio", L),
        "criteria_h": R["criteria_h"],
        "criteria": [{"name": X["names"][k], "text": fill(R["criteria"][k], {
            "span": num(span, 0, lang), "q_hi": q["level"], "q_of": q["of"]})} for k in ("rule", "leading", "baseline")],
        "verdict_h": R["verdict_h"],
        "verdict": fill(R["verdict"], {"reps": num(ci["replications"], 0, lang), "block": num(ci["block_months"], 0, lang)} | lvl),
        "diffs": diffs,
        "groups": fill(R["groups"], {"min_portfolio": money(f["attention"]["min_portfolio"], lang, L)}),
        "use": R["use"],
    }


def _table(bt: dict, rows: list[dict], lead: str | None, lang: str, L: dict) -> dict:
    X = L["teste"]
    T = X["table"]
    ci = bt["ci"]
    out = []
    for r in rows:
        m, d = r["m"], r["d"]
        if r["prec"] is None:
            continue
        has_d = d.get("estimate") is not None
        out.append({
            "name": glue(r["name"]), "lead": r["key"] == lead,
            "per100": _per100(r["prec"], lang),
            "of": tail(fill(T["of"], {"hits": num(m["hits"], 0, lang), "flagged": num(m["flagged"], 0, lang)})),
            "draw": _per100(r["draw"], lang) if r["draw"] is not None else "",
            "diff": signed(100 * d["estimate"], 1, lang) if has_d else "",
            "range": tail(fill(T["range"], {"lo": signed(100 * d["low"], 1, lang), "hi": signed(100 * d["high"], 1, lang)}))
            if has_d and d.get("low") is not None else "",
        })
    return {
        "caption": fill(T["caption"], {"start": month_short(bt["start"], lang, L), "end": month_short(bt["end"], lang, L),
                                       "reps": num(ci["replications"], 0, lang)} | _tenths(ci["level"], lang)),
        "label": T["label"], "cols": T["cols"], "rows": out, "note": T["note"],
    }


def _by_period(D: dict, lang: str, L: dict) -> dict:
    """Each criterion against its own draw in the same months, period by period."""
    X = L["teste"]
    P = X["periods"]
    f = D["facts"]
    meta = {p["id"]: p for p in D["periods"]["periods"]}
    pname = lambda pid: period_name(meta[pid], lang, L) if pid in meta else pid  # noqa: E731
    valid = [p for p in f["periods"]["backtest_by_period"]
             if p.get("precision_leading") is not None and draw_of(p, "leading") is not None]
    if not valid:
        return {}
    up = lambda p, k: p.get(f"precision_{k}") is not None and draw_of(p, k) is not None \
        and p[f"precision_{k}"] > draw_of(p, k)  # noqa: E731
    down = lambda p, k: p.get(f"precision_{k}") is not None and draw_of(p, k) is not None \
        and p[f"precision_{k}"] < draw_of(p, k)  # noqa: E731
    above = [p for p in valid if up(p, "leading")]
    n, k = len(valid), len(above)
    lc = X["names_lc"]["leading"]
    name = lc[:1].upper() + lc[1:]        # "O atraso de 15 a 90 dias" at the start of a sentence
    which = "all" if k == n else "none" if k == 0 else "some"
    sentences = [fill(P["lead"][which], {"name": name, "n": _count(n, P, lang), "k": _count(k, P, lang)})]
    for p in valid:
        if not down(p, "leading"):
            continue
        when = P["when"].get(p["period"]) or fill(P["when_other"], {"name": pname(p["period"])})
        dl = _per100(draw_of(p, "leading"), lang)
        if down(p, "rule"):
            dr = _per100(draw_of(p, "rule"), lang)
            sentences.append(fill(P["below"]["both"], {
                "when": when, "lead": _per100(p["precision_leading"], lang), "rule": _per100(p["precision_rule"], lang),
                "draws": dl if dl == dr else join_names([dl, dr], lang, L)}))
        else:
            sentences.append(fill(P["below"]["one"], {"when": when, "lead": _per100(p["precision_leading"], lang), "draw": dl}))
    rows = []
    for p in valid:
        cells = []
        for key in KEYS:
            v, dv = p.get(f"precision_{key}"), draw_of(p, key)
            word, _, rest = P["cell_draw"].partition("{value}")   # "sorteio {value}": the word hides on a phone
            cells.append({"v": _per100(v, lang) if v is not None else "", "up": up(p, key),
                          "word": word if dv is not None else "",
                          "draw": _per100(dv, lang) + rest if dv is not None else ""})
        rows.append({
            "name": pname(p["period"]),
            "months": fill(P["month_one" if p["months"] == 1 else "months"], {"n": num(p["months"], 0, lang)}),
            "cells": cells,
        })
    notes = [P["no_range"]] + [fill(P["short"], {"name": pname(p["period"]), "n": num(p["months"], 0, lang),
                                                 "last": month_short(p["last"], lang, L)})
                               for p in valid if p["months"] < MIN_PERIOD_MONTHS]
    return {"h": P["by_period_h"], "lead": " ".join(sentences), "caption": P["table_caption"], "label": P["table_label"],
            "cols": [P["col_period"]] + [glue(X["names"][key]) for key in KEYS],
            "rows": rows, "notes": notes}


def _best(r: dict) -> tuple[str, float] | None:
    prec = [(k, r[k]["precision"]) for k in KEYS if r.get(k) and r[k].get("precision") is not None]
    return max(prec, key=lambda kv: kv[1]) if prec else None


def _recent(D: dict, lang: str, L: dict) -> dict:
    """The recent years left out of the main test: how many groups got worse, and the best criterion
    against its own draw in the same months."""
    X = L["teste"]
    P = X["periods"]
    f = D["facts"]
    years = [r for r in (f["backtest"].get(k) for k in RECENT)
             if r and r.get("base_rate") is not None and _best(r) and draw_of(r, _best(r)[0]) is not None]
    if not years:
        return {}
    y = [r["start"][:4] for r in years]
    out = fill(P["recent_out"], {"start": month_short(years[0]["start"], lang, L), "end": month_short(years[-1]["end"], lang, L),
                                 "break_month": month_short(f["accounting_change"]["month"], lang, L)})
    best = [_best(r) for r in years]
    if len(years) == 1:
        return {"h": fill(P["recent_h_one"], {"y1": y[0]}), "text": " ".join([out, fill(P["recent_one"], {
            "y1": y[0], "b1": _per100(years[0]["base_rate"], lang),
            "best1": X["names_lc"][best[0][0]], "p1": _per100(best[0][1], lang),
            "d1": _per100(draw_of(years[0], best[0][0]), lang)})])}
    r1, r2 = years[0], years[1]
    majority = all(r["base_rate"] > 0.5 for r in (r1, r2))
    all_above = all(r.get(f"{k}_vs_draw") == "above" for r in (r1, r2) for k in KEYS)
    vals = {"y1": y[0], "y2": y[1], "b1": _per100(r1["base_rate"], lang), "b2": _per100(r2["base_rate"], lang),
            "best1": X["names_lc"][best[0][0]], "p1": _per100(best[0][1], lang),
            "d1": _per100(draw_of(r1, best[0][0]), lang),
            "best2": X["names_lc"][best[1][0]], "p2": _per100(best[1][1], lang),
            "d2": _per100(draw_of(r2, best[1][0]), lang)}
    text = [out, fill(P["recent_draw"]["majority" if majority else "plain"], vals),
            fill(P["recent_best"]["all_above" if all_above else "plain"], vals)]
    return {"h": fill(P["recent_h"], vals), "text": " ".join(text)}


def _mean(D: dict, rows: list[dict], lang: str, L: dict) -> dict:
    X = L["teste"]
    P = X["periods"]
    items = [fill(P["mean_item"], {"name": r["name"], "value": pp(r["m"]["mean_change_after_pp"], 1, lang, L)})
             for r in rows if r["m"].get("mean_change_after_pp") is not None]
    return {"h": P["mean_h"], "text": P["mean"], "entries": items} if items else {}


def texts(D: dict, lang: str, L: dict, ctx: dict) -> dict:
    X = L["teste"]
    f = D["facts"]
    bt = f["backtest"]["main"]
    rows = _rows(bt, X)
    lead = lead_key(bt)
    any_above = any(r["v"] == "above" for r in rows)
    variant = lead or ("close" if any_above else "none")
    who = lead or "none"
    subject = bt.get(lead or "leading") or {}
    hits, base = subject.get("precision"), draw_of(bt, lead or "leading")
    y0, y1 = bt["start"][:4], bt["end"][:4]
    support = "" if hits is None or base is None else _support(X, L, who, {
        "who": X["who"][who], "years": fill(X["years"]["one" if y0 == y1 else "span"], {"y0": y0, "y1": y1}),
        "hits": num(100 * hits, 0, lang), "base": num(100 * base, 0, lang)})
    start, end = month_short(bt["start"], lang, L), month_short(bt["end"], lang, L)
    span = _months_between(f["meta"]["prev_month"], f["meta"]["last_month"])
    P = X["periods"]
    return {
        "title": X["title"][variant],
        "support": support,
        "caption": fill(X["caption"], {"start": start, "end": end}),
        "note": link_term(fill(X["note"], {"end": end}), "regra_nova", L),
        "lead": lead or "",
        "read": _read(bt, rows, lang, L, f, span),
        "table": _table(bt, rows, lead, lang, L),
        "period_button": P["button"],
        "by_period": _by_period(D, lang, L),
        "recent": _recent(D, lang, L),
        "mean": _mean(D, rows, lang, L),
        "revised": P["revised"],
    }
