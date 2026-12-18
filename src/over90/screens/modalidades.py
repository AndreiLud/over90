"""Chapter 4, "O que puxou a alta?": how much each type of credit (the modality groups of labels.json)
added to the 12-month change of the rate, for individuals and businesses. The split of the change into
worse rates inside the types of credit and a change in the make-up of the portfolio ("mistura") is a
detail inside this screen.

The selector of the chart switches between individuals and businesses, and the title, the support line,
the caption and the sentence under the chart follow it: this module writes both versions (all numbers from
facts.json) and the template hands them to the chart module as JSON. The same for the three views of the
detail (Brazil, individuals, businesses).

The bars and the parts of the detail show values rounded to one decimal, while the totals are the exact
sums: the captions say so, with the largest gap the rounding makes in the data (at least 0,1)."""

from __future__ import annotations

import re

from markupsafe import Markup

from ..render import MINUS, change, fill, frac, join_names, lc_first, link_term, move, num, pct, points, signed

CLIENTS = ("PF", "PJ")
# A second type of credit goes into the title when it added at least this part of the change.
SECOND_MIN = 0.2
# A member of "Outras" is named in its description when it holds at least this part of the group.
REST_MEMBER_MIN = 0.15


def _zero(text: str) -> bool:
    return not re.search(r"[1-9]", text)


def _shown(v: float) -> float:
    """The value as a label shows it, rounded to one decimal (half away from zero, as num())."""
    return float(num(v, 1, "en").replace(MINUS, "-").replace(",", ""))


def _gap(parts: list[float], total: float) -> float:
    """How far the sum of the rounded parts falls from the rounded total."""
    return round(abs(sum(_shown(v) for v in parts) - _shown(total)), 1)


def _dir(v: float, lang: str) -> str:
    """Direction as the reader sees it: a change shown as 0,0 is flat."""
    if _zero(num(v, 1, lang)):
        return "flat"
    return "up" if v > 0 else "down"


def _count(n: int, M: dict) -> str:
    words = M["count_words"]
    return words[n] if 0 <= n < len(words) else str(n)


def _cap(text: str) -> str:
    return text[:1].upper() + text[1:]


def amount(v: float, lang: str, M: dict) -> str:
    """What a bar adds, as the chart labels show it: "+0,6"; a value that rounds to zero is "menos de 0,1"
    (or "tirou menos de 0,1" when it pulls the other way); an exact zero is "0,0"."""
    if _zero(num(v, 1, lang)):
        if v == 0:
            return num(0, 1, lang)
        return fill(M["tiny"]["up" if v > 0 else "down"], {"v": num(0.1, 1, lang)})
    return signed(v, 1, lang)


def _group_names(D: dict, lang: str, client: str) -> dict:
    lab = "label_pt" if lang == "pt" else "label_en"
    return {g["id"]: g[lab] for g in D["labels"]["modality_groups"].get(client, [])}


def _group_help(D: dict, lang: str, L: dict, client: str) -> dict:
    """One line per group: what it holds. A group of one modality takes that modality's line; "Outras"
    names its largest members (by share of the client type's portfolio, from heatmap.json national)."""
    M = L["modalidades"]
    H = M["help"][client]
    nat = D["heatmap"].get("national", {})
    share = lambda m: (nat.get(f"{client}|{m}") or [0, 0, 0])[2] or 0  # noqa: E731
    out = {}
    for g in D["labels"]["modality_groups"].get(client, []):
        members = g["members"]
        if len(members) == 1 and g["id"] != "outras":
            text = H.get(members[0], "")
        else:
            total = sum(share(m) for m in members)
            main = [m for m in sorted(members, key=share, reverse=True)
                    if total and share(m) / total >= REST_MEMBER_MIN and m in H][:3]
            text = fill(M["help_rest"], {"names": join_names([H[m] for m in main], lang, L)}) if main else M["help_rest_plain"]
        out[g["id"]] = _cap(text) + "." if text else ""
    return out


