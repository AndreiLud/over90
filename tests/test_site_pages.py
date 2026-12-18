"""Checks on the page texts and the rendered HTML: both languages say the same things, every screen has
its module, template, stylesheet and locale parts, no screen reads another screen's strings, the number
formats follow the site's rules (the same cases as lib.js), nothing is left unfilled, a broken screen only
breaks itself in development, a failed build writes nothing, renders running at the same time do not clash,
and the committed pages match what the committed data would render."""

from __future__ import annotations

import json
import re
import shutil
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pytest

from over90 import docs, render, screens
from over90.config import Settings

ROOT = Path(__file__).resolve().parents[1]
LOCALES = ROOT / "site" / "locales"
CODES = ("pt-BR", "en")
PLACEHOLDER = re.compile(r"\{[a-z_0-9]+\}")
SCRIPT = re.compile(r"<script\b[^>]*>.*?</script>", re.S)
HAS_DATA = (ROOT / "site" / "data" / "facts.json").exists()
FMT_CASES = ROOT / "tests" / "site" / "fmt_cases.json"
SCREEN_PART = re.compile(r"\b[LS]\.(" + "|".join(screens.ORDER) + r")\b|\bL\[[\"'](" + "|".join(screens.ORDER) + r")[\"']\]")


def shape(node, path=""):
    """Every key path in a locale part, with list lengths, so both languages can be compared."""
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


def parts(code):
    return {p.stem: json.loads(p.read_text(encoding="utf-8")) for p in sorted((LOCALES / code).glob("*.json"))}


def test_both_languages_have_the_same_parts():
    assert set(parts("pt-BR")) == set(parts("en"))
    assert set(render.SHARED_PARTS) <= set(parts("pt-BR"))


def test_both_languages_have_the_same_keys():
    pt, en = parts("pt-BR"), parts("en")
    for name in pt:
        a, b = shape(pt[name], name), shape(en[name], name)
        assert a - b == set(), f"missing in en/{name}.json"
        assert b - a == set(), f"missing in pt-BR/{name}.json"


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
    pt, en = parts("pt-BR"), parts("en")
    assert [p for name in pt for p in walk(pt[name], en[name], name)] == []


@pytest.mark.parametrize("code", CODES)
def test_texts_use_no_dashes_or_loose_hyphens(code):
    for block in parts(code).values():
        for s in strings(block):
            assert "\u2014" not in s and "\u2013" not in s, s
            assert not re.search(r"(^|\s)-\s", s), f"loose hyphen: {s}"
            assert "p.p." not in s and not re.search(r"\d pp\b", s), f"unit should be ponto/point: {s}"


def test_every_screen_has_its_files():
    for sid in screens.ORDER:
        assert (ROOT / "src" / "over90" / "screens" / f"{sid}.py").exists(), sid
        assert (ROOT / "templates" / "screens" / f"{sid}.html.j2").exists(), sid
        assert (ROOT / "styles" / "screens" / f"{sid}.css").exists(), sid
        for code in CODES:
            assert (LOCALES / code / f"{sid}.json").exists(), (code, sid)
    for code in CODES:
        questions = parts(code)["common"]["questions"]
        assert list(questions) == screens.ORDER, code


def test_point_words_match_the_locales():
    for lang, code in (("pt", "pt-BR"), ("en", "en")):
        f = parts(code)["common"]["fmt"]
        assert render.POINT_WORDS[lang] == (f["point"], f["points"])


def test_no_screen_reads_another_screens_strings():
    """Each screen agent owns its locale part; a string two screens share lives in common.json."""
    js = ROOT / "site" / "js"
    owner = {}
    for sid in screens.ORDER:
        tpl = (ROOT / "templates" / "screens" / f"{sid}.html.j2").read_text(encoding="utf-8")
        for name in re.findall(r"""(?:m\.figure\(|data-chart=")['"]?([a-z]+)""", tpl):
            owner[name] = sid
    checks = [(ROOT / "templates" / "screens" / f"{sid}.html.j2", sid) for sid in screens.ORDER]
    checks += [(ROOT / "src" / "over90" / "screens" / f"{sid}.py", sid) for sid in screens.ORDER]
    charts = sorted((js / "charts").glob("*.js"))
    assert sorted(owner) == sorted(p.stem for p in charts), "every chart module belongs to one screen template"
    checks += [(path, owner[path.stem]) for path in charts]
    checks += [(js / "lib.js", None), (js / "main.js", None), (ROOT / "templates" / "page.html.j2", None),
               (ROOT / "templates" / "macros.html.j2", None), (ROOT / "src" / "over90" / "render.py", None)]
    bad = []
    for path, own in checks:
        text = re.sub(r"\{#.*?#\}|/\*.*?\*/", "", path.read_text(encoding="utf-8"), flags=re.S)
        text = "\n".join(line for line in text.splitlines() if not line.lstrip().startswith(("//", "#")))
        for m in SCREEN_PART.finditer(text):
            part = m.group(1) or m.group(2)
            if part != own:
                bad.append(f"{path.relative_to(ROOT)} reads {part}")
    assert bad == []


