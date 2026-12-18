"""Chapter 7, "Os juros explicam?": the national delinquency rate against the Selic target of some months
before. The chart (site/js/charts/lags.js) draws two thin strips on one time axis: the 12-month change of the
Selic, shifted forward by the best lag, and the 12-month change of the rate. The title gives the likely range of
the lag, the support line says the link is in time only, and a small note right after the caption says why
unemployment is left out. The detail "Como medimos" holds the correlation by lag (site/js/charts/lagprofile.js),
the random draw test, the windows before and after the pandemic, the checks without the pandemic and without the
months of the new accounting rule, people and companies.

Every number comes from facts.json (associations, accounting_change, national) and history.json (the months
left out of the calculation)."""

from __future__ import annotations

from ..render import change, fill, link_term, month_short, num

TOLD = ("strong", "moderate")


def _index(key: str) -> int:
    return int(key[:4]) * 12 + int(key[5:7]) - 1


def _shift(key: str, n: int) -> str:
    """"2026-10" shifted by n months."""
    i = _index(key) + n
    return f"{i // 12}-{i % 12 + 1:02d}"


def _title_variant(a: dict) -> str:
    strength, same = a.get("strength"), a.get("direction") != "opposite"
    if strength in TOLD and a.get("stable"):
        one = a.get("lag_low") is None or a.get("lag_low") == a.get("lag_high")
        return ("same" if same else "opposite") + ("_one" if one else "")
    if strength in TOLD:
        return "unstable"
    return "weak" if strength == "weak" else "indistinct"


def _unemployment(u: dict) -> str:
    """Sentence key for unemployment: the sign of the link before and after the pandemic, read at the main lag.
    A sign that flips is "flip" when neither window separates from the draw (no direction is stated as a fact),
    "flip_told" when at least one of them does."""
    sens = u.get("sensitivity") or {}
    b, a = sens.get("before_pandemic") or {}, sens.get("after_pandemic") or {}
    before, after = b.get("r_at_main_lag"), a.get("r_at_main_lag")
    if before is not None and after is not None and (before > 0) != (after > 0):
        told = b.get("strength") in TOLD or a.get("strength") in TOLD
        return "flip_told" if told else "flip"
    if u.get("stable"):
        return "stable"
    return "indistinct"


