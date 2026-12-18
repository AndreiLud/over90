"""Chapter 6, "E no seu estado?": one state in red against Brazil in grey, chosen in the picker under the
kicker (or with a tap on the map of chapter 5, through the hash "#estado?uf=XX" or the event
"over90:state"; see site/js/charts/state.js).

The title compares the state with Brazil twice, as the reader sees the numbers (one decimal): the level
in the latest month and the change in 12 months. The support gives both numbers next to Brazil's and
says how many states had a larger or a smaller change, counted on the values as shown, so two states that
show the same change get the same count. The sentences of every state are written here, with the same
formatters as the rest of the page, and handed to the browser as JSON; the chart module only swaps them
when the reader picks another state. The state with its preposition ("No Tocantins", "Na Bahia",
"Em São Paulo", "In the Federal District") comes from common.uf_in.
"""

from __future__ import annotations

import json
import unicodedata

from markupsafe import Markup

from ..render import fill, link_term, month_short, move_year, num, pct, signed, uf_in

# The state the page opens on (the largest portfolio); a hash "#estado?uf=XX" or the map changes it.
DEFAULT = "SP"
# Place in "Como ler" of the paragraph that follows the state (estado.how_state: rise, fall or steady); the
# paragraphs of estado.how_to_read are the same for every state.
HOW_STATE = 1


def name_key(name: str) -> tuple[str, str]:
    """Alphabetical order of Portuguese names: accents do not count first (Pará, Paraíba, Paraná;
    Santa Catarina, São Paulo, Sergipe), then break ties."""
    plain = "".join(c for c in unicodedata.normalize("NFD", name) if not unicodedata.combining(c))
    return plain.casefold(), name


def shown(v: float) -> float:
    """The value as the reader sees it, with one decimal (same rounding as the text)."""
    return float(num(v, 1, "en").replace("−", "-").replace(",", ""))


def sign(v: float) -> int:
    return (v > 0) - (v < 0)


def direction(d: float) -> str:
    """"rise", "fall" or "steady", as the change is shown (one decimal)."""
    return {1: "rise", -1: "fall", 0: "steady"}[sign(shown(d))]


def title(uf: str, st: dict, br: dict, lang: str, L: dict) -> str:
    """Level against Brazil and change against Brazil's change; "mas" / "but" when one is better and the
    other worse."""
    E = L["estado"]
    rate, br_rate = shown(st["rate"]), shown(br["rate"])
    level = "same" if rate == br_rate else "above" if rate > br_rate else "below"
    d, br_d = shown(st["d"]), shown(br["change_pp"])
    if sign(d) == 0:
        change = "steady"
    elif sign(d) > 0:
        change = ("rose_same" if d == br_d else "rose_more" if d > br_d else "rose_less") if sign(br_d) > 0 else "rose"
    else:
        change = ("fell_same" if d == br_d else "fell_more" if d < br_d else "fell_less") if sign(br_d) < 0 else "fell"
    worse_level = {"above": 1, "below": -1}.get(level, 0)
    worse_change = {"rose_more": 1, "rose": 1, "fell_less": 1, "rose_less": -1, "fell_more": -1, "fell": -1}.get(change, 0)
    join = "but" if worse_level * worse_change < 0 else "and"
    return fill(E["title"], {"where": uf_in(uf, lang, L, cap=True), "level": E["level"][level], "join": E["join"][join],
                             "change": E["change"][change]})


def rank_clause(uf: str, states: dict, lang: str, E: dict) -> str:
    """Where the state's 12-month change stands among the states, in counts of states and on the values as
    the reader sees them (one decimal), so equal values get the same words: "e só 6 estados tiveram alta
    menor", "a maior alta entre os 27 estados" (the nearer end, when at most a quarter of the states lie
    beyond it), "12 estados tiveram alta maior e 14, menor" (both counts otherwise). A smaller rise only
    counts rises, a smaller fall only falls. Nothing for a change shown as 0,0 or for a state left out of
    the ranking (states.json rank_change)."""
    me = states[uf]["Total"]
    n = me.get("n_ranked")
    if me.get("rank_change") is None or not n:
        return ""
    d = shown(me["d"])
    if sign(d) == 0:
        return ""
    others = [shown(v["Total"]["d"]) for k, v in states.items() if k != uf and v["Total"].get("rank_change") is not None]
    kind = "rise" if d > 0 else "fall"
    if d > 0:
        more = sum(1 for o in others if o > d)                 # larger rises
        less = sum(1 for o in others if 0 < o < d)             # smaller rises
    else:
        more = sum(1 for o in others if o < d)                 # larger falls
        less = sum(1 for o in others if d < o < 0)             # smaller falls
    tie = any(o == d for o in others)
    R = E["rank"][kind]
    k = min(more, less)
    if k > n // 4:                                             # neither end is near: both counts
        return fill(R["mid"], {"more": num(more, 0, lang), "less": num(less, 0, lang)})
    end = "more" if more <= less else "less"
    if k == 0:
        return fill(R[f"{end}_none_tie" if tie else f"{end}_none"], {"n": num(n, 0, lang)})
    return fill(R[f"{end}_1" if k == 1 else end], {"k": num(k, 0, lang)})


