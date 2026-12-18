"""Checks on the page texts and the rendered HTML: both languages say the same things, nothing is left
unfilled, and the committed pages match what the committed data would render."""

from __future__ import annotations

import json
import re
from pathlib import Path

import pytest

from over90 import docs, render
from over90.config import Settings

ROOT = Path(__file__).resolve().parents[1]
LOCALES = ROOT / "site" / "locales"
PLACEHOLDER = re.compile(r"\{[a-z_0-9]+\}")
SCRIPT = re.compile(r"<script\b[^>]*>.*?</script>", re.S)


def shape(node, path=""):
    """Every key path in a locale file, with list lengths, so both languages can be compared."""
    if isinstance(node, dict):
        out = set()
        for k, v in node.items():
            out |= shape(v, f"{path}.{k}")
        return out
    if isinstance(node, list):
        return {f"{path}[{len(node)}]"}
    return {path}


def strings(node):
    if isinstance(node, dict):
        for v in node.values():
            yield from strings(v)
    elif isinstance(node, list):
        for v in node:
            yield from strings(v)
    elif isinstance(node, str):
        yield node


def load(name):
    return json.loads((LOCALES / name).read_text(encoding="utf-8"))


def test_both_languages_have_the_same_keys():
    pt, en = shape(load("pt-BR.json")), shape(load("en.json"))
    assert pt - en == set(), "missing in en.json"
    assert en - pt == set(), "missing in pt-BR.json"


def test_both_languages_use_the_same_placeholders():
    def walk(a, b, path=""):
        if isinstance(a, dict):
            for k in a:
                yield from walk(a[k], b[k], f"{path}.{k}")
        elif isinstance(a, list):
            for i, (x, y) in enumerate(zip(a, b)):
                yield from walk(x, y, f"{path}[{i}]")
        elif isinstance(a, str):
            if set(PLACEHOLDER.findall(a)) != set(PLACEHOLDER.findall(b)):
                yield path
    assert list(walk(load("pt-BR.json"), load("en.json"))) == []


@pytest.mark.parametrize("name", ["pt-BR.json", "en.json"])
def test_texts_use_no_dashes_or_loose_hyphens(name):
    for s in strings(load(name)):
        assert "\u2014" not in s and "\u2013" not in s, s
        assert not re.search(r"(^|\s)-\s", s), f"loose hyphen: {s}"


def visible(html: str) -> str:
    return SCRIPT.sub("", html)


def test_fixture_pages_have_every_value_filled(fixture_run):
    site = fixture_run["work"] / "site"
    for page in (site / "index.html", site / "en" / "index.html", site / "404.html", site / "en" / "404.html"):
        html = page.read_text(encoding="utf-8")
        text = visible(html)
        assert not PLACEHOLDER.search(text), (page, PLACEHOLDER.search(text).group(0))
        for bad in ("None", "nan%", "NaN", "undefined"):
            assert bad not in text, (page, bad)
        assert "\u2014" not in html and "\u2013" not in html


def test_pages_declare_their_language_and_alternates(fixture_run):
    site = fixture_run["work"] / "site"
    pt = (site / "index.html").read_text(encoding="utf-8")
    en = (site / "en" / "index.html").read_text(encoding="utf-8")
    assert '<html lang="pt-BR"' in pt and '<html lang="en"' in en
    for html in (pt, en):
        assert 'hreflang="pt-BR"' in html and 'hreflang="en"' in html and 'hreflang="x-default"' in html


@pytest.mark.skipif(not (ROOT / "site" / "data" / "facts.json").exists(), reason="outputs not built yet")
def test_committed_pages_match_the_committed_data(tmp_path):
    render.render_site(Settings(), out_root=tmp_path)
    for rel in ("index.html", "en/index.html", "404.html", "en/404.html"):
        assert (tmp_path / rel).read_text(encoding="utf-8") == (ROOT / "site" / rel).read_text(encoding="utf-8"), rel


def test_fixture_documents_have_every_value_filled(fixture_run):
    work = fixture_run["work"]
    for rel in ("README.md", "README.pt-BR.md", "project_docs/credit_memo.md"):
        text = (work / rel).read_text(encoding="utf-8")
        assert not PLACEHOLDER.search(text), rel
        for bad in ("None", "nan", "{{", "}}"):
            assert bad not in text, (rel, bad)


@pytest.mark.skipif(not (ROOT / "site" / "data" / "facts.json").exists(), reason="outputs not built yet")
def test_committed_documents_match_the_committed_data(tmp_path):
    docs.render_docs(Settings(), out_root=tmp_path)
    for rel in ("README.md", "README.pt-BR.md", "project_docs/credit_memo.md"):
        assert (tmp_path / rel).read_text(encoding="utf-8") == (ROOT / rel).read_text(encoding="utf-8"), rel
