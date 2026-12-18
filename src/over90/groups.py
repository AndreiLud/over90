"""Modality groups: one set, names and order of modalities for every screen.

For each client type the groups are the four largest modalities by portfolio in the last month,
in that order, and then one group "outras" with everything else. The SCR modality "Outros
créditos" is a catch-all with no single meaning for a reader, so it never becomes a group of its
own: it goes into "outras" with the small modalities, even when it is larger than the fourth
named group (the export reports its share so this can be checked).

Every number by group is computed from the sums of its members, as a ratio of sums, like every
other rate in the project: a named group has one member, so its numbers are those of the modality.

The rule reads the last month, so a monthly update can change the set (the fourth group of
businesses was infrastructure from 2017 to 2025, rural credit before and after). Each full run
compares the new groups with those of the previous run (record_check) and records an alert in the
quality log when ids or order change.
"""

from __future__ import annotations

import json

from .config import Settings

REST_LABELS = {"label_pt": "Outras", "label_en": "Other", "short_pt": "Outras", "short_en": "Other"}


def define(con, settings: Settings) -> dict[str, list[dict]]:
    """Ordered groups of each client type: id, sort, labels (pt and en) and member modalities."""
    last = con.execute("SELECT max(month) FROM fact_credit").fetchone()[0]
    ranked = con.execute("""
        SELECT client, modality_id FROM series
        WHERE level = 'client_modality' AND month = ? AND portfolio > 0
        ORDER BY client, portfolio DESC, modality_id""", [last]).fetchall()
    with_data = set(con.execute("""SELECT DISTINCT client, modality_id FROM series
                                   WHERE level = 'client_modality' AND portfolio > 0""").fetchall())
    dims = {r[0]: dict(zip(("modality_id", "sort", "label_pt", "label_en", "short_pt", "short_en"), r))
            for r in con.execute("SELECT modality_id, sort, label_pt, label_en, short_pt, short_en FROM dim_modality ORDER BY sort").fetchall()}
    clients = [c for (c,) in con.execute("SELECT client FROM dim_client ORDER BY sort").fetchall()]
    out = {}
    for client in clients:
        named = [m for c, m in ranked if c == client and m != settings.modality_other_id][:settings.modality_named_groups]
        groups = [{"id": m, "sort": i + 1, **{k: dims[m][k] for k in REST_LABELS}, "members": [m]}
                  for i, m in enumerate(named)]
        rest = [m for m in dims if m not in named]
        # The rest group exists when any of its members ever had a portfolio for this client type.
        if any((client, m) in with_data for m in rest):
            groups.append({"id": settings.modality_rest_id, "sort": len(groups) + 1, **REST_LABELS, "members": rest})
        out[client] = groups
    return out


def mapping(defs: dict[str, list[dict]]) -> dict[tuple[str, str], str]:
    """(client, modality) to group id, for every member of every group."""
    return {(client, m): g["id"] for client, groups in defs.items() for g in groups for m in g["members"]}


def order(defs: dict[str, list[dict]], client: str) -> list[str]:
    return [g["id"] for g in defs.get(client, [])]


def _values(groups: dict[tuple[str, str], str]) -> str:
    return ", ".join(f"('{c}', '{m}', '{g}')" for (c, m), g in sorted(groups.items())) or "(NULL, NULL, NULL)"


def latest_cells(con, settings: Settings, groups: dict[tuple[str, str], str]) -> list[dict]:
    """The latest month of every group, for the country ('BR') and each state.

    Rate, rate a year before, 12-month change, normal range of the change (10th and 90th
    percentiles of the group's own past changes that do not cross the accounting change, the same
    rule as 04_series.sql), portfolio now and a year before, big_enough (portfolio of at least the
    minimum now and a year before) and above_range (change above the threshold with enough history).
    """
    last = con.execute("SELECT max(month) FROM fact_credit").fetchone()[0]
    rows = con.execute(f"""
        WITH mg(client, modality_id, grp) AS (VALUES {_values(groups)}),
        monthly AS (
            SELECT coalesce(s.uf, 'BR') AS uf, s.client, mg.grp, s.month,
                   sum(s.portfolio) AS portfolio, sum(s.delinquent) AS delinquent, sum(s.overdue_15_90) AS overdue_15_90
            FROM series s JOIN mg ON mg.client = s.client AND mg.modality_id = s.modality_id
            WHERE s.level IN ('uf_client_modality', 'client_modality')
            GROUP BY ALL),
        yoy AS (
            SELECT a.uf, a.client, a.grp, a.month, a.portfolio, b.portfolio AS prev_portfolio,
                   100 * a.delinquent / nullif(a.portfolio, 0) AS rate,
                   100 * b.delinquent / nullif(b.portfolio, 0) AS prev_rate,
                   100 * a.delinquent / nullif(a.portfolio, 0) - 100 * b.delinquent / nullif(b.portfolio, 0) AS d_rate,
                   100 * a.overdue_15_90 / nullif(a.portfolio, 0) AS rate_1590,
                   d.band_valid AND a.portfolio > 0 AND b.portfolio > 0 AS band_valid
            FROM monthly a
            JOIN dim_date d ON d.month = a.month
            LEFT JOIN monthly b ON b.uf = a.uf AND b.client = a.client AND b.grp = a.grp
                               AND b.month = (a.month - INTERVAL 12 MONTH)::DATE),
        band AS (
            SELECT uf, client, grp,
                   quantile_cont(d_rate, {float(settings.band_hi_q)}) AS band_hi,
                   quantile_cont(d_rate, {float(settings.band_lo_q)}) AS band_lo,
                   count(d_rate) AS band_n
            FROM yoy WHERE band_valid AND month < ? GROUP BY ALL)
        SELECT y.uf, y.client, y.grp, y.month, y.portfolio, y.prev_portfolio, y.rate, y.prev_rate, y.d_rate, y.rate_1590,
               b.band_lo, b.band_hi, coalesce(b.band_n, 0) AS band_n,
               coalesce(y.d_rate > greatest(b.band_hi, 0) AND b.band_n >= {int(settings.min_band_obs)}, false) AS above_range,
               coalesce(y.portfolio >= {float(settings.min_portfolio)}
                        AND y.prev_portfolio >= {float(settings.min_portfolio)}, false) AS big_enough
        FROM yoy y LEFT JOIN band b USING (uf, client, grp)
        WHERE y.month = ?
        ORDER BY y.client, y.grp, y.uf""", [last, last]).fetchall()
    keys = ("uf", "client", "group", "month", "portfolio", "prev_portfolio", "rate", "prev_rate", "d_rate", "rate_1590",
            "band_lo", "band_hi", "band_n", "above_range", "big_enough")
    return [dict(zip(keys, r)) for r in rows]