def _client(D: dict, lang: str, L: dict, client: str) -> dict:
    """Title, support (also with its "ponto" linked to the glossary), sentence, the types named in the title
    and the rounding gap of one client type."""
    M = L["modalidades"]
    key = client.lower()
    f = D["facts"]
    mods = f["modalities"][key]
    nat = f["national"][key]
    names = _group_names(D, lang, client)
    groups = {g["group"]: g for g in mods.get("groups", [])}
    total = nat["change_pp"]
    d = _dir(total, lang)
    sign = 1 if total >= 0 else -1
    base = {"client_of": M["client_of"][client], "client_in": M["client_in"][client],
            "rise": M["rise"].get(d, M["rise"]["up"])}

    # The types of credit that pushed most in the direction of the change (outras left out). They go into
    # the title, and their bars turn red, only when their rounded contribution is larger than that of every
    # bar left grey, so two bars that show the same number never get different colours.
    lead = []
    cand = [gid for gid in mods.get("groups_by_contribution_named") or []
            if gid in groups and groups[gid]["contribution_pp"] * sign > 0] if d != "flat" else []
    shown = {gid: _shown(g["contribution_pp"] * sign) for gid, g in groups.items()}

    def clear(named: list) -> bool:
        return all(shown[a] > shown[b] for a in named for b in shown if b not in named)

    if cand:
        two = cand[:2] if len(cand) > 1 else None
        if two and groups[two[1]]["contribution_pp"] * sign >= SECOND_MIN * abs(total) and clear(two):
            lead = two
        elif clear(cand[:1]):
            lead = cand[:1]
        elif two and clear(two):
            lead = two
    lab = [names.get(g, g) for g in lead]
    y = points(total, 1, lang, L)
    if d == "flat":
        title = fill(M["title"]["flat"], base)
        support = fill(M["support"]["flat"], base)
    elif not lead:
        title = fill(M["title"]["spread"], base)
        support = fill(M["support"]["spread"], base | {"y": y})
    elif len(lead) == 2:
        title = fill(M["title"]["two"], base | {"a": lab[0], "b": lc_first(lab[1])})
        both = sum(groups[g]["contribution_pp"] for g in lead)
        x = num(abs(both), 1, lang)
        share = abs(both) / abs(total)
        same = x == num(abs(total), 1, lang)
        variant = ("two_all" if same else "two_more") if share >= 1 else ("two_most" if same else "two")
        support = fill(M["support"][variant], base | {"a": lc_first(lab[0]), "b": lc_first(lab[1]), "x": x, "y": y})
    else:
        title = fill(M["title"]["one"], base | {"a": lc_first(lab[0])})
        x = num(abs(groups[lead[0]]["contribution_pp"]), 1, lang)
        support = fill(M["support"]["one"], base | {"a": lc_first(lab[0]), "x": x, "y": y})

    # Sentence under the chart: in how many types of credit the rate rose, and whether the change comes
    # from a different make-up of the portfolio (decomposition of the client type).
    S = M["sentence"]
    gl = [groups[g] for g in names if g in groups]
    by = {"up": [], "down": [], "flat": []}
    for g in gl:
        by[_dir(g["change_pp"], lang)].append(g)
    n = len(gl)
    count = None
    if n >= 2:
        if d == "flat":
            if by["up"] and by["down"]:
                count = fill(S["mixed"], base | {"up": _count(len(by["up"]), M), "down": _count(len(by["down"]), M),
                                                 "n": _count(n, M)})
        elif len(by[d]) == n:
            count = fill(S["all"], base | {"verb": M["verbs"][d], "n": _count(n, M)})
        elif by[d]:
            count = fill(S["some"], base | {"verb": M["verbs"][d], "k": _count(len(by[d]), M), "n": _count(n, M)})
            other = "down" if d == "up" else "up"
            opp = by[other]
            if len(opp) == 1:
                g = opp[0]
                count = fill(S["except_one"], {"count": count, "name": lc_first(names[g["group"]]),
                                                "verb": M["verbs"][other], "size": points(g["change_pp"], 1, lang, L)})
            elif opp:
                count = fill(S["except_many"], {"count": count, "verb": M["verbs"][other],
                                                 "names": join_names([lc_first(names[g["group"]]) for g in opp], lang, L)})
            if by["flat"]:
                count = fill(S["flat_one"], {"count": count,
                                              "names": join_names([lc_first(names[g["group"]]) for g in by["flat"]], lang, L)})
    why = None
    dec = f["decomposition"].get(key)
    if dec and d != "flat":
        r, m = dec["rate_effect_pp"], dec["mix_effect_pp"]
        if _zero(num(m, 1, lang)) or m * total < 0:
            why = fill(S["why"]["not_mix"], base)
        elif abs(m) < abs(r):
            why = fill(S["why"]["mostly_rate"], base)
        else:
            why = fill(S["why"]["mix"], base)
    if count and why:
        sentence = fill(S["join"], {"count": count, "why": why})
    elif why:
        sentence = fill(S["only_why"], base | {"why": why})
    elif count:
        sentence = fill(S["only_count"], {"count": count})
    else:
        sentence = ""

    gap = _gap([g["contribution_pp"] for g in groups.values()], total)
    return {"title": title, "support": support, "support_html": str(link_term(support, "ponto", L)),
            "sentence": sentence, "lead": lead, "gap": gap,
            "help": _group_help(D, lang, L, client), "client": L["common"]["pf" if client == "PF" else "pj"],
            "dir": d}