def test_number_formats_follow_the_site_rules():
    L = {lang: render.load_locale(ROOT, lang) for lang in ("pt", "en")}
    assert render.num(-0.31, 1, "pt") == "−0,3"
    assert render.num(1234.5, 1, "pt") == "1.234,5" and render.num(1234.5, 1, "en") == "1,234.5"
    assert render.num(0.125, 2, "en") == "0.13"  # half away from zero, like Intl in the browser
    assert render.signed(0.01, 1, "pt") == "0,0" and render.signed(-0.04, 1, "en") == "0.0"
    assert render.pp(0.94, 1, "pt") == "+0,9 ponto" and render.pp(2.04, 1, "pt") == "+2,0 pontos"
    assert render.pp(1.96, 1, "pt") == "+2,0 pontos" and render.pp(-1.5, 1, "pt") == "−1,5 ponto"
    assert render.pp(0.94, 1, "en") == "+0.9 points" and render.pp(1.0, 1, "en") == "+1.0 point"
    assert render.points(-0.94, 1, "pt") == "0,9 ponto"
    assert render.selic(13.75, "pt") == "13,75%" and render.selic(15, "pt") == "15,00%"  # Selic levels: two decimals
    assert render.money(7.8e12, "pt") == "R$ 7,8 tri" and render.money(853e6, "en") == "R$ 853 mn"
    assert render.money(36.4e9, "pt") == "R$ 36 bi" and render.money(999.5e6, "pt") == "R$ 1,0 bi"
    assert render.selic_change(13.75, 15.5, "pt", L["pt"]) == "subiu 1,75 ponto, de 13,75% para 15,50%"
    assert render.num(0.35, 1, "pt") == "0,4" and render.pp(1.95, 1, "pt") == "+2,0 pontos"  # shortest decimal, as Intl
    assert render.join_names(["A", "B", "C"], "en", L["en"]) == "A, B and C"
    assert render.change(4.1673, 5.1047, "pt", L["pt"]) == "subiu 0,9 ponto, de 4,2% para 5,1%"
    assert render.change(4.1673, 5.1047, "en", L["en"], span="in 12 months") == "rose 0.9 points in 12 months, from 4.2% to 5.1%"
    assert render.change(5.1, 5.12, "pt", L["pt"]) == "ficou estável em 5,1%"
    assert render.move(-0.31, "pt", L["pt"], span="em 12 meses") == "caiu 0,3 ponto em 12 meses"
    assert render.month_short("2026-10", "pt", L["pt"]) == "out/2026" and render.month_long("2026-10", "en", L["en"]) == "October 2026"


def test_number_formats_match_the_shared_cases():
    """tests/site/fmt_cases.json: the same cases are checked against lib.js in common.spec.mjs."""
    L = {lang: render.load_locale(ROOT, lang) for lang in ("pt", "en")}
    cases = json.loads(FMT_CASES.read_text(encoding="utf-8"))["cases"]
    assert len(cases) > 200
    for c in cases:
        for lang in ("pt", "en"):
            f = c["fn"]
            if f in ("num", "signed", "pct", "points", "pp", "frac"):
                got = getattr(render, f)(c["v"], c["d"], lang)
            elif f == "selic":
                got = render.selic(c["v"], lang)
            elif f == "selic_change":
                got = render.selic_change(c["a"], c["b"], lang, L[lang], span=c["span"])
            elif f == "money":
                got = render.money(c["v"], lang, L[lang])
            elif f == "change":
                got = render.change(c["a"], c["b"], lang, L[lang], d=c["d"], span=c["span"])
            elif f == "move":
                got = render.move(c["v"], lang, L[lang], d=c["d"], span=c["span"])
            elif f == "month_short":
                got = render.month_short(c["m"], lang, L[lang])
            elif f == "month_long":
                got = render.month_long(c["m"], lang, L[lang])
            elif f == "month_range":
                got = render.month_range(c["a"], c["b"], lang, L[lang])
            elif f == "move_year":
                got = render.move_year(c["m"], c["v"], lang, L[lang], c["acc"], d=c["d"], span=c["span"])
            else:
                got = render.join_names(c["names"], lang, L[lang])
            assert got == c[lang], (c, lang, got)


