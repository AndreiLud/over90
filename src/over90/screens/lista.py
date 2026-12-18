"""Chapter 8, "Quem olhar agora?": the share of the tracked credit groups on the watch list, month by
month; the groups with the most balance in overdue contracts above their normal (cards right under the
chart, left out the groups whose clients moved between bands); one row of detail buttons whose third is
the full list with a state filter; and the bridge to the test.

Every number in a sentence comes from facts.json (dates of events and labels from periods.json and
labels.json). The cards and the full list are written here from attention.json, so they also show
without JavaScript; site/js/charts/watchgroups.js only filters and pages the full list."""

from __future__ import annotations

import unicodedata

from ..render import across_rule, change, fill, frac, lc_first, money, month_short, num, pct, points, signed

N_CARDS = 6            # cards on a wide screen
N_CARDS_PHONE = 3      # cards under 600 px (the others are hidden by styles/screens/lista.css)
EVENT_ID = "novo_desenrola_mp1355"   # the event marked on the chart (periods.json events)
LOW_SHARE = 0.05       # the low after the peak is told only when the share went below this
SMALL = 1e6            # amounts below this read "menos de R$ 1 mi" (money() would write raw reais)
TENTH = 0.1            # the smallest change one decimal shows: a rise below half of it reads "subiu menos de 0,1 ponto"


def _months_between(a: str, b: str) -> int:
    ya, ma = map(int, a.split("-"))
    yb, mb = map(int, b.split("-"))
    return (yb - ya) * 12 + (mb - ma)


def _tenths(q: float, lang: str) -> dict:
    """band_hi_q 0.9 → "9 em cada 10"; 0.95 → "95 em cada 100"."""
    if abs(q * 10 - round(q * 10)) < 1e-9:
        return {"q_hi": num(q * 10, 0, lang), "q_of": num(10, 0, lang)}
    return {"q_hi": num(q * 100, 0, lang), "q_of": num(100, 0, lang)}