def texts(D: dict, lang: str, L: dict, ctx: dict) -> dict:
    f = D["facts"]
    J = L["juros"]
    M = J["measured"]
    assoc = f["associations"]
    sel = assoc["selic"]["total"]
    unemp = assoc["unemployment"]["total"]
    hist = D["history"]
    ms = lambda key: month_short(key, lang, L)  # noqa: E731
    r2 = lambda v: num(v, 2, lang)  # noqa: E731 (correlations keep two decimals, as in the method)
    whole = lambda v: num(v, 0, lang)  # noqa: E731

    # The measure is the change in `span` months: the months whose change crosses the accounting rule are
    # exactly one span long (history.json excluded_first to excluded_last).
    span = _index(hist["excluded_last"]) - _index(hist["excluded_first"]) + 1
    lag = sel["best_lag"]
    first, last = sel["first_month"], sel["last_month"]
    n_window = _index(last) - _index(first) + 1
    base = {
        "span": span, "lag": lag if lag is not None else "", "max_lag": assoc["max_lag"],
        "lag_low": whole(sel["lag_low"]) if sel.get("lag_low") is not None else "",
        "lag_high": whole(sel["lag_high"]) if sel.get("lag_high") is not None else "",
        "first": ms(first), "last": ms(last), "first_year": first[:4], "last_year": last[:4],
        "month": ms(last), "month_lag": ms(_shift(last, -(lag or 0))),
        "break_month": ctx["break_month"], "excluded_last": ms(hist["excluded_last"]),
    }
    variant = _title_variant(sel)
    told = variant.startswith(("same", "opposite"))
    support = ("told_opposite" if variant.startswith("opposite") else "told") if told else \
        variant if variant in ("unstable", "weak") else "not_told"

    # Como ler: what the lines are, how to read a month, the Selic, the shift, the unit and the accounting rule
    # (its first mention linked to the glossary of the method screen).
    R = J["read"]
    T = f["national"]["total"]
    how = [fill(R["lines"], base), R["use"], R["selic"]]
    if lag is not None:
        how.append(fill(R["shift"], base))
        if told and not variant.endswith("_one"):
            how.append(fill(R["shift_range"], base))
    how += [fill(R["points"], base | {"change": change(T["prev_rate"], T["rate"], lang, L)}),
            link_term(fill(R["rule"], base), "regra_nova", L), R["rate"]]

    # Como medimos.
    sens = sel.get("sensitivity") or {}
    win = assoc.get("windows") or {}
    # The bootstrap behind the ranges: how many runs, the block of months, and the share of runs inside
    # (0.9 reads "9 de cada 10", as in the test screen; 0.95 would read "95 de cada 100").
    boot = assoc["bootstrap"]
    tenth = abs(boot["level"] * 10 - round(boot["level"] * 10)) < 1e-9
    share = {"level": whole(boot["level"] * (10 if tenth else 100)), "of": whole(10 if tenth else 100)}
    paragraphs = [fill(M["best"], base | share | {"r": r2(sel["r"]), "r_low": r2(sel["ci_low"]), "r_high": r2(sel["ci_high"]),
                                                  "reps": whole(boot["replications"]), "block": whole(boot["block_months"])})]
    paragraphs.append(fill(M["shift_none" if not sel.get("n_as_strong") else "shift_some"],
                           {"shifts": whole(sel["shifts"]), "n_strong": whole(sel.get("n_as_strong") or 0)}))
    b, a = sens.get("before_pandemic") or {}, sens.get("after_pandemic") or {}
    wb, wa = win.get("before_pandemic") or {}, win.get("after_pandemic") or {}
    if b.get("r_at_main_lag") is not None and a.get("r_at_main_lag") is not None and wb and wa:
        text = fill(M["windows_same" if sel.get("stable") else "windows_differ"], base | {
            "n_before": whole(b["n_months"]), "n_after": whole(a["n_months"]),
            "before_first": ms(wb["first_change"]), "before_last": ms(wb["last_change"]),
            "after_first": ms(wa["first_change"]), "after_last": ms(wa["last_change"]),
            "r_before": r2(b["r_at_main_lag"]), "r_after": r2(a["r_at_main_lag"])})
        if b.get("strength") not in TOLD + ("weak",) and a.get("strength") not in TOLD + ("weak",):
            text += " " + M["windows_few"]
        paragraphs.append(text)
    cut, full = sel.get("no_pandemic") or {}, sel.get("no_pandemic_full") or {}
    if cut.get("r_at_main_lag") is not None:
        text = fill(M["no_pandemic"], base | {"cut_first": ms(cut["excluded_first"]), "cut_last": ms(cut["excluded_last"]),
                                              "n_cut": whole(cut["n_months"]), "r_cut": r2(cut["r_at_main_lag"]),
                                              "r": r2(sel["r"])})
        if full.get("r_at_main_lag") is not None:
            text += " " + fill(M["no_pandemic_full"], {"full_last": ms(full["excluded_last"]), "n_full": whole(full["n_months"]),
                                                       "r_full": r2(full["r_at_main_lag"])})
        paragraphs.append(text)
    # Without the changes that end after the first year of the new rule (no_new_rule): the rule's effect is
    # gradual, so these months could still carry part of it.
    late = sel.get("no_new_rule") or {}
    if late.get("r_at_main_lag") is not None:
        paragraphs.append(fill(M["no_new_rule"], base | {"cut_first": ms(late["excluded_first"]), "cut_last": ms(late["excluded_last"]),
                                                         "n_cut": whole(late["n_months"]), "r_cut": r2(late["r_at_main_lag"])}))
    for key, name in (("pf", L["common"]["pf"]), ("pj", L["common"]["pj"])):
        c = assoc["selic"][key]
        if c.get("r") is None:
            continue
        values = {"client": name, "lag": c["best_lag"], "r": r2(c["r"]), "shifts": whole(c["shifts"]),
                  "n_strong": whole(c.get("n_as_strong") or 0)}
        k = ("client_told_some" if c.get("n_as_strong") else "client_told_none") if c["strength"] in TOLD + ("weak",) else "client_not"
        paragraphs.append(fill(M[k], values))
    ukey = _unemployment(unemp)
    us = unemp.get("sensitivity") or {}
    if ukey.startswith("flip"):
        paragraphs.append(fill(M["unemployment_" + ukey], {"lag": unemp["best_lag"],
                                                        "r_before": r2(us["before_pandemic"]["r_at_main_lag"]),
                                                        "r_after": r2(us["after_pandemic"]["r_at_main_lag"])}))
    elif unemp.get("r") is not None:
        paragraphs.append(fill(M["unemployment_other"], {"lag": unemp["best_lag"], "r": r2(unemp["r"]),
                                                         "shifts": whole(unemp["shifts"]),
                                                         "n_strong": whole(unemp.get("n_as_strong") or 0)}))

    return {
        "title": fill(J["title"][variant], base),
        "support": fill(J["support"][support], base),
        "caption": fill(J["caption"], base),
        "unemployment": J["unemployment"][ukey],
        "how_to_read": how,
        "table_caption": fill(J["table_caption"], base),
        "measured": {
            "intro": fill(M["intro"], base | {"n": whole(sel["n_months"]), "n_out": whole(n_window - sel["n_months"])}),
            "profile_caption": fill(M["profile_caption"], base),
            "paragraphs": paragraphs,
        },
    }
