"""Outside the count, "Como fizemos": where the numbers come from and how far they can be trusted.

Order of the screen: title and support (the check against the official series: where the rate computed here
stayed against it month by month, in Brazil, for individuals and for businesses, and whether the range of
that gap passed the alert limit of the project), a short glossary
(each term has the anchor #glossario-<id> that the other screens link to), the six periods on the same ruler
as the time charts with the events that have a source (site/js/charts/timeline.js draws the ruler; the
list of periods is written here, so it shows without JavaScript), the limits in plain words, what the test
on the past showed (each criterion against its own draw in the same months), then two closed details (the
method step by step with the check against the SGS by client type, and every event with its source) and
the source line with the date of the data.

Every number comes from site/data (facts.json, periods.json, attention.json) through the formatters.
"""

from __future__ import annotations

import re
from datetime import date
from urllib.parse import urlparse

from ..render import (change, fill, frac, join_names, money, month_long, month_range, month_short, move, num, pct,
                      period_name, points, signed)

# Glossary terms in reading order. The key is the locale key; the anchor is "glossario-" + key with "-".
GLOSSARY = ("over90", "ponto", "carteira", "grupo", "atraso_15_90", "sorteio", "regra_nova")
# Renegotiation programmes named in the limits (event ids of data/events.csv).
RENEGOTIATIONS = ("novo_desenrola_mp1355", "desenrola_3_mp1393")
SGS_GROUPS = ("total", "pf", "pj")
NBSP = "\u00a0"


UNIT = re.compile(r"(\d) (pontos?|points?|tri|bi|mi|tn|bn|mn|bilhões|bilhão|billion|milhões|million)\b|\bR\$ (?=\d)")


def nb(text: str) -> str:
    """Keeps a number with its unit on one line ("R$ 7,8 tri", "0,3 ponto")."""
    return text.replace(" ", NBSP)


def keep_units(node):
    """Every string of the screen with its numbers glued to their units, so a line never ends in "7,8"
    with "tri" on the next one."""
    if isinstance(node, str):
        return UNIT.sub(lambda m: f"{m.group(1)}{NBSP}{m.group(2)}" if m.group(1) else f"R${NBSP}", node)
    if isinstance(node, dict):
        return {k: (v if k in ("url", "id") else keep_units(v)) for k, v in node.items()}
    if isinstance(node, list):
        return [keep_units(v) for v in node]
    return node


def anchor(key: str) -> str:
    return "glossario-" + key.replace("_", "-")


def _lab(e: dict, lang: str, field: str = "label") -> str:
    return e[f"{field}_pt"] if lang == "pt" else e[f"{field}_en"]


def host(url: str) -> str:
    """"https://www.planalto.gov.br/ccivil_03/..." → "planalto.gov.br"."""
    h = urlparse(url).hostname or url
    return h[4:] if h.startswith("www.") else h


def mkey(day: str) -> str:
    return day[:7]


def period_of(periods: list[dict], key: str) -> dict | None:
    return next((p for p in periods if p["start"] <= key <= p["end"]), None)


def span(a: str, b: str, lang: str, L: dict) -> str:
    """"jun/2016 a fev/2020", "mar a out/2026"; one month alone is written once (render.month_range)."""
    return month_range(a, b, lang, L)


def long_date(day: str, lang: str, L: dict, M: dict) -> str:
    """"2026-12-16" → "16 de dezembro de 2026" / "December 16, 2026"."""
    d = date.fromisoformat(day[:10])
    return fill(M["date"], {"d": d.day, "m": L["common"]["months"][d.month - 1], "y": d.year})


