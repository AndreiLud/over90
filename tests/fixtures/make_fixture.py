"""Write the synthetic SCR.data CSV used by the tests (run once; the outputs are versioned).

    python tests/fixtures/make_fixture.py

Two states, both client types, two modalities, two size bands each, 36 months (2022-01 to
2024-12), in the exact format of the real files: UTF-8 with BOM, ';' separator, every field
quoted, decimal comma. Amounts are built in cents so the methodology identities hold exactly.
A falling variant (rates going down, no jumps) checks that every sentence can turn around.
Designed cases:
  * SP PF Empréstimos "Até 1 salário mínimo": delinquency jumps in 2024 and must be flagged.
  * SP PF Empréstimos "Até 1 salário mínimo" also has a second institution segment, so the
    pipeline must add two rows into one cell.
  * AC PJ Rural Micro: same jump but a portfolio below R$ 500 million, so never eligible.
  * PF "Indisponível": same jump, but the unknown income band is never eligible.
"""

from __future__ import annotations

import json
import math
from datetime import date
from pathlib import Path

HERE = Path(__file__).resolve().parent
HEADER = ("data_base;uf;segmento;cliente;cnae_ocupacao;porte;modalidade;submodalidade;origem;indexador;"
          "numero_de_operacoes;a_vencer_ate_90_dias;a_vencer_de_91_ate_360_dias;a_vencer_de_361_ate_1080_dias;"
          "a_vencer_de_1081_ate_1800_dias;a_vencer_de_1801_ate_5400_dias;a_vencer_acima_de_5400_dias;"
          "carteira_a_vencer;vencido_de_15_ate_90_dias;vencido_acima_de_90_dias;carteira_vencida;"
          "carteira_ativa;carteira_inadimplencia;ativo_problematico")
MODS = {"emprestimos": ("Empréstimos", "Crédito pessoal não consignado"),
        "rural": ("Financiamentos rurais  (ex-financiamentos rurais e agroindustriais)", "Custeio")}
SIZES = {"PF": ["Até 1 salário mínimo", "Indisponível"], "PJ": ["Micro", "Grande"]}
CNAE = {"PF": "Empregado de empresa privada", "PJ": "Comércio; reparação de veículos automotores e motocicletas"}
MONTHS = [date(2022 + i // 12, i % 12 + 1, 1) for i in range(36)]


def month_end(m: date) -> date:
    nxt = date(m.year + (m.month == 12), m.month % 12 + 1, 1)
    return date.fromordinal(nxt.toordinal() - 1)


def money(cents: int) -> str:
    return f"{cents // 100},{cents % 100:02d}"


def cell_path(uf, client, mod, size, i, falling=False):
    """Portfolio (reais) and rates (fractions) for one cell in month index i."""
    amount = {"SP": 4.0e9, "AC": 0.9e9}[uf] * (1.6 if client == "PF" else 1.0) * (1.3 if mod == "emprestimos" else 0.8)
    if uf == "AC" and client == "PJ" and mod == "rural" and size == "Micro":
        amount = 1.0e8
    if size == "Grande":
        amount *= 2
    amount *= 1 + 0.01 * i
    base = {"emprestimos": 0.05, "rural": 0.02}[mod] + (0.02 if client == "PF" else 0.0)
    rate = base + 0.004 * math.sin(i / 2.0 + len(uf + size)) + (-0.0003 if falling else 0.0004) * i
    jump = (uf == "SP" and client == "PF" and mod == "emprestimos" and size == "Até 1 salário mínimo") \
        or (uf == "AC" and client == "PJ" and mod == "rural" and size == "Micro") \
        or size == "Indisponível"
    if jump and i >= 30 and not falling:
        rate += 0.03 + 0.004 * (i - 30)
    early = rate * 0.25 + 0.001 * (1 + math.cos(i / 3.0))
    return amount, rate, early


def row(m, uf, segment, client, mod, size, portfolio, rate, early):
    total = int(round(portfolio * 100))
    delinquent = int(round(total * rate))
    overdue_15_90 = int(round(total * early))
    overdue_90 = int(round(delinquent * 0.6))
    overdue = overdue_15_90 + overdue_90
    not_due = total - overdue
    parts = [not_due * w // 100 for w in (20, 25, 30, 10, 10)]
    parts.append(not_due - sum(parts))
    problem = min(total, int(round(delinquent * 1.3)))
    fields = [month_end(m).isoformat(), uf, segment, client, CNAE[client], size, MODS[mod][0], MODS[mod][1],
              "Sem destinação específica", "Prefixado", "-1" if portfolio < 2e8 else "1234",
              *[money(p) for p in parts], money(not_due), money(overdue_15_90), money(overdue_90), money(overdue), money(total),
              money(delinquent), money(problem)]
    return ";".join(f'"{f}"' for f in fields)


def build(csv_path=HERE / "scrdata_fixture.csv", sgs_path=HERE / "sgs_fixture.json", falling=False):
    lines, national = [], {}
    for i, m in enumerate(MONTHS):
        for uf in ("AC", "SP"):
            for client in ("PF", "PJ"):
                for mod in MODS:
                    for size in SIZES[client]:
                        portfolio, rate, early = cell_path(uf, client, mod, size, i, falling)
                        split = [("Banco", 1.0)]
                        if uf == "SP" and client == "PF" and mod == "emprestimos" and size == "Até 1 salário mínimo":
                            split = [("Banco", 0.7), ("Cooperativa", 0.3)]
                        for segment, share in split:
                            lines.append(row(m, uf, segment, client, mod, size, portfolio * share, rate, early))
                        for grp in (client, "Total"):
                            c, d = national.get((grp, m), (0.0, 0.0))
                            national[(grp, m)] = (c + portfolio, d + portfolio * rate)
    csv_path.write_text("﻿" + HEADER + "\n" + "\n".join(lines) + "\n", encoding="utf-8")
    codes = {"Total": 21082, "PF": 21084, "PJ": 21083}
    sgs = [{"code": codes[g], "grp": g, "uf": "BR", "month": m.isoformat(),
            "value": round(100 * d / c - 0.05, 2)} for (g, m), (c, d) in sorted(national.items())]
    sgs_path.write_text(json.dumps(sgs, indent=0) + "\n", encoding="utf-8")
    print(f"{len(lines)} rows, {len(sgs)} SGS values")


if __name__ == "__main__":
    build()