def contributions(con, groups: dict[tuple[str, str], str]) -> dict[tuple[str, str], dict]:
    """Rate, mix and total effect of each group in the decomposition of its client type's change.

    The shift-share effects of the cells add up, so a group's effect is the sum of its members'.
    """
    out: dict[tuple[str, str], dict] = {}
    for client, modality, rate_e, mix_e in con.execute(
            "SELECT grp, modality_id, rate_effect, mix_effect FROM q4_by_modality WHERE grp IN ('PF', 'PJ')").fetchall():
        g = groups.get((client, modality))
        if g is None:
            continue
        acc = out.setdefault((client, g), {"rate_effect": 0.0, "mix_effect": 0.0, "total_effect": 0.0})
        acc["rate_effect"] += rate_e
        acc["mix_effect"] += mix_e
        acc["total_effect"] += rate_e + mix_e
    return out


def client_portfolio(con) -> dict[str, float]:
    """Portfolio of each client type in the last month."""
    return dict(con.execute("""SELECT client, portfolio FROM series
                               WHERE level = 'client' AND month = (SELECT max(month) FROM fact_credit)""").fetchall())


def shares(con, settings: Settings, defs: dict[str, list[dict]], cells: list[dict]) -> dict:
    """Portfolio and share of each group in its client type, and how "Outros créditos" alone compares."""
    totals = client_portfolio(con)
    other = dict(con.execute("""SELECT client, portfolio FROM series WHERE level = 'client_modality' AND modality_id = ?
                                AND month = (SELECT max(month) FROM fact_credit)""", [settings.modality_other_id]).fetchall())
    national = {(c["client"], c["group"]): c for c in cells if c["uf"] == "BR"}
    out = {}
    for client, groups in defs.items():
        total = totals.get(client) or 0.0
        portfolio = {g["id"]: (national.get((client, g["id"])) or {}).get("portfolio") or 0.0 for g in groups}
        share = {gid: (p / total if total else None) for gid, p in portfolio.items()}
        named = [g["id"] for g in groups if g["id"] != settings.modality_rest_id]
        other_share = (other.get(client) or 0.0) / total if total else None
        fourth = named[-1] if len(named) == settings.modality_named_groups else None
        out[client.lower()] = {
            "order": [g["id"] for g in groups], "portfolio": portfolio, "share": share,
            "rest_share": share.get(settings.modality_rest_id),
            "other_credit_share": other_share,
            "other_credit_above_fourth": (other_share is not None and fourth is not None and other_share > share[fourth]),
        }
    return out


def previous_order(labels_path) -> dict[str, list[str]] | None:
    """Group ids per client type in the labels.json of the previous run, or None without one."""
    try:
        previous = json.loads(labels_path.read_text(encoding="utf-8")).get("modality_groups")
    except (OSError, ValueError):
        return None
    if not previous:
        return None
    return {client: [g["id"] for g in groups] for client, groups in previous.items()}


def compare(defs: dict[str, list[dict]], previous: dict[str, list[str]] | None) -> dict:
    """Status of the group check: 'info' without a previous run, 'pass' when ids and order are the same,
    'alert' when they changed (texts and screens that name a group must then be read again)."""
    now = {client: order(defs, client) for client in defs}
    show = lambda o: "; ".join(f"{c}: {', '.join(ids)}" for c, ids in sorted(o.items()))  # noqa: E731
    if previous is None:
        return {"status": "info", "n_bad": 0, "detail": f"no previous run to compare; now {show(now)}"}
    changed = sorted(c for c in set(now) | set(previous) if now.get(c) != previous.get(c))
    if not changed:
        return {"status": "pass", "n_bad": 0, "detail": f"same groups and order as the previous run: {show(now)}"}
    return {"status": "alert", "n_bad": len(changed),
            "detail": "groups changed since the previous run; read again the texts that name a group. "
                      + " / ".join(f"{c} was {', '.join(previous.get(c, []))}, now {', '.join(now.get(c, []))}" for c in changed)}


def record_check(con, settings: Settings, log=print) -> dict:
    """Compare this run's groups with the previous run's site/data/labels.json and record the result in
    chk_results as `modality_groups_same` (an alert does not stop the run)."""
    result = compare(define(con, settings), previous_order(settings.site_data_dir / "labels.json"))
    con.execute("DELETE FROM chk_results WHERE check_id = 'modality_groups_same'")
    con.execute("INSERT INTO chk_results VALUES ('modality_groups_same', ?, ?, ?)",
                [result["status"], result["n_bad"], result["detail"]])
    if result["status"] == "alert":
        log(f"ALERT modality_groups_same: {result['detail']}")
    return result
