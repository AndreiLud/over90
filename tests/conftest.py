"""Shared test setup: import path and one pipeline run on the synthetic CSV."""

from __future__ import annotations

import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
sys.path.insert(0, str(ROOT / "tests"))
sys.path.insert(0, str(ROOT))


@pytest.fixture(scope="session")
def fixture_run(tmp_path_factory):
    """Run run_all.py --fixture once and return the output folder and the settings."""
    import run_all
    from over90.fixture import fixture_settings

    work = tmp_path_factory.mktemp("fixture_run")
    code = run_all.main(["--fixture", str(work)])
    return {"code": code, "work": work, "settings": fixture_settings(work)}
