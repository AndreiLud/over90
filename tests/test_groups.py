"""Modality groups: the rule that defines them and every number computed by group."""

from __future__ import annotations

import json
from datetime import date

import duckdb
import pytest

import helpers
from helpers import cell, make_db, months
from over90 import export, groups, periods
from over90.config import Settings

S = Settings(first_month=date(2020, 1, 1), first_year=2020, break_month=date(2030, 1, 1), min_band_obs=3)
MS = months(date(2020, 1, 1), 30)
LAST, PREV = MS[-1], MS[-13]
RAW = {"imobiliario": "Financiamentos imobiliários", "financiamentos": "Financiamentos", "outros": "Outros créditos",
       "descontos": "Direitos creditórios descontados", "exportacao": "Financiamentos à exportação"}
# Portfolio in billions in the last month: "outros" is the third largest of individuals, larger than
# the fourth named modality, and must still go to the rest group.
PF_SIZE = {"emprestimos": 10, "imobiliario": 9, "outros": 8, "rural": 7, "financiamentos": 6, "descontos": 0.6, "exportacao": 0.4}
PJ_SIZE = {"emprestimos": 5, "outros": 3}
STEPS = ("04_series.sql", "05_reclassification.sql", "06_q1_national.sql", "08_q2_uf.sql", "09_q3_modality.sql",
         "10_q4_decomposition.sql")


def rate_path(i: int, k: int, uf: str) -> float:
    """A rate that moves differently in each cell and rises at the end."""
    wiggle = 0.004 * ((i * (k + 2) + len(uf)) % 5) / 4
    return 0.02 + 0.005 * k + wiggle + (0.01 if i >= len(MS) - 6 and k % 2 == 0 else 0)


@pytest.fixture(scope="module")
def db():
    mp = pytest.MonkeyPatch()
    for mid, raw in RAW.items():
        mp.setitem(helpers.RAW["modality"], mid, raw)
    cells = []
    for uf, scale in (("SP", 1.0), ("RJ", 0.4)):
        for client, sizes in (("PF", PF_SIZE), ("PJ", PJ_SIZE)):
            size = "pf_ate1" if client == "PF" else "pj_grande"
            for k, (mod, bn) in enumerate(sizes.items()):
                for i, m in enumerate(MS):
                    cells.append(cell(m, uf=uf, client=client, mod=mod, size=size,
                                      portfolio=bn * 1e9 * scale * (1 + 0.01 * i), rate=rate_path(i, k, uf)))
    con = make_db(cells, S, steps=STEPS)
    yield con
    mp.undo()


def test_four_largest_named_modalities_then_the_rest(db):
    defs = groups.define(db, S)
    assert [g["id"] for g in defs["PF"]] == ["emprestimos", "imobiliario", "rural", "financiamentos", "outras"]
    rest = defs["PF"][-1]
    assert "outros" in rest["members"] and "descontos" in rest["members"] and "exportacao" in rest["members"]
    assert (rest["label_pt"], rest["label_en"]) == ("Outras", "Other")
    assert defs["PF"][0]["label_pt"] == "Empréstimos" and defs["PF"][0]["members"] == ["emprestimos"]
    # Businesses have one named modality here; "Outros créditos" still goes to the rest.
    assert [g["id"] for g in defs["PJ"]] == ["emprestimos", "outras"]
    mapping = groups.mapping(defs)
    assert mapping[("PF", "outros")] == "outras" and mapping[("PJ", "outros")] == "outras"
    # Every modality of the dictionary belongs to exactly one group of each client type.
    all_mods = {m for (m,) in db.execute("SELECT modality_id FROM dim_modality").fetchall()}
    for client in ("PF", "PJ"):
        members = [m for g in defs[client] for m in g["members"]]
        assert sorted(members) == sorted(all_mods)


