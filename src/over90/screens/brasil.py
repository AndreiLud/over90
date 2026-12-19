"""Chapter 1, "Quanto?": the opening. The title says where the national rate stands in the series, the big
number says what it means in reais, one line under it gives the 12-month change, one support line names the
accounting rule, and the long curve (site/js/charts/long.js) shows the whole series with the periods, two
events (one on a phone), the pre-pandemic average and, under a heading that says it is there for comparison,
one panel with the Selic and unemployment on a common % scale.
The note under the chart gives the 15 to 90 day arrears, which the rule does not change. The details hold
the amounts in reais, the Banco Central's two estimates of the rule's effect, the turn of the year after the
rule, the highest level before the rule and the individuals' 15 to 90 day arrears."""

from __future__ import annotations

from ..render import change, fill, frac, link_term, money, month_short, move, num, pct, points


def _months_between(a: str, b: str) -> int:
    """Months from a to b ("2017-05" to "2026-10" is 113)."""
    return (int(b[:4]) - int(a[:4])) * 12 + int(b[5:7]) - int(a[5:7])


def _shift(key: str, n: int) -> str:
    """"2025-01" shifted by n months."""
    i = int(key[:4]) * 12 + int(key[5:7]) - 1 + n
    return f"{i // 12}-{i % 12 + 1:02d}"


def _cap(text: str) -> str:
    return text[:1].upper() + text[1:]


def _nb(text: str) -> str:
    """An amount of money never breaks across lines ("R$ 7,8 tri")."""
    return text.replace(" ", " ")


def _jump(acc: dict, rule: dict, lang: str, L: dict) -> str | None:
    """The latest turn of the year after the rule, when it rose more than any turn of the year before the
    rule did (facts.accounting_change.dec_to_jan_*); None otherwise."""
    after = acc.get("dec_to_jan_after") or []
    brk, top = acc.get("dec_to_jan_pp"), acc.get("dec_to_jan_max_before_pp")
    if not after or brk is None or top is None:
        return None
    last = max(after, key=lambda a: a["year"])
    if last["pp"] <= top:
        return None
    y1 = int(last["year"])
    return fill(rule["jump"], {
        "dec": month_short(f"{y1 - 1}-12", lang, L), "jan": month_short(f"{y1}-01", lang, L),
        "move": move(last["pp"], lang, L), "pp_break": points(brk, 1, lang, L), "pp_max": points(top, 1, lang, L),
    })


def texts(D: dict, lang: str, L: dict, ctx: dict) -> dict:
    f = D["facts"]
    B = L["brasil"]
    T = f["national"]["total"]
    PF = f["national"]["pf"]
    acc = f["accounting_change"]
    rec = T["record"]
    last = f["meta"]["last_month"]
    ms = lambda key: month_short(key, lang, L)  # noqa: E731

    # Title: a record, the highest since a month at least a year back, or a plain rise, fall or no change
    # (a change that shows as 0,0 at one decimal).
    long_since = bool(rec.get("higher_last")) and _months_between(rec["higher_last"], last) >= 12
    dirn = T["direction"]
    steady = not any(c in "123456789" for c in num(abs(T["change_pp"]), 1, lang))
    variant = ("record" if rec["is_series_high"] else
               "since" if long_since and dirn == "up" else
               "steady" if steady else
               "down" if dirn == "down" else "up")

    # One line under the number: the 12-month change in its first-mention form, with both months
    # ("Subiu 0,9 ponto em 12 meses, de 4,2% em out/2025 para 5,1% em out/2026."); "ponto" links to the glossary.
    delta = fill(B["hero_delta"], ctx | {"move": _cap(move(T["change_pp"], lang, L, span=B["in_12"]))})
    # The note under the chart: one sentence on the 15 to 90 day arrears, which the new rule does not change.
    prev_1590 = T["rate_1590"] - T["change_1590_pp"]
    note = fill(B["note_1590"], {"change": change(prev_1590, T["rate_1590"], lang, L, span=B["in_12"])})

    # Detail "the amounts and the accounting rule".
    rule = B["rule"]
    brk = acc["month"]
    values = {
        "month_short": ctx["month_short"], "rate": ctx["rate"], "break_month": ctx["break_month"],
        "break_year": ctx["break_year"], "delinquent": _nb(money(T["delinquent"], lang, L)),
        "portfolio": _nb(money(T["portfolio"], lang, L)),
        "h1_share": frac(acc["bcb_share_rise_h1_2025"], 0, lang), "dec_share": frac(acc["bcb_share_rise_dec2024_dec2025"], 0, lang),
        "dec_from": ms(_shift(brk, -1)), "dec_to": ms(_shift(brk, 11)),
    }
    rule_texts = [fill(rule["amounts"], values), fill(rule["what"], values), fill(rule["two_numbers"], values)]
    jump = _jump(acc, rule, lang, L)
    if jump:
        rule_texts.append(jump)
    pre = T.get("pre_rule_max") or {}
    if pre.get("rate") is not None and pre.get("month"):
        rule_texts.append(fill(rule["before"], values | {"pre_max": pct(pre["rate"], 1, lang), "pre_max_month": ms(pre["month"])}))
    # The individuals' 15 to 90 day arrears (moved here from the note, so the note is one sentence).
    pf_rec = PF.get("record_1590") or {}
    if pf_rec.get("is_series_high"):
        rule_texts.append(rule["pf_1590_now"])
    elif pf_rec.get("rate") is not None and pf_rec.get("month"):
        rule_texts.append(fill(rule["pf_1590_peak"], {"pf_rate": pct(pf_rec["rate"], 1, lang), "pf_month": ms(pf_rec["month"])}))
    # The two Banco Central documents, in the order of the two estimates (export.py writes them so).
    sources = acc.get("bcb_sources") or []
    links = [{"href": url, "text": fill(label, values)}
             for url, label in zip(sources, (rule["source_h1"], rule["source_dec"]))]

    read = B["read"]
    base = next((p for p in f["periods"]["list"] if p["id"] == "pre_pandemic"), f["periods"]["list"][0])
    pre_rate = pct(base["total"], 1, lang)
    return {
        "title": fill(B["title"][variant], ctx),
        "number": ctx["rate"],
        # Reais in every R$ 1.000 lent: the hero rate as shown (one decimal) times ten, so it never needs cents.
        "label": fill(B["hero_label"], {"per_1000": _nb("R$ " + num(10 * float(num(T["rate"], 1, "en")), 0, lang))}),
        "delta": link_term(delta, "ponto", L),
        "support": link_term(fill(B["support"], ctx), "regra_nova", L),
        "caption": fill(B["caption"], ctx),
        "note": link_term(note, "atraso_15_90", L),
        "how_to_read": [fill(read["lines"], {"pre_rate": pre_rate}), read["strip"],
                        fill(read["ruler"], ctx), fill(read["smooth"], ctx | {"restart": ms(_shift(brk, 11))}), read["touch"]],
        "rule": rule_texts,
        "rule_links": links,
        "table_caption": B["table_caption"],
    }
