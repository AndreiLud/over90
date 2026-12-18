"""Writes macro_fixture.json: synthetic monthly Selic target and unemployment, 2019-01 to 2024-12.

The shapes are made up (a rate cycle and a slow unemployment wave); only the format matters.
"""

import json
import math
from pathlib import Path

HERE = Path(__file__).resolve().parent


def build(path: Path) -> None:
    rows = []
    for i in range(72):
        year, month = 2019 + i // 12, i % 12 + 1
        key = f"{year}-{month:02d}-01"
        selic = round(6.5 + 4.0 * math.sin(i / 11.0), 2)
        unemployment = round(10.0 + 2.0 * math.cos(i / 15.0), 1)
        rows.append({"series": "selic", "code": 432, "month": key, "value": selic})
        rows.append({"series": "unemployment", "code": 24369, "month": key, "value": unemployment})
    path.write_text(json.dumps(rows, indent=0) + "\n", encoding="utf-8")


if __name__ == "__main__":
    build(HERE / "macro_fixture.json")
