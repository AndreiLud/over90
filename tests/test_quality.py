"""The quality checks must catch broken inputs."""

from __future__ import annotations

import duckdb
import pytest

from over90 import stage
from over90.db import connect, run_sql
from over90.fixture import FIXTURES, fixture_settings

# Column positions in the CSV (see CSV_COLUMNS in src/over90/config.py).
DATA_BASE, UF, SIZE, MODALITY, SUBMODALITY = 0, 1, 5, 6, 7
BUCKET_1, A_VENCER, OVERDUE_15_90, VENCIDA, ATIVA, INAD = 11, 17, 18, 20, 21, 22


def run_checks(tmp_path, transform):
    lines = (FIXTURES / "scrdata_fixture.csv").read_text(encoding="utf-8").splitlines()
    header, body = lines[0], lines[1:]
    body = transform(body)
    path = tmp_path / "broken.csv"
    path.write_text(header + "\n" + "\n".join(body) + "\n", encoding="utf-8")
    settings = fixture_settings(tmp_path).with_(fixture_csv=path)
    con = connect(settings)
    stage.stage(settings, con, log=lambda *_: None)
    run_sql(con, settings, "02_quality.sql", dict_dir=str(settings.dictionary_dir), uf_csv=str(settings.uf_csv),
            first_month=settings.first_month, identity_tolerance=float(settings.identity_tolerance),
            max_monthly_portfolio_change=float(settings.max_monthly_portfolio_change))
    return dict(con.execute("SELECT check_id, status FROM chk_results").fetchall())


def fields(line):
    return [f.strip('"') for f in line.split('";"')]


def join(parts):
    return '"' + '";"'.join(parts) + '"'


def edit(body, index, column, value):
    parts = fields(body[index])
    parts[column] = value
    body[index] = join(parts)
    return body


def unquote(body, index, column):
    """Make one field empty and unquoted, which DuckDB reads as NULL."""
    parts = fields(body[index])
    parts[column] = "\x00"
    body[index] = join(parts).replace('"\x00"', "")
    return body


def test_clean_fixture_passes(tmp_path):
    result = run_checks(tmp_path, lambda b: b)
    assert all(v in ("pass", "info") for v in result.values()), result


@pytest.mark.parametrize("name, transform, check", [
    ("negative amount", lambda b: edit(b, 5, OVERDUE_15_90, "-5,00"), "no_negative_values"),
    ("maturity buckets", lambda b: edit(b, 5, BUCKET_1, "1,00"), "identities"),
    ("overdue buckets", lambda b: edit(b, 5, VENCIDA, "1,00"), "identities"),
    ("a vencer plus vencida", lambda b: edit(b, 5, ATIVA, "99999999999,00"), "identities"),
    ("delinquent above portfolio", lambda b: edit(b, 5, INAD, "99999999999,00"), "delinquent_not_above_portfolio"),
    ("duplicate row", lambda b: b + [b[3]], "no_duplicates_raw_grain"),
    ("unknown label", lambda b: edit(b, 7, MODALITY, "Emprestimos"), "labels_in_dictionary"),
    ("missing month", lambda b: [x for x in b if not x.startswith('"2023-05')], "all_months_present"),
    ("unknown state", lambda b: edit(b, 9, UF, "XX"), "states_all"),
    ("empty category", lambda b: edit(b, 9, SUBMODALITY, ""), "no_empty_categories"),
    ("empty amount", lambda b: unquote(b, 9, ATIVA), "no_missing_values"),
    ("empty date", lambda b: unquote(b, 9, DATA_BASE), "no_missing_values"),
    ("rows lost in one month", lambda b: [x for x in b if not (x.startswith('"2023-05') and '"SP"' in x)],
     "portfolio_continuity"),
])
def test_broken_input_fails(tmp_path, name, transform, check):
    assert run_checks(tmp_path, transform)[check] == "fail", name


def test_quoted_empty_amount_stops_the_read(tmp_path):
    with pytest.raises(duckdb.Error):
        run_checks(tmp_path, lambda b: edit(b, 9, ATIVA, ""))