def _mix_view(D: dict, lang: str, L: dict, key: str, where: str) -> dict:
    """Title and support of one view of the detail (Brazil, individuals or businesses)."""
    X = L["modalidades"]["mistura"]
    dec = D["facts"]["decomposition"][key]
    total, r, m = dec["change_pp"], dec["rate_effect_pp"], dec["mix_effect_pp"]
    d = _dir(total, lang)
    rd, md = _dir(r, lang), _dir(m, lang)
    if d == "flat":
        title = X["title"]["flat"]
    elif rd == d and (md == "flat" or m * total < 0):
        title = X["title"][f"rate_only_{d}"]
    elif rd == d and abs(r) > abs(m):
        title = X["title"][f"rate_most_{d}"]
    else:
        title = X["title"][f"mix_{d}"]
    parts = X["support"]
    rate_part = fill(parts["rate_" + ("zero" if rd == "flat" else rd)], {"v": points(r, 1, lang, L)})
    mix_part = fill(parts["mix_" + ("zero" if md == "flat" else md)], {"v": points(m, 1, lang, L)})
    values = {"where": X["where"][where], "rate_part": rate_part, "mix_part": mix_part,
              "rise": L["modalidades"]["rise"].get(d, ""), "total": points(total, 1, lang, L)}
    support = fill(parts["flat" if d == "flat" else "main"], values)
    return {"title": title, "support": support, "dir": d, "gap": _gap([r, m], total)}


