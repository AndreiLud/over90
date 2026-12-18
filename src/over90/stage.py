"""Stage every monthly CSV into DuckDB without unpacking whole zips.

Each month is copied from its zip to data/interim/current.csv, read by sql/01_stage_month.sql
and deleted. Only months from settings.first_month on are staged.
"""

from __future__ import annotations

import shutil
import zipfile
from datetime import date

from .config import CSV_COLUMNS, Settings
from .db import run_sql
from .download import MEMBER_RE

HEADER = ";".join(CSV_COLUMNS)


def _check_header(path) -> None:
    with path.open("rb") as handle:
        first = handle.readline().decode("utf-8-sig").strip()
    if first != HEADER:
        raise ValueError(f"Unexpected header in {path.name}: {first[:120]}")


def _count_rows(path) -> int:
    lines = 0
    last = b"\n"
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1 << 22), b""):
            lines += chunk.count(b"\n")
            last = chunk[-1:]
    if last != b"\n":
        lines += 1
    return lines - 1  # header


def monthly_members(settings: Settings) -> list[tuple[str, str]]:
    """(zip file name, member name) for every staged month, oldest first."""
    members = []
    for path in sorted(settings.raw_dir.glob("scrdata_*.zip")):
        with zipfile.ZipFile(path) as archive:
            for name in archive.namelist():
                match = MEMBER_RE.match(name)
                if match and date(int(match.group(1)), int(match.group(2)), 1) >= settings.first_month:
                    members.append((path.name, name))
    return sorted(members, key=lambda item: item[1])


def stage(settings: Settings, con, log=print) -> int:
    run_sql(con, settings, "00_schema.sql")
    if settings.fixture_csv:
        _check_header(settings.fixture_csv)
        run_sql(con, settings, "01_stage_month.sql", csv_path=str(settings.fixture_csv),
                source_name=settings.fixture_csv.name, expected_rows=_count_rows(settings.fixture_csv))
        return 1
    current = settings.interim_dir / "current.csv"
    members = monthly_members(settings)
    for i, (zip_name, member) in enumerate(members, 1):
        with zipfile.ZipFile(settings.raw_dir / zip_name) as archive, archive.open(member) as src, \
                current.open("wb") as dst:
            shutil.copyfileobj(src, dst, 1 << 22)
        _check_header(current)
        run_sql(con, settings, "01_stage_month.sql", csv_path=str(current), source_name=member,
                expected_rows=_count_rows(current))
        if i % 12 == 0 or i == len(members):
            log(f"  staged {i}/{len(members)} months (last {member})")
    current.unlink(missing_ok=True)
    return len(members)
