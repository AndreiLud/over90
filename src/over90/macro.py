"""Macro context series from the Banco Central SGS: the Selic target and the unemployment rate.

* 432, "Taxa de juros - Meta Selic definida pelo Copom" (% a.a., daily): the value in force on
  the last day of each month.
* 24369, "Taxa de desocupação - PNADC" (%, monthly, source IBGE): PNAD Contínua, moving
  quarter ending in the month.

The names are checked against the SGS metadata service on every run, so a code that starts to
mean something else stops the update instead of feeding a wrong series to the site.
"""

from __future__ import annotations

import json
import time
import urllib.request
from datetime import date

from .config import Settings
from .download import USER_AGENT
from .sgs import fetch_series

METADATA_URL = "https://www3.bcb.gov.br/sgspub/rest/consulta-publica/detalhes"
MACRO = {
    "selic": {"code": 432, "name": "Taxa de juros - Meta Selic definida pelo Copom", "daily": True},
    "unemployment": {"code": 24369, "name": "Taxa de desocupação - PNADC", "daily": False},
}


def check_metadata() -> dict:
    """Official name, unit and source of each series, from the SGS metadata service."""
    body = json.dumps([spec["code"] for spec in MACRO.values()]).encode()
    request = urllib.request.Request(METADATA_URL, data=body, method="POST", headers={
        "User-Agent": USER_AGENT, "Content-Type": "application/json", "Accept": "application/json"})
    for attempt in range(4):
        try:
            with urllib.request.urlopen(request, timeout=60) as resp:
                found = {s["id"]: s for s in json.load(resp)["series"]}
            break
        except Exception:
            if attempt == 3:
                raise
            time.sleep(2 ** attempt)
    out = {}
    for key, spec in MACRO.items():
        meta = found.get(spec["code"])
        if meta is None or meta["nome"].strip() != spec["name"]:
            got = meta["nome"] if meta else "nothing"
            raise RuntimeError(f"SGS {spec['code']} is now '{got}', expected '{spec['name']}'")
        out[key] = {"code": spec["code"], "name": meta["nome"].strip(), "unit": meta["unidade"]["sigla"].strip(),
                    "source": "/".join(meta["fontes"]), "frequency": meta["periodicidade"]}
    return out


def month_end_values(daily: list[tuple[str, float]], today: date) -> list[tuple[str, float]]:
    """Last value of each month, ignoring dates after today (the target is published ahead)."""
    last = {}
    for day, value in daily:
        if date.fromisoformat(day) <= today:
            last[day[:7] + "-01"] = value
    return sorted(last.items())


def collect(settings: Settings, today: date | None = None, log=print) -> tuple[list[dict], dict]:
    """Rows (series, code, month, value) and the metadata of each series."""
    today = today or date.today()
    if settings.fixture_macro:
        rows = json.loads(settings.fixture_macro.read_text(encoding="utf-8"))
        meta = {key: {"code": spec["code"], "name": spec["name"]} for key, spec in MACRO.items()}
        return rows, meta
    meta = check_metadata()
    out_dir = settings.raw_dir / "sgs"
    out_dir.mkdir(parents=True, exist_ok=True)
    rows = []
    for key, spec in MACRO.items():
        values = fetch_series(spec["code"], settings.macro_start, today)
        (out_dir / f"{spec['code']}.json").write_text(json.dumps(values), encoding="utf-8")
        if spec["daily"]:
            values = month_end_values(values, today)
        rows += [{"series": key, "code": spec["code"], "month": m, "value": v} for m, v in values]
    log(f"  Macro: {len(MACRO)} series, {len(rows)} monthly values")
    return rows, meta


def manifest_entry(con) -> dict:
    """Code, official name and last month of each macro series, for data/manifest.json."""
    out = {}
    for series, code, name, last, n in con.execute("""
            SELECT m.series, m.code, m.name, strftime(max(s.month), '%Y-%m'), count(s.month)
            FROM macro_meta m LEFT JOIN macro_series s USING (series)
            GROUP BY ALL ORDER BY m.series""").fetchall():
        out[series] = {"code": code, "name": name, "last_month": last, "months": n,
                       "api": f"https://api.bcb.gov.br/dados/serie/bcdata.sgs.{code}/dados?formato=json"}
    return out