def visible(html: str) -> str:
    return SCRIPT.sub("", html)


def test_fixture_pages_have_every_value_filled(fixture_run):
    site = fixture_run["work"] / "site"
    for page in (site / "index.html", site / "en" / "index.html", site / "404.html", site / "en" / "404.html"):
        html = page.read_text(encoding="utf-8")
        text = visible(html)
        assert not PLACEHOLDER.search(text), (page, PLACEHOLDER.search(text).group(0))
        for bad in ("None", "nan%", "NaN", "undefined", "OVER90_DEV"):
            assert bad not in text, (page, bad)
        assert "\u2014" not in html and "\u2013" not in html
    assert (site / "css" / "over90.css").stat().st_size > 1000


def test_pages_declare_their_language_and_alternates(fixture_run):
    site = fixture_run["work"] / "site"
    pt = (site / "index.html").read_text(encoding="utf-8")
    en = (site / "en" / "index.html").read_text(encoding="utf-8")
    assert '<html lang="pt-BR"' in pt and '<html lang="en"' in en
    for html in (pt, en):
        assert 'hreflang="pt-BR"' in html and 'hreflang="en"' in html and 'hreflang="x-default"' in html


def test_pages_have_every_screen_in_order_with_the_shell(fixture_run):
    html = (fixture_run["work"] / "site" / "index.html").read_text(encoding="utf-8")
    ids = re.findall(r'<section class="k-screen[^"]*" id="([a-z]+)" data-chapter', html)
    assert ids == screens.ORDER
    assert html.count('class="k-bar"') == 1 and html.count('<nav class="k-index') == 1
    assert html.index('id="brasil"') < html.index('<nav class="k-index') < html.index('id="periodos"')
    assert 'id="calor"' in html and 'id="mistura"' in html  # the old sections live on as details


def test_dev_mode_turns_a_broken_screen_into_a_placeholder(fixture_run, tmp_path, monkeypatch):
    settings = fixture_run["settings"]
    real = screens.module

    def broken(sid):
        if sid == "juros":
            raise RuntimeError("juros module exploded")
        return real(sid)

    monkeypatch.setattr(render.screens, "module", broken)
    render.render_site(settings, out_root=tmp_path / "dev", dev=True)
    html = (tmp_path / "dev" / "index.html").read_text(encoding="utf-8")
    assert "OVER90_DEV: juros" in html and "juros module exploded" in html
    assert 'id="teste"' in html and 'id="brasil"' in html and html.count("k-dev-error") == 1
    with pytest.raises(RuntimeError):
        render.render_site(settings, out_root=tmp_path / "strict", dev=False)


def test_dev_mode_survives_a_broken_locale_part(fixture_run, tmp_path):
    root = tmp_path / "root"
    for rel in ("templates", "styles", "site/locales"):
        shutil.copytree(ROOT / rel, root / rel)
    (root / "site" / "locales" / "en" / "teste.json").write_text("{ not json", encoding="utf-8")
    settings = fixture_run["settings"].with_(root=root)
    render.render_site(settings, out_root=tmp_path / "out", dev=True)
    en = (tmp_path / "out" / "en" / "index.html").read_text(encoding="utf-8")
    assert "OVER90_DEV: teste" in en and 'id="juros"' in en
    assert "OVER90_DEV" not in (tmp_path / "out" / "index.html").read_text(encoding="utf-8")
    with pytest.raises(ValueError):
        render.render_site(settings, out_root=tmp_path / "strict", dev=False)


def test_a_failed_strict_build_writes_nothing(fixture_run, tmp_path):
    """An error in the English pass must not leave a new stylesheet and Portuguese page beside old English ones."""
    root = tmp_path / "root"
    for rel in ("templates", "styles", "site/locales"):
        shutil.copytree(ROOT / rel, root / rel)
    part = root / "site" / "locales" / "en" / "juros.json"
    words = json.loads(part.read_text(encoding="utf-8"))
    words.pop("caption")
    part.write_text(json.dumps(words), encoding="utf-8")
    out = tmp_path / "out"
    (out / "css").mkdir(parents=True)
    (out / "css" / "over90.css").write_text("old", encoding="utf-8")
    (out / "index.html").write_text("old", encoding="utf-8")
    with pytest.raises(Exception):
        render.render_site(fixture_run["settings"].with_(root=root), out_root=out, dev=False)
    assert (out / "css" / "over90.css").read_text(encoding="utf-8") == "old"
    assert (out / "index.html").read_text(encoding="utf-8") == "old"
    assert sorted(p.name for p in out.rglob("*") if p.is_file()) == ["index.html", "over90.css"]