def periods_list(D: dict, lang: str, L: dict, M: dict) -> list[dict]:
    """The six periods with dates, the ruler tone and the event that opened each one."""
    events = {e["event_id"]: e for e in D["periods"]["events"]}
    out = []
    for k, p in enumerate(D["periods"]["periods"]):
        ev = events.get(p.get("starts_with_event") or "")
        out.append({
            "id": p["id"], "tone": k % 2, "name": period_name(p, lang, L),
            "dates": (fill(M["periods"]["since"], {"start": month_short(p["start"], lang, L)}) if p.get("open")
                      else span(p["start"], p["end"], lang, L)),
            "start": ({"label": _lab(ev, lang), "url": ev["source_url"], "host": host(ev["source_url"])} if ev else None),
            "first": k == 0,
        })
    return out


def events_by_period(D: dict, lang: str, L: dict) -> list[dict]:
    """Every event with a source, grouped by the period of its first day (events outside the data window
    go to the nearest end)."""
    periods = D["periods"]["periods"]
    groups = [{"name": period_name(p, lang, L), "dates": span(p["start"], p["end"], lang, L), "events": []} for p in periods]
    for e in sorted(D["periods"]["events"], key=lambda e: e["start_date"]):
        key = mkey(e["start_date"])
        p = period_of(periods, key)
        k = periods.index(p) if p else (0 if key < periods[0]["start"] else len(periods) - 1)
        end = mkey(e["end_date"]) if e.get("end_date") else None
        groups[k]["events"].append({
            "when": span(key, end, lang, L) if end and end != key else month_short(key, lang, L),
            "label": _lab(e, lang), "detail": _lab(e, lang, "detail"),
            "url": e["source_url"], "host": host(e["source_url"]),
        })
    return [g for g in groups if g["events"]]


def of100(share, lang: str) -> str:
    """A fraction as "of every 100" (0.6514 → "65"); empty when the backtest has no value."""
    return "" if share is None else num(100 * share, 0, lang)


def shift(key: str, n: int) -> str:
    """"2025-01" shifted by n months ("2024-12" for -1)."""
    i = int(key[:4]) * 12 + int(key[5:7]) - 1 + n
    return f"{i // 12}-{i % 12 + 1:02d}"

def shows(v: float, lang: str) -> bool:
    """True when v does not round to zero at one decimal (0.0046 → False)."""
    return any(c in "123456789" for c in num(abs(v), 1, lang))

def sgs_gaps(sgs: dict) -> dict:
    """The gap to the official series (rate here minus SGS, in points) of each group, month by month: the
    lowest (furthest below) and the highest (furthest above), the range between them and the alert of the
    pipeline (sql/07_sgs_validation.sql: the range above config sgs_range_alert_pp)."""
    out = {}
    for g in SGS_GROUPS:
        s = sgs.get(g)
        if not s:
            continue
        out[g] = {"lo": s["min_diff_pp"], "hi": s["max_diff_pp"], "alert": bool(s.get("alert")),
                  "range": s.get("range_pp", s["max_diff_pp"] - s["min_diff_pp"])}
    return out