def support(uf: str, states: dict, br: dict, last: str, acc: str, lang: str, L: dict) -> str:
    """Rate and 12-month change next to Brazil's, then the count of states (rank_clause). The change ends in
    the latest month; move_year adds common.across_rule when its twelve months cross the accounting rule."""
    E = L["estado"]
    st = states[uf]["Total"]
    return fill(E["support"], {
        "rate": pct(st["rate"], 1, lang), "month": month_short(last, lang, L), "brasil": L["common"]["series_total"],
        "br_rate": pct(br["rate"], 1, lang), "move": move_year(last, st["d"], lang, L, acc, span=E["in_year"]),
        "br_change": signed(br["change_pp"], 1, lang), "rank": rank_clause(uf, states, lang, E),
    })


def _add_months(key: str, k: int) -> str:
    i = int(key[:4]) * 12 + int(key[5:7]) - 1 + k
    return f"{i // 12}-{i % 12 + 1:02d}"


def texts(D: dict, lang: str, L: dict, ctx: dict) -> dict:
    E = L["estado"]
    f = D["facts"]
    br = f["national"]["total"]
    states = D["states"]["states"]
    names = {uf: v["name"] for uf, v in D["labels"]["uf"].items() if uf in states}
    order = sorted(names, key=lambda uf: name_key(names[uf]))
    last = f["meta"]["last_month"]
    month = month_short(last, lang, L)
    uf0 = DEFAULT if DEFAULT in states else order[0]
    pre = D["states"].get("pre_pandemic") or {}
    brk = f["accounting_change"]["month"]
    vals = ctx | {
        "start": month_short(f["meta"]["first_month"], lang, L), "end": month,
        "pre_start": month_short(pre["start"], lang, L) if pre.get("start") else "",
        "pre_end": month_short(pre["end"], lang, L) if pre.get("end") else "",
        "n": num(len(order), 0, lang),
        # The 12-month average inside the new rule: its first full window ends 11 months after the rule.
        "restart": month_short(_add_months(brk, 11), lang, L),
    }

    def one(uf: str) -> dict:
        st = states[uf]["Total"]
        way = direction(st["d"])
        sup = support(uf, states, br, last, brk, lang, L)
        return {"name": names[uf], "title": title(uf, st, br, lang, L), "support": sup,
                "support_html": str(link_term(sup, "ponto", L)), "how": fill(E["how_state"][way], vals),
                # the shared note on the accounting rule says "alta" only when the state rose
                "gradual": "rise" if way == "rise" else "change"}

    per = {uf: one(uf) for uf in order}
    # "Como ler": the paragraph that follows the state, and the first mention of the new rule linked to the
    # method's glossary.
    how, linked = [], False
    for p in E["how_to_read"]:
        text = fill(p, vals)
        if not linked:
            text = link_term(text, "regra_nova", L)
            linked = "k-term" in text
        how.append(text)
    how.insert(HOW_STATE, per[uf0]["how"])
    browser = {"default": uf0, "states": per}
    return {
        "uf": uf0,
        "options": [{"uf": uf, "name": names[uf]} for uf in order],
        "title": per[uf0]["title"],
        "support": Markup(per[uf0]["support_html"]),
        "gradual": per[uf0]["gradual"],
        "caption": fill(E["caption"], vals),
        "how_to_read": how,
        "how_state": HOW_STATE,
        "table_caption": fill(E["table_caption"], vals),
        "data_json": Markup(json.dumps(browser, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")),
    }