def test_renders_at_the_same_time_do_not_clash(fixture_run, tmp_path):
    """Screen agents render into the same site/ folder; each write uses its own temporary file."""
    out = tmp_path / "out"
    settings = fixture_run["settings"]
    with ThreadPoolExecutor(max_workers=4) as pool:
        results = list(pool.map(lambda _: render.render_site(settings, out_root=out, dev=False), range(12)))
    assert all(len(r) == 5 for r in results)
    assert not [p for p in out.rglob("*") if p.name.endswith(".tmp")]
    single = tmp_path / "single"
    render.render_site(settings, out_root=single, dev=False)
    for rel in ("index.html", "en/index.html", "css/over90.css"):
        assert (out / rel).read_bytes() == (single / rel).read_bytes(), rel


@pytest.mark.skipif(not HAS_DATA, reason="outputs not built yet")
def test_committed_pages_match_the_committed_data(tmp_path):
    render.render_site(Settings(), out_root=tmp_path, dev=False)
    for rel in ("index.html", "en/index.html", "404.html", "en/404.html", "css/over90.css"):
        assert (tmp_path / rel).read_text(encoding="utf-8") == (ROOT / "site" / rel).read_text(encoding="utf-8"), rel


def test_fixture_documents_have_every_value_filled(fixture_run):
    work = fixture_run["work"]
    for rel in ("README.md", "README.pt-BR.md", "project_docs/credit_memo.md"):
        text = (work / rel).read_text(encoding="utf-8")
        assert not PLACEHOLDER.search(text), rel
        for bad in ("None", "nan", "{{", "}}"):
            assert bad not in text, (rel, bad)


@pytest.mark.skipif(not HAS_DATA, reason="outputs not built yet")
def test_committed_documents_match_the_committed_data(tmp_path):
    docs.render_docs(Settings(), out_root=tmp_path)
    for rel in ("README.md", "README.pt-BR.md", "project_docs/credit_memo.md"):
        assert (tmp_path / rel).read_text(encoding="utf-8") == (ROOT / rel).read_text(encoding="utf-8"), rel


def test_states_with_their_preposition():
    """common.uf_in: one phrase per state in both languages (render.uf_in, lib.js ufIn)."""
    L = {lang: render.load_locale(ROOT, lang) for lang in ("pt", "en")}
    labels = json.loads((ROOT / "site" / "data" / "labels.json").read_text(encoding="utf-8"))["uf"] if HAS_DATA else None
    for lang in ("pt", "en"):
        table = L[lang]["common"]["uf_in"]
        assert len(table) == 27
        if labels:
            assert set(table) == set(labels)
    assert render.uf_in("TO", "pt", L["pt"]) == "no Tocantins" and render.uf_in("BA", "pt", L["pt"]) == "na Bahia"
    assert render.uf_in("SP", "pt", L["pt"], cap=True) == "Em São Paulo"
    assert render.uf_in("MT", "pt", L["pt"]) == "em Mato Grosso" and render.uf_in("MS", "pt", L["pt"]) == "em Mato Grosso do Sul"
    assert render.uf_in("DF", "en", L["en"]) == "in the Federal District" and render.uf_in("TO", "en", L["en"]) == "in Tocantins"


def test_twelve_month_changes_across_the_accounting_rule():
    L = render.load_locale(ROOT, "pt")
    assert not render.across_rule("2024-12", "2025-01") and render.across_rule("2025-01", "2025-01")
    assert render.across_rule("2025-12", "2025-01") and not render.across_rule("2026-01", "2025-01")
    assert render.move_year("2025-06", 0.62, "pt", L, "2025-01", span="em 12 meses") == \
        "subiu 0,6 ponto em 12 meses (compara regra antiga e nova)"
    assert render.move_year("2026-10", 0.94, "pt", L, "2025-01", span="em 12 meses") == "subiu 0,9 ponto em 12 meses"


