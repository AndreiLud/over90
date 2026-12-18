"""Write the automatic block of project_docs/quality_log.md.

Only the part between the two markers is rewritten on each run, so the decisions written by
hand below it are kept.
"""

from __future__ import annotations

import re

from .config import Settings

MINUS = "\u2212"
NEGATIVE = re.compile(r"(?<![\w.-])-(?=\d)")

START = "<!-- auto:start -->"
END = "<!-- auto:end -->"

TEMPLATE = f"""# Quality log

Every run of `run_all.py` rewrites the block between the two markers. Status `fail` stops the
run before the site and Power BI data are written (only this file is rewritten), and the
monthly update publishes nothing. Status `alert` and
`info` are recorded and explained in the notes below the block.

{START}
{END}
"""


def minus(text: str) -> str:
    """Use the minus sign for negative numbers; dates such as 2026-10 and exponents stay as they are."""
    return NEGATIVE.sub(MINUS, text)


def _fmt(value, digits=2, signed=False):
    if value is None:
        return ""
    return minus(f"{value:+.{digits}f}" if signed else f"{value:.{digits}f}")


def render_block(con, settings: Settings) -> str:
    last = con.execute("SELECT strftime(max(month), '%Y-%m') FROM fact_credit").fetchone()[0]
    lines = [START, f"## Last run: data through {last}", "", "| Check | Status | Count | Detail |",
             "|---|---|---|---|"]
    for check_id, status, n_bad, detail in con.execute(
            "SELECT check_id, status, n_bad, detail FROM chk_results").fetchall():
        detail = minus((detail or "").replace("|", "/"))
        lines.append(f"| `{check_id}` | {status} | {n_bad} | {detail} |")

    alert = settings.sgs_range_alert_pp
    lines += ["", "### National rate against the SGS (SCR.data minus SGS, p.p.)", "",
              f"| Group | Months | Mean | Lowest (month) | Highest (month) | Range | Range above {alert:.1f} p.p. |",
              "|---|---|---|---|---|---|---|"]
    for r in con.execute("""SELECT grp, n_months, mean_diff, min_diff, strftime(month_min_diff, '%Y-%m'),
                                   max_diff, strftime(month_max_diff, '%Y-%m'), range_diff, alert
                            FROM sgs_national_summary ORDER BY grp""").fetchall():
        lines.append(f"| {r[0]} | {r[1]} | {_fmt(r[2], signed=True)} | {_fmt(r[3], signed=True)} ({r[4]}) | "
                     f"{_fmt(r[5], signed=True)} ({r[6]}) | {_fmt(r[7])} | {'yes' if r[8] else 'no'} |")

    lines += ["", "Yearly mean of the gap (p.p.):", "", "| Year | Total | PF | PJ |", "|---|---|---|---|"]
    for r in con.execute("""SELECT year(month) AS y,
                                   avg(diff_pp) FILTER (WHERE grp = 'Total'),
                                   avg(diff_pp) FILTER (WHERE grp = 'PF'),
                                   avg(diff_pp) FILTER (WHERE grp = 'PJ')
                            FROM sgs_national_check GROUP BY y ORDER BY y""").fetchall():
        lines.append(f"| {r[0]} | {_fmt(r[1], signed=True)} | {_fmt(r[2], signed=True)} | {_fmt(r[3], signed=True)} |")

    counts = con.execute("""SELECT n_cuts, n_eligible, n_unstable, n_flagged, share_eligible, share_flagged
                            FROM q5_counts""").fetchone()
    lines += ["", "### Attention rule in the latest month", "",
              f"{counts[0]} cuts with portfolio; {counts[1]} eligible ({100 * counts[4]:.1f}% of the portfolio); "
              f"{counts[2]} left out for an unstable portfolio; {counts[3]} flagged ({100 * counts[5]:.1f}% of the portfolio)."]

    lines += ["", "### Size-band reclassification events (moves between size bands inside one state, client type and modality)", "",
              "| Month | State | Client | Modality | Moved (R$ billion) | Share of the group |", "|---|---|---|---|---|---|"]
    events = con.execute("""SELECT strftime(month, '%Y-%m'), uf, client, modality_id, moved / 1e9, moved_share
                            FROM reclass_events ORDER BY month DESC, moved DESC LIMIT 15""").fetchall()
    for r in events:
        lines.append(f"| {r[0]} | {r[1]} | {r[2]} | `{r[3]}` | {r[4]:.1f} | {100 * r[5]:.0f}% |")
    n_events = con.execute("SELECT count(*) FROM reclass_events").fetchone()[0]
    lines.append("")
    lines.append(f"{n_events} events since the start of the window (the 15 most recent are listed).")

    lines += ["", "### December to January change of the national rate (p.p.)", "",
              "| Year | Total | PF | PJ |", "|---|---|---|---|"]
    for r in con.execute("""SELECT year,
                                   max(dec_to_jan_pp) FILTER (WHERE grp = 'Total'),
                                   max(dec_to_jan_pp) FILTER (WHERE grp = 'PF'),
                                   max(dec_to_jan_pp) FILTER (WHERE grp = 'PJ'),
                                   bool_or(is_break), bool_or(after_break)
                            FROM q_break GROUP BY year ORDER BY year""").fetchall():
        mark = " (first month of the new accounting rules)" if r[4] else (" (new rules)" if r[5] else "")
        lines.append(f"| {r[0]}{mark} | {_fmt(r[1], signed=True)} | {_fmt(r[2], signed=True)} | {_fmt(r[3], signed=True)} |")

    lines += ["", "### State series against the SGS regional series (informative)", "",
              "Different scope: the regional series count clients with at least R$ 1,000 of exposure and use the "
              "fiscal address; SCR.data counts operations above R$ 200 and uses the residence or head office.", "",
              "| Group | States | Mean gap | Smallest state mean | Largest state mean |", "|---|---|---|---|---|"]
    for r in con.execute("""SELECT grp, count(*), avg(mean_diff), min(mean_diff), max(mean_diff)
                            FROM sgs_uf_summary GROUP BY grp ORDER BY grp""").fetchall():
        lines.append(f"| {r[0]} | {r[1]} | {_fmt(r[2], signed=True)} | {_fmt(r[3], signed=True)} | {_fmt(r[4], signed=True)} |")
    lines.append(END)
    return "\n".join(lines)


def write_log(con, settings: Settings) -> None:
    path = settings.docs_dir / "quality_log.md"
    path.parent.mkdir(parents=True, exist_ok=True)
    text = path.read_text(encoding="utf-8") if path.exists() else TEMPLATE
    if START not in text or END not in text:
        text = TEMPLATE + "\n" + text
    head, rest = text.split(START, 1)
    _, tail = rest.split(END, 1)
    path.write_text(head + render_block(con, settings) + tail, encoding="utf-8")
