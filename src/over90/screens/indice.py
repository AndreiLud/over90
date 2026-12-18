"""Chapter 3, "Que crédito piorou mais?": each type of credit of a client type against its own average before
the pandemic, in "vezes" (times), on one linear axis shared by every panel and both client types
(site/js/charts/index.js).

The title names the type of credit furthest above its own level before (facts.periods.index_by_group, by
client, "top"); the support counts how many are above that level. Both follow the client selector: this
module writes the individuals' version and the chart module rewrites them from the same strings and the
same facts when the reader picks businesses. Names come from labels.json modality_groups.
"""

from __future__ import annotations

import math

from ..render import fill, month_short, num

# Client type the page opens on (the first button of the selector).
FIRST_CLIENT = "PF"


def times_word(index: float, lang: str, I: dict) -> str:  # noqa: E741
    """"vez" below 2 and "vezes" from 2 in Portuguese, on the rounded value shown (1,95 → "2,0 vezes"),
    as "ponto"/"pontos"; English says "times" (site/js/charts/index.js does the same)."""
    return I["times_one"] if shown_times(index) < 2 else I["times_many"]


def group_name(client: str, group: str, lang: str, D: dict, I: dict) -> str:  # noqa: E741
    """Name of a type of credit (labels.json modality_groups); the catch-all group reads as a noun phrase."""
    if group == "outras":
        return I["group_other"]
    for g in D["labels"]["modality_groups"][client]:
        if g["id"] == group:
            return g["label_pt" if lang == "pt" else "label_en"]
    raise KeyError(f"credit group {client}|{group} missing in labels.json modality_groups")


def client_lc(client: str, L: dict) -> str:
    return L["common"]["pf" if client == "PF" else "pj"].lower()


def title(client: str, D: dict, lang: str, L: dict) -> str:
    I = L["indice"]  # noqa: E741
    top = D["facts"]["periods"]["index_by_group"]["by_client"][client]["top"]
    return fill(I["title"], {"group": group_name(client, top["group"], lang, D, I), "client_lc": client_lc(client, L),
                             "times": num(top["index"] / 100, 1, lang), "times_word": times_word(top["index"], lang, I)})


def shown_times(index: float) -> float:
    """The index in times as the chart shows it, with one decimal (the same rounding as the formatters)."""
    return float(num(index / 100, 1, "en"))


def counts(client: str, D: dict) -> tuple[int, int]:
    """Types of credit above their level before the pandemic, counted as the chart shows them with one decimal
    (one at 101 reads 1,0x and is not counted: facts n_above_shown), and the number of types."""
    block = D["facts"]["periods"]["index_by_group"]["by_client"][client]
    return block["n_above_shown"], block["n_groups"]


def support(client: str, D: dict, lang: str, L: dict) -> str:
    I = L["indice"]  # noqa: E741
    n_above, n_groups = counts(client, D)
    variant = "none" if n_above == 0 else "all" if n_above == n_groups else "one" if n_above == 1 else "some"
    return fill(I["support"][variant], {"n_above": num(n_above, 0, lang), "n_groups": num(n_groups, 0, lang),
                                        "client_lc": client_lc(client, L), "one": times_x(1, lang, I)})


def times_x(v: float, lang: str, I: dict) -> str:  # noqa: E741
    """A value of the axis in "vezes": 1x, 5x (whole numbers) or 1,5x (site/js/charts/index.js xText)."""
    return fill(I["x"], {"v": num(v, 0 if float(v).is_integer() else 1, lang)})


def axis_top(D: dict) -> int:
    """Top of the shared axis: the highest index of both client types (every type of credit and the client
    type as a whole), rounded up to a whole "vez", at least 2 (site/js/charts/index.js computes the same)."""
    top = max(row[3] for row in D["periods"]["group_index"] if row[0] in ("PF", "PJ")) / 100
    return max(2, math.ceil(top - 1e-9))


def base_period(D: dict) -> dict:
    """The base of the index: the period whose id the pipeline gives (facts index_by_group.base_period_id)."""
    base_id = D["facts"]["periods"]["index_by_group"]["base_period_id"]
    return next(p for p in D["periods"]["periods"] if p["id"] == base_id)


def _add_months(key: str, k: int) -> str:
    i = int(key[:4]) * 12 + int(key[5:7]) - 1 + k
    return f"{i // 12}-{i % 12 + 1:02d}"


def texts(D: dict, lang: str, L: dict, ctx: dict) -> dict:
    I = L["indice"]  # noqa: E741
    f = D["facts"]
    base = base_period(D)
    brk = f["accounting_change"]["month"]
    vals = ctx | {
        "base_start": month_short(base["start"], lang, L), "base_end": month_short(base["end"], lang, L),
        "start": month_short(f["meta"]["first_month"], lang, L), "end": month_short(f["meta"]["last_month"], lang, L),
        # The named types: every group but the catch-all one (labels.json, the same set on every screen).
        "n_named": num(sum(1 for g in D["labels"]["modality_groups"][FIRST_CLIENT] if g["id"] != "outras"), 0, lang),
        # The 12-month average inside the new rule: its first full window ends 11 months after the rule.
        "restart": month_short(_add_months(brk, 11), lang, L),
        # Marks of the shared axis, as the chart writes them.
        "zero": times_x(0, lang, I), "one": times_x(1, lang, I), "two": times_x(2, lang, I),
        "top": times_x(axis_top(D), lang, I),
    }
    return {
        "title": title(FIRST_CLIENT, D, lang, L),
        "support": support(FIRST_CLIENT, D, lang, L),
        "caption": fill(I["caption"], vals),
        "how_to_read": [fill(p, vals) for p in I["how_to_read"]],
        # The table itself is drawn by the chart module (it follows the selector); its caption starts here.
        "table_caption": fill(I["table_caption"], vals | {"client": L["common"]["pf" if FIRST_CLIENT == "PF" else "pj"],
                                                          "month": vals["end"]}),
    }