def texts(D: dict, lang: str, L: dict, ctx: dict) -> dict:
    f = D["facts"]
    M = L["modalidades"]
    X = M["mistura"]
    views = {c: _client(D, lang, L, c) for c in CLIENTS}
    pf = views["PF"]

    # How to read: what a bar is, what it depends on (an example from the data), what a point is.
    T = M["ler"]
    names = _group_names(D, lang, "PF")
    groups = [g for g in f["modalities"]["pf"].get("groups", []) if g["group"] in names and g["group"] != "outras"]
    example = ""
    if groups and pf["dir"] == "up":
        a = max(groups, key=lambda g: abs(g["change_pp"]))
        small = [g for g in groups if abs(g["change_pp"]) < abs(a["change_pp"]) / 2 and g["share"] > a["share"]]
        if small:
            b = max(small, key=lambda g: g["share"])
            if a["contribution_pp"] > 0 and b["contribution_pp"] > 0:
                example = fill(T["example"], {
                    "a": lc_first(names[a["group"]]), "sa": frac(a["share"], 1, lang),
                    "ca": move(a["change_pp"], lang, L), "xa": points(a["contribution_pp"], 1, lang, L),
                    "b": lc_first(names[b["group"]]), "sb": frac(b["share"], 1, lang),
                    "cb": move(b["change_pp"], lang, L), "xb": points(b["contribution_pp"], 1, lang, L)})
    npf = f["national"]["pf"]
    n_named = max(len([g for g in D["labels"]["modality_groups"].get(c, []) if g["id"] != "outras"]) for c in CLIENTS)
    has_rest = any(g["id"] == "outras" for c in CLIENTS for g in D["labels"]["modality_groups"].get(c, []))
    how = [fill(T["bars"], ctx), T["depends"]] + ([example] if example else []) + [
        fill(T["point"], {"change": change(npf["prev_rate"], npf["rate"], lang, L)}), T["rate"]]
    lists = []
    for c in CLIENTS:
        nm = _group_names(D, lang, c)
        lists.append({"client": views[c]["client"], "groups": [{"name": nm[g], "help": views[c]["help"].get(g, "")} for g in nm]})

    # Table: both client types, the total first.
    rows = []
    for c in CLIENTS:
        key = c.lower()
        nat = f["national"][key]
        rows.append({"name": fill(M["total_name"], {"client": views[c]["client"]}), "total": True,
                     "contrib": signed(nat["change_pp"], 1, lang), "prev": pct(nat["prev_rate"], 1, lang),
                     "rate": pct(nat["rate"], 1, lang), "change": signed(nat["change_pp"], 1, lang),
                     "share": frac(1, 1, lang)})
        nm = _group_names(D, lang, c)
        gs = {g["group"]: g for g in f["modalities"][key].get("groups", [])}
        for gid in nm:
            g = gs.get(gid)
            if not g:
                continue
            rows.append({"name": nm[gid], "total": False, "contrib": amount(g["contribution_pp"], lang, M),
                         "prev": pct(g["prev_rate"], 1, lang), "rate": pct(g["rate"], 1, lang),
                         "change": signed(g["change_pp"], 1, lang), "share": frac(g["share"], 1, lang)})
    tc = {k: fill(v, ctx) for k, v in M["table"].items()}

    # Detail: where the change comes from, for Brazil, individuals and businesses.
    mix = {"Total": _mix_view(D, lang, L, "total", "Total"), "PF": _mix_view(D, lang, L, "pf", "PF"),
           "PJ": _mix_view(D, lang, L, "pj", "PJ")}
    mix_rows = []
    for c, key, label in (("Total", "total", L["common"]["series_total"]), ("PF", "pf", views["PF"]["client"]),
                          ("PJ", "pj", views["PJ"]["client"])):
        dec, nat = f["decomposition"][key], f["national"][key]
        mix_rows.append({"name": label, "rate_effect": amount(dec["rate_effect_pp"], lang, M),
                         "mix_effect": amount(dec["mix_effect_pp"], lang, M), "change": signed(dec["change_pp"], 1, lang),
                         "prev": pct(nat["prev_rate"], 1, lang), "rate": pct(nat["rate"], 1, lang)})
    xt = {k: fill(v, ctx) for k, v in X["table"].items()}

    # Captions: what a bar is, what red means (when the title names a type of credit) and the rounding, with
    # the largest gap between the rounded parts and the rounded total of any view (at least 0,1).
    rounding = fill(M["rounding"], {"v": num(max([0.1] + [views[c]["gap"] for c in CLIENTS]), 1, lang)})
    mix_rounding = fill(M["rounding"], {"v": num(max([0.1] + [v["gap"] for v in mix.values()]), 1, lang)})
    for c in CLIENTS:
        views[c]["caption"] = fill(M["caption"]["lead" if views[c]["lead"] else "plain"], ctx) + " " + rounding
    tc["caption"] += " " + rounding
    xt["caption"] += " " + mix_rounding

    variants = {c: {k: views[c][k] for k in ("title", "support", "support_html", "caption", "sentence", "lead", "help",
                                             "client", "dir")}
                for c in CLIENTS}
    variants["mix"] = mix
    return {
        "title": pf["title"], "support": pf["support"], "support_html": Markup(pf["support_html"]),
        "sentence": pf["sentence"], "caption": pf["caption"],
        "how": how, "groups_intro": fill(T["groups" if has_rest else "groups_no_rest"], ctx | {"n": _count(n_named, M)}), "group_lists": lists,
        "table_rows": rows, "table": tc,
        "mix_button": X["button"][mix["Total"]["dir"]],
        "mix_title": mix["Total"]["title"], "mix_support": mix["Total"]["support"],
        "mix_caption": link_term(fill(X["caption"], ctx) + " " + mix_rounding, "grupo", L),
        "mix_caveat": fill(X["caveat"], ctx),
        "mix_rows": mix_rows, "mix_table": xt,
        "variants": variants,
    }