def test_glossary_links():
    """render.link_term links the first mention of a term (words from common.terms) to the method glossary,
    escapes the rest, keeps earlier links, and leaves a sentence without the term unlinked."""
    L = {lang: render.load_locale(ROOT, lang) for lang in ("pt", "en")}
    out = render.link_term("A taxa subiu 0,9 ponto; 2 pontos <b>", "ponto", L["pt"])
    assert out == 'A taxa subiu 0,9 <a class="k-term" href="#glossario-ponto">ponto</a>; 2 pontos &lt;b&gt;'
    two = render.link_term(render.link_term("Num sorteio, o atraso de 15 a 90 dias acertou", "sorteio", L["pt"]),
                           "atraso-15-90", L["pt"])
    assert two.count('class="k-term"') == 2 and 'href="#glossario-atraso-15-90">atraso de 15 a 90 dias</a>' in two
    assert render.link_term("Rose 2.0 points", "ponto", L["en"]) == 'Rose 2.0 <a class="k-term" href="#glossario-ponto">points</a>'
    assert render.link_term("nada aqui", "ponto", L["pt"]) == "nada aqui"
    assert str(render.term("regra_nova", "regra contábil nova")) == '<a class="k-term" href="#glossario-regra-nova">regra contábil nova</a>'
    for lang in ("pt", "en"):
        assert set(L[lang]["common"]["terms"]) == {"over90", "ponto", "carteira", "grupo", "atraso_15_90", "sorteio", "regra_nova"}
    env = render.make_env(ROOT)
    html = env.from_string("{{ s | term('regra-nova') }} {{ m.term('ponto', 'ponto') }}").render(
        s="Parte vem da regra contábil nova", L=L["pt"], m=env.get_template("macros.html.j2").make_module(
            {"L": L["pt"], "ctx": {}, "chapter": {}, "chapters": [], "source": "", "lang": "pt", "base": "/", "other_base": "/en/", "total": 9}))
    assert html == ('Parte vem da <a class="k-term" href="#glossario-regra-nova">regra contábil nova</a> '
                    '<a class="k-term" href="#glossario-ponto">ponto</a>')


@pytest.mark.skipif(not HAS_DATA, reason="outputs not built yet")
def test_gradual_note_follows_the_national_change():
    """ctx.note_gradual (macros figure(gradual=true)): "Parte da alta" after a rise, "Parte da variação" otherwise."""
    D = render.load(Settings())
    L = render.load_locale(ROOT, "pt")
    T = D["facts"]["national"]["total"]
    for change, key in ((0.94, "note_gradual"), (-0.31, "note_gradual_change"), (0.04, "note_gradual_change")):
        T["change_pp"] = change
        assert render.context(D, "pt", L)["note_gradual"] == L["common"][key], change


def test_glossary_links_point_to_glossary_entries(fixture_run):
    """Every #glossario-<id> link on a page has its entry in the method screen."""
    site = fixture_run["work"] / "site"
    for page in (site / "index.html", site / "en" / "index.html"):
        html = page.read_text(encoding="utf-8")
        ids = set(re.findall(r'\bid="(glossario-[a-z0-9-]+)"', html))
        assert ids, page
        for target in re.findall(r'href="#(glossario-[a-z0-9-]+)"', html):
            assert target in ids, (page, target)


TWO_DECIMALS = {"pt": re.compile(r"(?<![\d.,])\d{1,3}(?:\.\d{3})*,\d{2,}(?!\d)"),
                "en": re.compile(r"(?<![\d.,])\d{1,3}(?:,\d{3})*\.\d{2,}(?!\d)")}


@pytest.mark.skipif(not HAS_DATA, reason="outputs not built yet")
def test_two_decimals_only_where_recorded():
    """One decimal everywhere (ESPEC, Numbers) except the two recorded exceptions, Selic levels and changes
    and correlations, plus official figures quoted from an event's source (periods.json details). The text
    is the pages without tags, scripts and styles; the charts are checked in the browser."""
    events = json.loads((ROOT / "site" / "data" / "periods.json").read_text(encoding="utf-8"))["events"]
    for lang, rel in (("pt", "index.html"), ("en", "en/index.html")):
        html = (ROOT / "site" / rel).read_text(encoding="utf-8")
        text = re.sub(r"<[^>]+>", " ", re.sub(r"<style\b.*?</style>", " ", SCRIPT.sub(" ", html), flags=re.S))
        quoted = " ".join(e["detail_pt" if lang == "pt" else "detail_en"] for e in events)
        for m in TWO_DECIMALS[lang].finditer(text):
            before = text[max(0, m.start() - 200):m.start()]
            if re.search(r"Selic|Copom|correla", before) or m.group(0) in quoted:
                continue
            raise AssertionError(f"{rel}: {m.group(0)} in …{text[max(0, m.start() - 80):m.end() + 20]}…")
