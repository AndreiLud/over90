"""End-to-end runs on the synthetic CSV: no download, a few seconds each."""

from __future__ import annotations

import csv
import json
from decimal import Decimal

import duckdb
import pytest

import run_all
from over90 import pipeline
from over90.fixture import FIXTURES, fixture_settings


def facts(work):
    return json.loads((work / "site" / "data" / "facts.json").read_text(encoding="utf-8"))


def test_pipeline_runs_and_every_check_passes(fixture_run):
    assert fixture_run["code"] == 0
    con = duckdb.connect(str(fixture_run["settings"].db_path), read_only=True)
    statuses = dict(con.execute("SELECT check_id, status FROM chk_results").fetchall())
    assert statuses and all(s in ("pass", "info") for s in statuses.values()), statuses


def test_national_rate_matches_an_independent_count_of_the_csv(fixture_run):
    """Recompute the last month's national rate straight from the CSV, without DuckDB."""
    f = facts(fixture_run["work"])
    last = f["meta"]["last_month"]
    portfolio = delinquent = Decimal(0)
    with (FIXTURES / "scrdata_fixture.csv").open(encoding="utf-8-sig", newline="") as handle:
        for row in csv.DictReader(handle, delimiter=";"):
            if row["data_base"].startswith(last):
                portfolio += Decimal(row["carteira_ativa"].replace(",", "."))
                delinquent += Decimal(row["carteira_inadimplencia"].replace(",", "."))
    assert f["national"]["total"]["rate"] == pytest.approx(float(100 * delinquent / portfolio), abs=1e-4)
    assert f["national"]["total"]["portfolio"] == pytest.approx(float(portfolio), rel=1e-12)


def test_decomposition_adds_up_in_facts(fixture_run):
    for block in facts(fixture_run["work"])["decomposition"].values():
        assert block["rate_effect_pp"] + block["mix_effect_pp"] == pytest.approx(block["change_pp"], abs=1e-3)


def test_attention_list_keeps_only_eligible_cuts(fixture_run):
    data = json.loads((fixture_run["work"] / "site" / "data" / "attention.json").read_text(encoding="utf-8"))
    keys = {(c["uf"], c["client"], c["modality"], c["size"]) for c in data["cuts"]}
    assert ("SP", "PF", "emprestimos", "pf_ate1") in keys
    assert ("AC", "PJ", "rural", "pj_micro") not in keys          # below the minimum portfolio
    assert not any(k[3].endswith("_indisp") for k in keys)        # unknown size or income band
    assert [c["position"] for c in data["cuts"]] == sorted(c["position"] for c in data["cuts"])


def test_parquet_totals_match_facts(fixture_run):
    f = facts(fixture_run["work"])
    path = fixture_run["work"] / "powerbi" / "data" / "fact_credit.parquet"
    got = duckdb.sql(f"""SELECT sum(portfolio), 100 * sum(delinquent) / sum(portfolio) FROM '{path}'
                          WHERE strftime(month, '%Y-%m') = '{f["meta"]["last_month"]}'""").fetchone()
    assert got[0] == pytest.approx(f["national"]["total"]["portfolio"], rel=1e-9)
    assert got[1] == pytest.approx(f["national"]["total"]["rate"], abs=1e-4)


def test_site_files_exist(fixture_run):
    data = fixture_run["work"] / "site" / "data"
    for name in ("facts.json", "labels.json", "national.json", "states.json", "heatmap.json",
                 "decomposition.json", "attention.json", "backtest.json", "uf/SP.json"):
        assert (data / name).exists(), name
    national = json.loads((data / "national.json").read_text(encoding="utf-8"))
    assert len(national["series"]["Total"]) == fixture_run["settings"].site_months


def test_every_cited_change_has_a_direction(fixture_run):
    f = facts(fixture_run["work"])
    for block in f["national"].values():
        assert block["direction"] in ("up", "down", "flat")
    for item in f["states"]["top"] + f["states"]["bottom"] + f["attention"]["top"]:
        assert item["direction"] in ("up", "down", "flat")
    for g in ("pf", "pj"):
        for item in f["modalities"][g]["top"] + f["sizes"][g]["top"]:
            assert item["direction"] in ("up", "down", "flat")


def test_a_falling_rate_turns_every_sentence_around(tmp_path):
    from fixtures.make_fixture import build

    csv_path, sgs_path = tmp_path / "falling.csv", tmp_path / "falling_sgs.json"
    build(csv_path, sgs_path, falling=True)
    work = tmp_path / "out"
    settings = fixture_settings(work).with_(fixture_csv=csv_path, fixture_sgs=sgs_path)
    con, _, _ = pipeline.build(settings, log=lambda *_: None)
    assert not pipeline.failed_checks(con)
    from over90 import export
    f = export.export_all(con, settings)["facts"]
    assert f["national"]["total"]["direction"] == "down"
    assert f["decomposition"]["total"]["direction"] == "down"
    assert f["states"]["largest_contribution"]["direction"] == "down"
    assert f["states"]["largest_contribution"]["share_of_change"] > 0


def _run_with_sgs(tmp_path, edit):
    rows = json.loads((FIXTURES / "sgs_fixture.json").read_text(encoding="utf-8"))
    path = tmp_path / "sgs.json"
    path.write_text(json.dumps(edit(rows)), encoding="utf-8")
    settings = fixture_settings(tmp_path / "out").with_(fixture_sgs=path)
    con, _, _ = pipeline.build(settings, log=lambda *_: None)
    return dict(con.execute("SELECT check_id, status FROM chk_results").fetchall())


def test_sgs_jump_in_the_last_month_stops_the_update(tmp_path):
    def jump(rows):
        last = max(r["month"] for r in rows)
        return [r | {"value": r["value"] + 1.0} if r["month"] == last and r["grp"] == "PF" else r for r in rows]
    assert _run_with_sgs(tmp_path, jump)["sgs_gap_latest"] == "fail"


def test_missing_sgs_month_stops_the_update(tmp_path):
    def drop(rows):
        last = max(r["month"] for r in rows)
        return [r for r in rows if r["month"] != last]
    assert _run_with_sgs(tmp_path, drop)["sgs_gap_latest"] == "fail"


def test_failed_check_leaves_outputs_untouched(tmp_path, monkeypatch):
    work = tmp_path / "out"
    assert run_all.main(["--fixture", str(work)]) == 0
    before = (work / "site" / "data" / "facts.json").read_bytes()
    bad = tmp_path / "bad.csv"
    lines = (FIXTURES / "scrdata_fixture.csv").read_text(encoding="utf-8").splitlines()
    bad.write_text("\n".join(lines + [lines[3]]) + "\n", encoding="utf-8")   # duplicate row
    monkeypatch.setattr(run_all, "fixture_settings", lambda w: fixture_settings(w).with_(fixture_csv=bad))
    assert run_all.main(["--fixture", str(work)]) == 1
    assert (work / "site" / "data" / "facts.json").read_bytes() == before