def sgs_texts(gaps: dict, v: dict, lang: str, L: dict, M: dict) -> dict:
    """Title variant, support, the limit on the official series and the tail of the validation step, all from
    the gaps. One measure carries the alert limit everywhere on this screen: the range of the gap, from the
    month the rate here was furthest below the official series to the month it was furthest above (the
    pipeline's alert). The update step names its own use of the same value (one month against the mean of
    the 12 before it)."""
    Sg = M["sgs"]
    pts = lambda x: points(x, 1, lang, L)  # noqa: E731
    groups = [g for g in SGS_GROUPS if g in gaps]
    alerted = [g for g in groups if gaps[g]["alert"]]
    where = lambda gs: join_names([Sg["groups_in"][g] for g in gs], lang, L)  # noqa: E731
    kind = ("all" if len(alerted) == len(SGS_GROUPS) else "some" if alerted
            else "none" if len(groups) == len(SGS_GROUPS) else None)
    out = {"title": kind or "none", "title_groups": where(alerted) if alerted else "",
           "support": None, "limit": None, "tail": None}

    # Support: where each group's rate stayed against the official series, then the verdict of the alert.
    def band(g: dict) -> str:
        lo_on, hi_on = g["lo"] < 0 and shows(g["lo"], lang), g["hi"] > 0 and shows(g["hi"], lang)
        if lo_on and hi_on:
            return fill(Sg["range"]["both"], {"below": pts(g["lo"]), "above": pts(g["hi"])})
        if lo_on:
            return fill(Sg["range"]["below"], {"far": pts(g["lo"])})
        if hi_on:
            return fill(Sg["range"]["above"], {"far": pts(g["hi"])})
        return Sg["range"]["same"]
    # The support stays plain: Brazil's band only, and a pointer to the limits for the other groups
    # (readers lost the thread in a sentence with every group's band).
    if groups and kind and "total" in gaps:
        tb = band(gaps["total"])
        key = "same" if tb == Sg["range"]["same"] else "band"
        out["support"] = fill(M["support_simple"][key], {"brasil": tb, "limits_h": M["limits"]["h"]})

    # The limit names the measure and gives each group's range (groups with the same rounded range together);
    # a range that rounds to the limit itself reads "more than" it (with the alert) or "at most" it (without).
    Lm = M["limits"]["sgs"]
    if alerted:
        alert = v["alert_pp"]
        def size(g: dict) -> str:
            shown, shown_v = pts(g["range"]), float(num(g["range"], 1, "en"))
            if g["alert"] and shown_v <= alert:
                return fill(Sg["over"], {"size": shown})
            if not g["alert"] and shown_v >= alert:
                return fill(Sg["at_most"], {"size": pts(alert)})
            return shown
        by_size: dict[str, list[str]] = {}
        for g in groups:
            by_size.setdefault(size(gaps[g]), []).append(g)
        ranges = join_names([f"{k} {where(gs)}" for k, gs in by_size.items()], lang, L)
        out["limit"] = {"lead": Lm["lead"][kind], "text": fill(Lm["text"], v | {"ranges": ranges}) + " " + Lm["series"]}

    tails = M["steps"]["validation"]["tail"]
    out["tail"] = (fill(tails["moved"], v | {"groups": where(alerted)}) if alerted else fill(tails["steady"], v))
    return out

def january_jump(acc: dict, text: str, lang: str, L: dict) -> str | None:
    """The latest turn of the year after the rule, when it rose more than any turn of the year before the
    rule did (facts.accounting_change.dec_to_jan_*, as the brasil detail says it); None otherwise."""
    after = acc.get("dec_to_jan_after") or []
    brk, top = acc.get("dec_to_jan_pp"), acc.get("dec_to_jan_max_before_pp")
    if not after or brk is None or top is None:
        return None
    last = max(after, key=lambda a: a["year"])
    if last["pp"] <= top:
        return None
    y1 = int(last["year"])
    return fill(text, {"dec": month_short(f"{y1 - 1}-12", lang, L), "jan": month_short(f"{y1}-01", lang, L),
                       "move": move(last["pp"], lang, L), "pp_break": points(brk, 1, lang, L),
                       "pp_max": points(top, 1, lang, L)})

