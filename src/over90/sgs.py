"""Fetch the SGS delinquency series used to validate the SCR.data totals."""

from __future__ import annotations

import csv
import hashlib
import json
import time
import urllib.request
from datetime import date

from .config import SGS_NATIONAL, SGS_URL, Settings
from .download import USER_AGENT


def _fetch(code: int, start: date, end: date) -> list[dict]:
    url = SGS_URL.format(code=code, start=start.strftime("%d/%m/%Y"), end=end.strftime("%d/%m/%Y"))
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json"})
    for attempt in range(4):
        try:
            with urllib.request.urlopen(request, timeout=60) as resp:
                return json.load(resp)
        except Exception:
            if attempt == 3:
                raise
            time.sleep(2 ** attempt)
    return []


def fetch_series(code: int, start: date, end: date) -> list[tuple[str, float]]:
    """Monthly values as (YYYY-MM-01, percent). Requests are split in five-year pieces."""
    values = {}
    piece_start = start
    while piece_start <= end:
        piece_end = min(date(piece_start.year + 5, piece_start.month, 1), end)
        for row in _fetch(code, piece_start, piece_end):
            day, month, year = row["data"].split("/")
            values[f"{year}-{month}-{day}"] = float(row["valor"])
        piece_start = date(piece_end.year, piece_end.month, 1)
        if piece_end == end:
            break
    return sorted(values.items())


def uf_codes(settings: Settings) -> list[tuple[int, str, str]]:
    """(code, group, uf) for the regional series, from the state dictionary."""
    rows = []
    with settings.uf_csv.open(encoding="utf-8") as handle:
        for row in csv.DictReader(handle, delimiter=";"):
            rows += [(int(row["sgs_pf"]), "PF", row["uf"]), (int(row["sgs_pj"]), "PJ", row["uf"]),
                     (int(row["sgs_total"]), "Total", row["uf"])]
    return rows


def collect(settings: Settings, today: date | None = None, log=print) -> list[dict]:
    """Download national and state series. Returns rows for the sgs_series table."""
    today = today or date.today()
    if settings.fixture_sgs:
        return json.loads(settings.fixture_sgs.read_text(encoding="utf-8"))
    start = date(settings.first_month.year - 1, settings.first_month.month, 1)
    out_dir = settings.raw_dir / "sgs"
    out_dir.mkdir(parents=True, exist_ok=True)
    rows = []
    targets = [(code, group, "BR") for group, code in SGS_NATIONAL.items()] + uf_codes(settings)
    for code, group, uf in targets:
        try:
            series = fetch_series(code, start, today)
        except Exception as err:  # state series are informative only
            if uf != "BR":
                log(f"  SGS {code} ({uf} {group}) failed: {err}")
                continue
            raise
        (out_dir / f"{code}.json").write_text(json.dumps(series), encoding="utf-8")
        rows += [{"code": code, "grp": group, "uf": uf, "month": m, "value": v} for m, v in series]
    log(f"  SGS: {len(targets)} series, {len(rows)} values")
    return rows


def manifest_entry(rows: list[dict]) -> dict:
    national = [r for r in rows if r["uf"] == "BR"]
    blob = json.dumps(sorted((r["code"], r["month"], r["value"]) for r in rows)).encode()
    return {
        "national_codes": SGS_NATIONAL,
        "state_codes": "15861 to 15951, 27 codes each for PF, PJ and total (see data/dictionary/uf.csv)",
        "api": "https://api.bcb.gov.br/dados/serie/bcdata.sgs.{code}/dados?formato=json",
        "last_month": max((r["month"] for r in national), default=None),
        "values_sha256": hashlib.sha256(blob).hexdigest(),
    }