def _sort_key(name: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFKD", name) if not unicodedata.combining(c)).casefold()


def _band(c: dict, D: dict, lang: str, W: dict) -> str:
    """Income or size band in words, lower case: "renda acima de 20 salários mínimos", "médias empresas"."""
    own = W["bands"].get(c["size"])
    if own:
        return own
    lab = D["labels"]["size"][c["size"]]["label_pt" if lang == "pt" else "label_en"]
    return fill(W["band_pf"], {"label": lc_first(lab)})


def _modality(c: dict, D: dict, lang: str, W: dict) -> str:
    """The site's name for the group's type of credit (labels.json modality_groups, the same set on every
    screen). A member of "Outras" / "Other" keeps its SCR modality in parentheses, so two such groups stay
    apart: "Outras (financiamento à exportação)" / "Other (export financing)"."""
    labels = D["labels"]
    key = "label_pt" if lang == "pt" else "label_en"
    groups = labels["modality_groups"][c["client"]]
    g = next((g for g in groups if g["id"] == c.get("group")), None) \
        or next((g for g in groups if c["modality"] in g["members"]), None)
    mod = labels["modality"][c["modality"]][key]
    if g is None:
        return mod
    if len(g["members"]) > 1:
        return fill(W["group_member"], {"group": g[key], "modality": lc_first(mod)})
    return g[key]


def _group(c: dict, D: dict, lang: str, W: dict) -> dict:
    return {"uf": c["uf"], "state": D["labels"]["uf"][c["uf"]]["name"],
            "credit": fill(W["credit"], {"modality": _modality(c, D, lang, W), "band": _band(c, D, lang, W)})}


def _amount(v: float, lang: str, L: dict) -> str:
    """Balance above normal in short reais; under R$ 1 mi it reads "menos de R$ 1 mi" / "under R$ 1 mn"
    (the amount keeps no-break spaces, so a narrow column breaks only after "menos de")."""
    if v >= SMALL:
        return money(v, lang, L)
    unit = L["common"]["fmt"]["money"][-1]
    return fill(L["lista"]["less_than_mi"], {"value": f"R$\u00a0{num(SMALL / 1e6, 0, lang)}\u00a0{unit}"})


def cards(D: dict, lang: str, L: dict, span: str) -> list[dict]:
    """The groups with the most balance in overdue contracts above normal, without the reclassified ones.
    A 12-month change that ends in the year after the accounting rule says it compares the two rules."""
    W = L["lista"]
    month = D["attention"].get("month") or D["facts"]["meta"]["last_month"]
    across = across_rule(month, (D["facts"].get("accounting_change") or {}).get("month"))
    top = sorted((c for c in D["attention"]["cuts"] if not c.get("reclassified")),
                 key=lambda c: -c["excess_reais"])[:N_CARDS]
    if not top:
        return []
    biggest = top[0]["excess_reais"] or 1
    out = []
    for k, c in enumerate(top):
        rise = change(c["prev_rate"], c["rate"], lang, L, span=span)
        if across:
            rise = fill(L["common"]["fmt"]["with_note"], {"text": rise, "note": L["common"]["across_rule"]})
        out.append(_group(c, D, lang, W) | {
            "value": _amount(c["excess_reais"], lang, L),
            "bar": f"{100 * max(c['excess_reais'], 0) / biggest:.2f}%",
            "rise": fill(W["rise"], {"change": rise}),
            "lead": bool(c.get("also_leading")),
            "phone": k < N_CARDS_PHONE,
        })
    return out


def _rise(d: float, lang: str, L: dict) -> str:
    """The 12-month change of a group in the full list: "+0,4"; a rise too small for one decimal reads
    "subiu menos de 0,1 ponto" / "rose less than 0.1 points", never "0,0"."""
    text = signed(d, 1, lang)
    if d > 0 and not text.startswith("+"):
        return fill(L["lista"]["rise_below"], {"size": points(TENTH, 1, lang, L).replace(" ", "\u00a0")})
    return text


def full_list(D: dict, lang: str, L: dict) -> list[dict]:
    W = L["lista"]
    rows = []
    for c in sorted(D["attention"]["cuts"], key=lambda c: c["position"]):
        d = _rise(c["d"], lang, L)
        rows.append(_group(c, D, lang, W) | {
            "pos": num(c["position"], 0, lang), "value": _amount(c["excess_reais"], lang, L),
            "d": d, "d_small": c["d"] > 0 and not d.startswith("+"), "rate": pct(c["rate"], 1, lang),
            "lead": bool(c.get("also_leading")), "reclass": bool(c.get("reclassified")), "small": c["excess_reais"] < SMALL,
        })
    return rows


def state_options(D: dict, lang: str, W: dict) -> list[dict]:
    counts: dict[str, int] = {}
    for c in D["attention"]["cuts"]:
        counts[c["uf"]] = counts.get(c["uf"], 0) + 1
    names = {uf: D["labels"]["uf"][uf]["name"] for uf in counts}
    return [{"uf": uf, "label": fill(W["state_option"], {"name": names[uf], "n": num(n, 0, lang)})}
            for uf, n in sorted(counts.items(), key=lambda kv: _sort_key(names[kv[0]]))]


def _how_to_read(D: dict, lang: str, L: dict, v: dict) -> dict:
    """The paragraphs of "Como ler", each a bold lead and the rest of the sentence."""
    W = L["lista"]["read"]
    f = D["facts"]
    hist = f["periods"]["watch_list_history"] or {}
    para = lambda key, extra=None: {"lead": fill(W[key]["lead"], v | (extra or {})),  # noqa: E731
                                    "text": fill(W[key]["text"], v | (extra or {}))}
    chart = [para("line"), para("use"), para("group"), para("tracked"), para("entry")]
    if hist.get("typical_share") is not None:
        chart.append(para("typical"))
    if any(r[4] for r in D["periods"]["watch_list"]):
        chart.append(para("cross"))

    # The peak, in the pandemic or not; the low after it (facts low_month, low_share) only when it came in the
    # same pandemic and the share fell to almost nothing.
    peak = hist.get("peak_month")
    pandemic = next((p for p in D["periods"]["periods"] if p["id"] == "pandemic"), None)
    if peak:
        in_pandemic = bool(pandemic) and pandemic["start"] <= peak <= pandemic["end"]
        p = para("peak_pandemic" if in_pandemic else "peak_other")
        low_month, low_share = hist.get("low_month"), hist.get("low_share")
        if in_pandemic and low_month and low_month <= pandemic["end"] and low_share is not None and low_share < LOW_SHARE:
            p["text"] += " " + fill(W["low"], {"low": frac(low_share, 1, lang), "low_month": month_short(low_month, lang, L)})
        chart.append(p)

    # Novo Desenrola: its own words from periods.json, and the fall that came after it.
    ev = next((e for e in D["periods"]["events"] if e["event_id"] == EVENT_ID), None)
    if ev:
        key = ev["start_date"][:7]
        by_month = {r[0]: r for r in D["periods"]["watch_list"]}
        nxt = f"{int(key[:4]) + int(key[5:]) // 12}-{int(key[5:]) % 12 + 1:02d}"
        p = para("event", {"event": fill(L["lista"]["event_label"], {"name": ev["label_pt" if lang == "pt" else "label_en"]}),
                           "event_month": month_short(key, lang, L),
                           "detail": ev["detail_pt" if lang == "pt" else "detail_en"]})
        if key in by_month and nxt in by_month and by_month[nxt][3] < by_month[key][3]:
            p["text"] += " " + W["event_after"]
        chart.append(p)

    bt = f["backtest"]["main"]
    lead = para("leading")
    if bt.get("leading_vs_rule") == "above" and bt.get("leading_vs_draw") == "above":
        lead["text"] += " " + W["leading_best"]
    cards_part = [para("excess"), lead, para("reclass")]
    return {"chart_h": W["chart_h"], "chart": chart, "cards_h": W["cards_h"], "cards": cards_part}


def _bridge(D: dict, L: dict) -> list[str]:
    B = L["lista"]["bridge"]
    bt = D["facts"]["backtest"]["main"]
    out = []
    rule = bt.get("rule_minus_draw")    # against the draw in the same months (teste)
    if rule in ("includes_zero", "above_zero", "below_zero"):
        out.append(B[f"rule_{rule}"])
    lmr = bt.get("ci", {}).get("metrics", {}).get("leading_minus_rule", {})
    if bt.get("leading_minus_rule") == "above_zero" or (lmr.get("low") or 0) > 0:
        out.append(B["leading_better"])
    return out


def texts(D: dict, lang: str, L: dict, ctx: dict) -> dict:
    f = D["facts"]
    W = L["lista"]
    att = f["attention"]
    hist = f["periods"]["watch_list_history"] or {}
    last = f["meta"]["last_month"]
    span_n = _months_between(f["meta"]["prev_month"], last)
    span = num(span_n, 0, lang)
    first = month_short(hist["first_month"], lang, L) if hist.get("first_month") else ctx["list_first"]
    at_peak = bool(hist.get("peak_month")) and hist["peak_month"] == last
    share_now = hist.get("last_share") or 0
    v = ctx | _tenths(att["band_hi_q"], lang) | {
        "n100": num(100 * share_now, 0, lang), "span": span, "first": first, "last": ctx["month_short"],
        "pctl": num(100 * att["band_hi_q"], 0, lang),
        "cuts": num(att["cuts"], 0, lang), "eligible": num(att["eligible"], 0, lang),
        "flagged": num(att["flagged"], 0, lang), "both": num(att["flagged_both"], 0, lang),
        "eligible_share": frac(att["eligible_share_portfolio"], 1, lang),
        "share_of_all": frac(att.get("share_of_all") or (att["flagged"] / att["cuts"] if att["cuts"] else 0), 1, lang),
        "min_obs": num(att["min_band_obs"], 0, lang), "max_jump": num(att["max_monthly_jump"], 1, lang),
        "typical": frac(hist.get("typical_share") or 0, 1, lang), "typ_n": num(hist.get("typical_n_months") or 0, 0, lang),
        "peak": frac(hist.get("peak_share") or 0, 1, lang), "now": frac(share_now, 1, lang),
    }
    in_span = fill(W["span"], {"n": span})
    top = cards(D, lang, L, in_span)
    n_phone = min(N_CARDS_PHONE, len(top))
    month = month_short(D["attention"].get("month") or last, lang, L)
    return {
        "title": fill(W["title"]["peak" if at_peak else "now"], v),
        "support": fill(W["support"], v),
        "caption": fill(W["caption"], v),
        "table_caption": fill(W["table_caption"], v),
        "read": _how_to_read(D, lang, L, v),
        "cards_title": fill(W["cards_title"], {"n": num(len(top), 0, lang)}),
        "cards_title_phone": fill(W["cards_title"], {"n": num(n_phone, 0, lang)}),
        "cards_sub": fill(W["cards_sub"], {"month": month}),
        "cards": top,
        "all_label": fill(W["all_button"], {"n": v["flagged"]}),
        "list_caption": fill(W["list_caption"], {"n": v["flagged"], "month": month}),
        "list_states": state_options(D, lang, W),
        "list_all": fill(W["all_states"], {"n": v["flagged"]}),
        "list_change": fill(W["col_change"], {"span": span}),
        "list_rows": full_list(D, lang, L),
        "bridge": _bridge(D, L),
    }