def texts(D: dict, lang: str, L: dict, ctx: dict) -> dict:
    M = L["metodo"]
    f = D["facts"]
    T = f["national"]["total"]
    att = f["attention"]
    sgs = f["sgs"]
    bt = f["backtest"]["main"]
    acc = f["accounting_change"]
    v = dict(ctx)
    v["min_portfolio"] = nb(ctx["min_portfolio"])

    # Values only this screen uses.
    v.update({
        # Reais in every R$ 1.000 lent: the rate as shown (one decimal) times ten, so it never needs cents.
        "per1000": num(10 * float(num(T["rate"], 1, "en")), 0, lang),
        "change_example": change(T["prev_rate"], T["rate"], lang, L),
        "portfolio": nb(money(T["portfolio"], lang, L)),
        "rate_1590": pct(T["rate_1590"], 1, lang),
        "cuts": num(att["cuts"], 0, lang), "eligible": num(att["eligible"], 0, lang),
        "min_obs": num(att["min_band_obs"], 0, lang),
        "over_in_10": num(10 * (1 - att["band_hi_q"]), 0, lang),
        "lead100": of100((bt.get("leading") or {}).get("precision"), lang),
        "rule100": of100((bt.get("rule") or {}).get("precision"), lang),
        # Each criterion against its own draw in the same months (facts.backtest.main.draw_<k>).
        "lead_draw100": of100(bt.get("draw_leading"), lang),
        "rule_draw100": of100(bt.get("draw_rule"), lang),
        "sgs_alert": nb(points(f["meta"]["sgs_alert_pp"], 1, lang, L)), "alert_pp": f["meta"]["sgs_alert_pp"],
        # The Banco Central's estimate covers December before the rule to the December after it.
        "dec_from": month_short(shift(acc["month"], -1), lang, L), "dec_to": month_short(shift(acc["month"], 11), lang, L),
        "reclass_12m": num(f["reclassification"]["events_12m"], 0, lang),
        "last_long": month_long(f["meta"]["last_month"], lang, L),
    })
    ci = bt.get("ci") or {}
    v.update({"ci_level": frac(ci.get("level", 0.9), 0, lang), "ci_block": num(ci.get("block_months", 12), 0, lang),
              "ci_reps": num(ci.get("replications", 0), 0, lang)})
    sens = D["attention"].get("sensitivity") or []
    factors = [r[k] for r in sens for k in ("portfolio_factor", "threshold_factor")]
    v["sens_delta"] = frac(max(abs(x - 1) for x in factors), 0, lang) if factors else ""
    sel = f["associations"]["selic"]["total"]
    v["shifts"] = num(sel.get("shifts") or 0, 0, lang)

    # The check against the official series: title variant, support, a limit and the validation step.
    official = sgs_texts(sgs_gaps(sgs), v, lang, L, M)

    # Glossary.
    G = M["glossary"]["terms"]
    glossary = [{"id": anchor(k), "term": G[k]["term"], "text": fill(G[k]["text"], v)} for k in GLOSSARY]

    # Six periods: lead with the rule that cuts them, the ruler (chart), the list.
    P = M["periods"]
    plist = periods_list(D, lang, L, M)
    n_events = len(D["periods"]["events"])
    pv = v | {"n_events": num(n_events, 0, lang), "n_periods": num(len(plist), 0, lang)}
    periods = {
        "h": fill(P["h"], pv), "lead": fill(P["lead"], pv), "caption": fill(P["caption"], pv),
        "entries": plist, "first_tag": P["first_tag"], "starts": P["starts"],
        "list_label": P["list_label"],
        "js": {"label": fill(P["chart_label"], pv), "hint_fine": P["hint_fine"], "hint_touch": P["hint_touch"],
               "keys": P["keys"], "source": P["source_at"], "on_charts": P["on_charts"]},
    }

    # Limits in plain words. A limit whose data is missing is left out.
    Lm = M["limits"]
    events = {e["event_id"]: e for e in D["periods"]["events"]}
    reneg = [events[k] for k in RENEGOTIATIONS if k in events]
    gradual = fill(Lm["gradual"]["text"], v)
    jump = january_jump(acc, Lm["gradual"]["jump"], lang, L)
    limits = [official["limit"]] if official["limit"] else []
    limits += [{"lead": Lm["gradual"]["lead"], "text": f"{gradual} {jump}" if jump else gradual},
              {"lead": Lm["revised"]["lead"], "text": fill(Lm["revised"]["text"], v)},
              {"lead": Lm["head_office"]["lead"], "text": fill(Lm["head_office"]["text"], v)},
              {"lead": Lm["reclass"]["lead"],
               "text": fill(Lm["reclass"]["text"], v) if f["reclassification"].get("events_12m") else Lm["reclass"]["text_none"]}]
    if len(reneg) == 2:
        rv = v | {"first": _lab(reneg[0], lang), "first_month": month_short(mkey(reneg[0]["start_date"]), lang, L),
                  "second": _lab(reneg[1], lang), "second_month": month_short(mkey(reneg[1]["start_date"]), lang, L)}
        limits.append({"lead": Lm["renegotiation"]["lead"], "text": fill(Lm["renegotiation"]["text"], rv)})
    else:
        limits.append({"lead": Lm["renegotiation"]["lead"], "text": Lm["renegotiation"]["text_plain"]})
    if sens:
        limits.append({"lead": Lm["sensitivity"]["lead"], "text": fill(Lm["sensitivity"]["text"], v)})
    limits.append({"lead": Lm["association"]["lead"], "text": Lm["association"]["text"]})

    # What the test on the past showed, in one sentence: the arrears of 15 to 90 days and the list rule,
    # each against its own draw in the same months, with the verdict of the 90% interval of the difference
    # (facts.backtest.main.<k>_minus_draw); each part only when the backtest has its numbers.
    Tt = M["test"]
    parts = []
    lead_dir, rule_dir = bt.get("leading_minus_draw"), bt.get("rule_minus_draw")
    if v["lead100"] and v["lead_draw100"] and lead_dir in Tt["leading"]:
        parts.append(fill(Tt["leading"][lead_dir], v))
    if v["rule100"] and v["rule_draw100"] and rule_dir in Tt["rule"]:
        parts.append(fill(Tt["rule"][rule_dir], v))
    test = None
    if parts:
        tpl = Tt["sentence"] if len(parts) == 2 else Tt["sentence_one"]
        test = {"lead": Tt["lead"], "link": Tt["link"], "text": fill(tpl, v | {"lead": parts[0], "rule": parts[-1]})}

    # Method step by step (closed): the check against the SGS by client type comes before the updates,
    # with its table; the accounting step links to the Banco Central's note.
    S = M["steps"]
    bcb = (f["accounting_change"].get("bcb_sources") or [None])[0]
    steps = []
    for k in ("source", "rate", "change", "range", "periods", "lags", "accounting", "test", "list"):
        step = {"lead": S[k]["lead"], "text": fill(S[k]["text"], v)}
        if k == "accounting" and bcb:
            step["link"] = {"url": bcb, "text": S[k]["link"]}
        steps.append(step)
    V = S["validation"]
    rows = [{"name": V["groups"][g], "min": signed(sgs[g]["min_diff_pp"], 1, lang),
             "max": signed(sgs[g]["max_diff_pp"], 1, lang), "mean": signed(sgs[g]["mean_diff_pp"], 1, lang)}
            for g in SGS_GROUPS if g in sgs]
    codes = {f"sgs_{g}": str(c) for g, c in sgs["codes"].items()}
    steps.append({"lead": V["lead"], "text": fill(V["text"], v | codes | {"tail": official["tail"]}),
                  "table": {"caption": V["caption"], "cols": V["cols"], "rows": rows, "label": V["label"]} if rows else None})
    steps.append({"lead": S["update"]["lead"], "text": fill(S["update"]["text"], v)})

    # Source line with the date of the data (and of the file, when the pipeline gives it).
    published = f["meta"].get("source_published")
    updated = (fill(M["source"]["updated_on"], v | {"date": long_date(published, lang, L, M)}) if published
               else fill(M["source"]["updated_month"], v))
    source_line = fill(M["source"]["line"], v)

    return keep_units({
        "title": fill(M["title"][official["title"]], v | {"groups": official["title_groups"]}),
        "support": official["support"] or "",
        "glossary": {"h": M["glossary"]["h"], "terms": glossary},
        "periods": periods,
        "limits": {"h": M["limits"]["h"], "entries": limits},
        "test": test,
        "steps_button": M["steps_button"],
        "events_button": fill(M["events_button"], pv),
        "steps": steps,
        "events": events_by_period(D, lang, L), "events_note": M["events_note"],
        "source_line": source_line, "updated": updated, "code": M["code"],
        "powerbi_title": M["powerbi_title"], "powerbi_text": M["powerbi_text"],
    })