def test_shares_report_when_other_credit_is_larger_than_the_fourth_group(db):
    defs = groups.define(db, S)
    cells = groups.latest_cells(db, S, groups.mapping(defs))
    sh = groups.shares(db, S, defs, cells)
    total = sum(PF_SIZE.values())
    assert sh["pf"]["share"]["emprestimos"] == pytest.approx(10 / total)
    assert sh["pf"]["share"]["outras"] == pytest.approx((8 + 0.6 + 0.4) / total)
    assert sum(sh["pf"]["share"].values()) == pytest.approx(1.0)
    assert sh["pf"]["other_credit_share"] == pytest.approx(8 / total)
    assert sh["pf"]["other_credit_above_fourth"] is True
    # Fewer than four named groups: nothing to compare.
    assert sh["pj"]["other_credit_above_fourth"] is False


def test_a_named_group_is_its_modality(db):
    """Cells of a one-member group equal the modality cells of 09_q3_modality.sql."""
    cells = groups.latest_cells(db, S, groups.mapping(groups.define(db, S)))
    got = {(c["uf"], c["client"], c["group"]): c for c in cells}
    rows = db.execute("""SELECT uf, client, modality_id, rate, d_rate, band_lo, band_hi, big_enough, above_range
                         FROM q3_uf_modality WHERE modality_id IN ('emprestimos', 'rural')""").fetchall()
    assert rows
    for uf, client, mod, rate, d, lo, hi, big, above in rows:
        c = got[(uf, client, mod)]
        assert c["rate"] == pytest.approx(rate) and c["d_rate"] == pytest.approx(d)
        assert c["band_lo"] == pytest.approx(lo) and c["band_hi"] == pytest.approx(hi)
        assert c["big_enough"] == bool(big) and c["above_range"] == bool(above)


def quantile_cont(values, q):
    v = sorted(values)
    pos = q * (len(v) - 1)
    lo = int(pos)
    hi = min(lo + 1, len(v) - 1)
    return v[lo] + (v[hi] - v[lo]) * (pos - lo)


def test_the_rest_group_is_a_ratio_of_sums_with_its_own_normal_range(db):
    cells = groups.latest_cells(db, S, groups.mapping(groups.define(db, S)))
    c = next(x for x in cells if (x["uf"], x["client"], x["group"]) == ("SP", "PF", "outras"))
    members = ("outros", "descontos", "exportacao")
    sums = {m: db.execute(f"""SELECT sum(delinquent), sum(portfolio) FROM fact_credit WHERE uf = 'SP' AND client = 'PF'
                             AND modality_id IN {members} AND month = ?""", [m]).fetchone() for m in MS}
    rate = {m: 100 * d / p for m, (d, p) in sums.items()}
    assert c["rate"] == pytest.approx(rate[LAST])
    assert c["d_rate"] == pytest.approx(rate[LAST] - rate[PREV])
    past = [rate[m] - rate[MS[i - 12]] for i, m in enumerate(MS) if i >= 12 and m < LAST]
    assert c["band_n"] == len(past)
    assert c["band_hi"] == pytest.approx(quantile_cont(past, 0.9))
    assert c["band_lo"] == pytest.approx(quantile_cont(past, 0.1))
    assert c["above_range"] == (c["d_rate"] > max(c["band_hi"], 0))
    br = next(x for x in cells if (x["uf"], x["client"], x["group"]) == ("BR", "PF", "outras"))
    assert br["portfolio"] == pytest.approx(sum(PF_SIZE[m] for m in members) * 1.4e9 * (1 + 0.01 * (len(MS) - 1)))


def test_group_contributions_add_up_to_the_change_of_the_client_type(db):
    defs = groups.define(db, S)
    contrib = groups.contributions(db, groups.mapping(defs))
    for client in ("PF", "PJ"):
        change = db.execute("SELECT change_pp FROM q4_summary WHERE grp = ?", [client]).fetchone()[0]
        total = sum(v["total_effect"] for (c, _), v in contrib.items() if c == client)
        assert total == pytest.approx(change, abs=1e-9)
        for (c, g), v in contrib.items():
            assert v["total_effect"] == pytest.approx(v["rate_effect"] + v["mix_effect"])
    rest = db.execute("""SELECT sum(total_effect) FROM q4_by_modality WHERE grp = 'PF'
                         AND modality_id IN ('outros', 'descontos', 'exportacao')""").fetchone()[0]
    assert contrib[("PF", "outras")]["total_effect"] == pytest.approx(rest)


