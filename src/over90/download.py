"""Download the SCR.data annual zips and keep data/manifest.json in step with them.

The Banco Central rewrites past zips from time to time, so every file is identified by its
size, the server's Last-Modified header and its sha256.
"""

from __future__ import annotations

import hashlib
import json
import re
import shutil
import urllib.error
import urllib.request
import zipfile
from datetime import date
from pathlib import Path

from .config import ZIP_URL, Settings

USER_AGENT = "over90-data-pipeline/1.0"
MEMBER_RE = re.compile(r"^scrdata_(\d{4})(\d{2})\.csv$")


def _request(url: str, method: str = "GET") -> urllib.request.Request:
    return urllib.request.Request(url, method=method, headers={"User-Agent": USER_AGENT})


def remote_info(year: int) -> dict | None:
    """HEAD one annual zip. Returns None when the year does not exist yet."""
    url = ZIP_URL.format(year=year)
    try:
        with urllib.request.urlopen(_request(url, "HEAD"), timeout=60) as resp:
            return {
                "year": year,
                "url": url,
                "bytes": int(resp.headers["Content-Length"]),
                "last_modified": resp.headers.get("Last-Modified", ""),
            }
    except urllib.error.HTTPError as err:
        if err.code == 404:
            return None
        raise


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def zip_months(path: Path) -> list[str]:
    """Months (YYYY-MM) inside one annual zip, from the member file names."""
    months = []
    with zipfile.ZipFile(path) as archive:
        for name in archive.namelist():
            match = MEMBER_RE.match(name)
            if not match:
                raise ValueError(f"Unexpected file {name!r} in {path.name}")
            months.append(f"{match.group(1)}-{match.group(2)}")
    return sorted(months)


def load_manifest(settings: Settings) -> dict:
    if settings.manifest_path.exists():
        return json.loads(settings.manifest_path.read_text(encoding="utf-8"))
    return {}


def _years(settings: Settings, today: date) -> range:
    return range(settings.first_year, today.year + 1)


def check_remote(settings: Settings, today: date | None = None) -> list[str]:
    """Compare the server with the manifest. Returns a list of human-readable changes."""
    today = today or date.today()
    known = {f["year"]: f for f in load_manifest(settings).get("zips", [])}
    changes = []
    for year in _years(settings, today):
        info = remote_info(year)
        old = known.get(year)
        if info is None:
            if old:
                changes.append(f"{year}: removed from the server")
            continue
        if old is None:
            changes.append(f"{year}: new file")
        elif (info["bytes"], info["last_modified"]) != (old["bytes"], old["last_modified"]):
            changes.append(f"{year}: changed ({old['last_modified']} -> {info['last_modified']})")
    return changes


def download_all(settings: Settings, today: date | None = None, log=print) -> list[dict]:
    """Download missing or changed zips and return the manifest entries."""
    today = today or date.today()
    settings.raw_dir.mkdir(parents=True, exist_ok=True)
    known = {f["year"]: f for f in load_manifest(settings).get("zips", [])}
    entries = []
    for year in _years(settings, today):
        info = remote_info(year)
        if info is None:
            log(f"  {year}: not published yet")
            continue
        local = settings.raw_dir / f"scrdata_{year}.zip"
        old = known.get(year)
        if old:
            fresh = (info["bytes"], info["last_modified"]) == (old["bytes"], old["last_modified"]) \
                and local.exists() and local.stat().st_size == info["bytes"] and sha256(local) == old["sha256"]
        else:
            # First run without a manifest: a local file of the same size is taken as current.
            fresh = local.exists() and local.stat().st_size == info["bytes"]
        if fresh:
            log(f"  {year}: up to date")
        else:
            log(f"  {year}: downloading {info['bytes'] / 1e6:.0f} MB")
            part = local.with_suffix(".part")
            with urllib.request.urlopen(_request(info["url"]), timeout=600) as resp, part.open("wb") as out:
                shutil.copyfileobj(resp, out, 1 << 20)
            if part.stat().st_size != info["bytes"]:
                raise IOError(f"{year}: expected {info['bytes']} bytes, got {part.stat().st_size}")
            part.replace(local)
        months = zip_months(local)
        entries.append({
            **info,
            "sha256": sha256(local),
            "first_month": months[0],
            "last_month": months[-1],
            "months": len(months),
        })
    return entries


def local_entries(settings: Settings) -> list[dict]:
    """Manifest entries for the zips already in data/raw, keeping the server fields when known."""
    known = {f["year"]: f for f in load_manifest(settings).get("zips", [])}
    entries = []
    for path in sorted(settings.raw_dir.glob("scrdata_*.zip")):
        year = int(path.stem.split("_")[1])
        if year < settings.first_year:
            continue
        months = zip_months(path)
        old = known.get(year, {})
        entries.append({
            "year": year, "url": ZIP_URL.format(year=year), "bytes": path.stat().st_size,
            "last_modified": old.get("last_modified", ""), "sha256": sha256(path),
            "first_month": months[0], "last_month": months[-1], "months": len(months),
        })
    return entries


def write_manifest(settings: Settings, zips: list[dict], sgs: dict) -> None:
    manifest = {
        "source": "SCR.data, Banco Central do Brasil (version 2 monthly files)",
        "dataset_page": "https://dadosabertos.bcb.gov.br/dataset/scr_data",
        "license": "Open Database License (ODbL) 1.0",
        "zips": zips,
        "sgs": sgs,
    }
    settings.manifest_path.write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