def test_period_rates_and_index_by_group(db):
    defs = groups.define(db, S)
    gmap = groups.mapping(defs)
    plist = [{"id": "a", "start": MS[0], "end": MS[11]}, {"id": "b", "start": MS[12], "end": LAST}]
    rates = periods.period_rates(db, plist, gmap)
    rest = next(r for r in rates if (r["client"], r["group"], r["period"]) == ("PF", "outras", "a"))
    d, p = db.execute("""SELECT sum(delinquent), sum(portfolio) FROM fact_credit WHERE client = 'PF'
                         AND modality_id IN ('outros', 'descontos', 'exportacao') AND month BETWEEN ? AND ?""", [MS[0], MS[11]]).fetchone()
    assert rest["rate"] == pytest.approx(100 * d / p)
    index = periods.index_series(db, plist[0], gmap)
    last = {(r["client"], r["group"]): r for r in index if r["month"] == LAST}
    assert last[("PF", "outras")]["index"] == pytest.approx(100 * (last[("PF", "outras")]["rate"] / 100) / (d / p))
    facts = periods.group_facts(rates, index, plist, LAST, {c: groups.order(defs, c) for c in defs}, "outras")
    movers = facts["movers_by_group"]["pf"]
    assert [x["group"] for x in movers["groups"]] == groups.order(defs, "PF")
    assert movers["worst"]["change_pp"] == max(x["change_pp"] for x in movers["groups"])
    assert movers["worst_named"]["group"] != "outras" and movers["best_named"]["group"] != "outras"
    assert movers["n"] == 5 and movers["n_worse"] == sum(1 for x in movers["groups"] if x["change_pp"] > 0)
    by_client = facts["index_by_group"]["by_client"]
    assert by_client["PF"]["n_groups"] == 5 and by_client["PJ"]["n_groups"] == 2
    pf_idx = [x["index"] for x in facts["index_by_group"]["groups"] if x["client"] == "PF"]
    assert by_client["PF"]["top"]["index"] == max(pf_idx)
    assert by_client["PF"]["n_above_100"] == sum(1 for v in pf_idx if v > 100)


def test_a_change_of_the_group_set_since_the_previous_run_is_an_alert(db, tmp_path):
    settings = S.with_(work=tmp_path)
    db.execute("CREATE TABLE IF NOT EXISTS chk_results (check_id VARCHAR, status VARCHAR, n_bad BIGINT, detail VARCHAR)")
    status = lambda: db.execute("SELECT status, n_bad, detail FROM chk_results WHERE check_id = 'modality_groups_same'").fetchall()  # noqa: E731
    assert groups.record_check(db, settings, log=lambda m: None)["status"] == "info"     # no previous run
    defs = groups.define(db, settings)
    labels = settings.site_data_dir / "labels.json"
    labels.parent.mkdir(parents=True)
    labels.write_text(json.dumps({"modality_groups": defs}), encoding="utf-8")
    assert groups.record_check(db, settings, log=lambda m: None)["status"] == "pass"
    assert len(status()) == 1 and status()[0][0] == "pass"                               # one row, replaced
    swapped = {**defs, "PF": [defs["PF"][1], defs["PF"][0], *defs["PF"][2:]]}            # same ids, other order
    labels.write_text(json.dumps({"modality_groups": swapped}), encoding="utf-8")
    logged = []
    assert groups.record_check(db, settings, log=logged.append)["status"] == "alert"
    (st, n_bad, detail), = status()
    assert (st, n_bad) == ("alert", 1) and "PF was imobiliario, emprestimos" in detail and logged
    assert groups.compare(defs, {"PF": groups.order(defs, "PF")})["status"] == "alert"   # PJ missing before


# Fixture pipeline ----------------------------------------------------------------------------------

def load(work, name):
    return json.loads((work / "site" / "data" / name).read_text(encoding="utf-8"))


def test_fixture_groups_are_the_same_everywhere(fixture_run):
    work = fixture_run["work"]
    labels, facts, heat = load(work, "labels.json"), load(work, "facts.json"), load(work, "heatmap.json")
    dec, per = load(work, "decomposition.json"), load(work, "periods.json")
    for client in ("PF", "PJ"):
        order = [g["id"] for g in labels["modality_groups"][client]]
        assert order == ["emprestimos", "rural"]          # the fixture has two modalities and no rest
        assert heat["groups"][client] == order
        assert facts["modality_groups"][client.lower()]["order"] == order
        assert [x["group"] for x in facts["modalities"][client.lower()]["groups"]] == order
        assert [r["group"] for r in dec["by_group"] if r["grp"] == client] == order
        assert set(facts["heatmap"][client.lower()]["by_group"]) == set(order)
        assert {r[1] for r in per["group_rates"] if r[0] == client} == {""} | set(order)
        assert sum(facts["modality_groups"][client.lower()]["share"].values()) == pytest.approx(1.0, abs=1e-3)
        assert facts["heatmap"][client.lower()]["lead_group"] in order


def test_fixture_group_numbers_match_the_modality_numbers(fixture_run):
    """In the fixture every group has one member, so group numbers equal the modality numbers."""
    work = fixture_run["work"]
    facts, heat, per, dec = (load(work, n) for n in ("facts.json", "heatmap.json", "periods.json", "decomposition.json"))
    for client, by_uf in heat["cells"].items():
        for uf, mods in by_uf.items():
            for mod, cellv in mods.items():
                assert heat["group_cells"][client][uf][mod] == cellv
    old = {(r[0], r[1], r[2]): r[3] for r in per["rates"]}
    for c, g, p, rate, *_ in per["group_rates"]:
        assert rate == pytest.approx(old[(c, g, p)])
    by_mod = {(r["grp"], r["modality_id"]): r for r in dec["by_modality"]}
    for r in dec["by_group"]:
        assert r["total_effect"] == pytest.approx(by_mod[(r["grp"], r["group"])]["total_effect"], abs=1e-4)
    for client in ("pf", "pj"):
        total = sum(x["contribution_pp"] for x in facts["modalities"][client]["groups"])
        assert total == pytest.approx(facts["decomposition"][client]["change_pp"], abs=1e-3)
        for g, counts in facts["heatmap"][client]["by_group"].items():
            big = [v for v in (heat["group_cells"][client.upper()][uf].get(g) for uf in heat["group_cells"][client.upper()]) if v and v[5]]
            assert counts["n_states"] == len(big)
            shown = [export.shown_direction(v[1]) for v in big]
            assert (counts["n_up"], counts["n_down"], counts["n_flat"]) == (shown.count("up"), shown.count("down"), shown.count("flat"))
            assert counts["n_up"] + counts["n_down"] + counts["n_flat"] == counts["n_states"]
            assert counts["n_up_all"] + counts["n_down_all"] + counts["n_flat_all"] == counts["n_states_all"]
    cuts = load(work, "attention.json")["cuts"]
    assert cuts and all(c["group"] == c["modality"] for c in cuts)


def test_fixture_state_files_carry_the_groups_and_the_meta(fixture_run):
    work = fixture_run["work"]
    states = load(work, "states.json")
    uf = load(work, "uf/SP.json")
    assert {g["client"] + g["group"] for g in uf["groups"]} == {"PFemprestimos", "PFrural", "PJemprestimos", "PJrural"}
    for grp in ("Total", "PF", "PJ"):
        s = states["states"]["SP"][grp]
        assert uf["meta"][grp]["rank_change"] == s["rank_change"] and uf["meta"][grp]["pre_pandemic_rate"] == s["pre_pandemic_rate"]
        assert 1 <= s["rank_change"] <= s["n_ranked"] == 2
    assert uf["meta"]["pre_pandemic"] == states["pre_pandemic"] == {"start": "2022-01", "end": "2022-12"}
    pf = fixture_run["work"] / "powerbi" / "data" / "fact_credit.parquet"
    rate = duckdb.sql(f"""SELECT 100 * sum(delinquent) / sum(portfolio) FROM '{pf}'
                          WHERE uf = 'SP' AND month BETWEEN DATE '2022-01-01' AND DATE '2022-12-01'""").fetchone()[0]
    assert states["states"]["SP"]["Total"]["pre_pandemic_rate"] == pytest.approx(rate, abs=1e-4)
