"""Render the site pages (Portuguese at the root, English under /en/) from the templates, the
translation files and site/data. Every number in the text comes from facts.json; each sentence
has a rise and a fall version chosen in the screen modules (src/over90/screens/), so the text stays
true after each monthly update.

This module holds what the screens share: number formats, the shared context of formatted values,
the locale loader, the stylesheet build and the render loop. Each screen lives in its own text module,
template, locale part and stylesheet (see src/over90/screens/__init__.py).

Development: with OVER90_DEV=1 a screen whose module, locale or template fails becomes a visible
placeholder with the error and the other screens still render; without it any error stops the build.
"""

from __future__ import annotations

import json
import os
import re
import sys
import traceback
import tempfile
from decimal import ROUND_HALF_UP, Decimal
from functools import lru_cache
from pathlib import Path

from jinja2 import Environment, FileSystemLoader, StrictUndefined, pass_context
from markupsafe import Markup, escape

from . import screens
from .config import Settings

MINUS = "−"
LANGS = {"pt": {"locale": "pt-BR", "dir": ""},
         "en": {"locale": "en", "dir": "en"}}
SECTIONS = screens.ORDER
# Locale parts that the whole page needs; a broken one stops the build even in development.
SHARED_PARTS = ("meta", "common", "notfound")

# Diverging scale of the maps, centred on zero: five classes of 0.5 point on each side. The warm side is the
# site red (#C75530, OKLCH hue 38) in five lightness steps, the cold side the same steps at hue 250; every step
# reaches 4.5:1 with ink or with paper text. The estados screen writes it into its page JSON for the browser.
RISE = ["#F7BAA7", "#EB9276", "#D86844", "#B3421B", "#8A2C07"]
FALL = ["#B5CDE7", "#8AB0D9", "#5F92C5", "#376FA6", "#205282"]
FLAT = "#D9D4CA"
BREAKS = [0.5, 1.0, 1.5, 2.0]
SITE_URL = "https://over90.andreiludescher.com"
# Periods with fewer signal months than this are left out of the backtest sentence and chart.
MIN_PERIOD_MONTHS = 6
# Words for a change in percentage points. Same as common.fmt.point/points in the locales (a test
# checks it); kept as a constant because the document renderer compares against it.
POINT_WORDS = {"pt": ("ponto", "pontos"), "en": ("point", "points")}
REPO_ROOT = Path(__file__).resolve().parents[2]


def dev_mode() -> bool:
    return os.environ.get("OVER90_DEV") == "1"


@lru_cache(maxsize=None)
def _repo_words(lang: str) -> dict:
    """common.fmt of the repository's locale, for callers that format without passing L (documents)."""
    path = REPO_ROOT / "site" / "locales" / LANGS[lang]["locale"] / "common.json"
    return json.loads(path.read_text(encoding="utf-8"))["fmt"]


def _fmt_words(L=None, lang: str = "pt") -> dict:
    """The words of the number formats (common.fmt): from L when given, else from the repository."""
    return L["common"]["fmt"] if L is not None else _repo_words(lang)


# Number formatting ----------------------------------------------------------------------
# One decimal by default, decimal comma in Portuguese, U+2212 minus, half away from zero, and a value
# that rounds to zero carries no sign. Rounding works on the shortest decimal that gives back the same
# float (repr), as Intl.NumberFormat does in site/js/lib.js: 0.35 → "0,4", 1.005 → "1,01" (d=2).
# tests/site/fmt_cases.json holds the expected results; pytest and common.spec.mjs both check them.

def _decimal(v) -> Decimal:
    if isinstance(v, int) and not isinstance(v, bool):
        return Decimal(v)
    return Decimal(repr(float(v)))


def _round(v, d: int) -> Decimal:
    """|v| rounded half away from zero to d decimals, on the shortest decimal form of v."""
    return abs(_decimal(v)).quantize(Decimal(1).scaleb(-d), rounding=ROUND_HALF_UP)


def _abs_text(v, d: int) -> str:
    return f"{_round(v, d):,.{d}f}"


def _localise(s: str, lang: str) -> str:
    if lang == "pt":
        s = s.replace(",", "\x00").replace(".", ",").replace("\x00", ".")
    return s


def _is_zero(s: str) -> bool:
    return not re.search(r"[1-9]", s)


def num(v, d, lang):
    """5.1047 → "5,1"; −0.31 → "−0,3"."""
    s = _abs_text(v, d)
    return (MINUS if v < 0 and not _is_zero(s) else "") + _localise(s, lang)


def signed(v, d, lang):
    """0.94 → "+0,9"; −0.31 → "−0,3"; 0.01 → "0,0"."""
    if v is None:
        return ""
    s = _abs_text(v, d)
    if _is_zero(s):
        return _localise(s, lang)
    return ("+" if v > 0 else MINUS) + _localise(s, lang)


def pct(v, d, lang):
    """A value already in percent: 5.1047 → "5,1%"."""
    return num(v, d, lang) + "%"


def frac(v, d, lang):
    """A fraction from 0 to 1: 0.2714 → "27%" with d=0."""
    return num(100 * v, d, lang) + "%"


def point_word(v, d, lang, L=None):
    """"ponto" below 2 and "pontos" from 2 in Portuguese; "point" only for exactly 1 in English.
    Decided on the rounded value that is shown (1.95 → "2,0 pontos")."""
    x = _round(v, d)
    W = _fmt_words(L, lang)
    one, many = W["point"], W["points"]
    if lang == "pt":
        return one if x < 2 else many
    return one if x == 1 else many


def points(v, d, lang, L=None):
    """Size of a change, without sign: 0.94 → "0,9 ponto"; 2.04 → "2,0 pontos"."""
    return f"{num(abs(v), d, lang)} {point_word(v, d, lang, L)}"


def pp(v, d, lang, L=None):
    """A change with sign and word: 0.94 → "+0,9 ponto" / "+0.9 points"."""
    return f"{signed(v, d, lang)} {point_word(v, d, lang, L)}"


def selic_decimals(v) -> int:
    """Decimals of a change of the Selic target: two when it has them (1.75 → "1,75 ponto"), otherwise one
    (0.5 → "0,5 ponto"). Levels always take two (selic)."""
    return 1 if abs(round(v * 10) - v * 10) < 1e-6 else 2


def selic(v, lang):
    """A level of the Selic target, always with two decimals as the Copom writes it: 13,75%; 15,00%."""
    return pct(v, 2, lang)


def change(a, b, lang, L, d=1, span="", level=None):
    """First mention of a change: (4.17, 5.10) → "subiu 0,9 ponto, de 4,2% para 5,1%".
    d: decimals of the change and of the levels. span ("em 12 meses") goes after the size.
    level(v) -> str formats the two levels (default pct with d decimals)."""
    W = _fmt_words(L, lang)
    lv = level or (lambda v: pct(v, d, lang))
    delta = b - a
    sp = f" {span}" if span else ""
    if _is_zero(_abs_text(delta, d)):
        return fill(W["steady_span" if span else "steady"], {"span": sp, "to": lv(b)})
    return fill(W["change"], {"verb": W["rose" if delta > 0 else "fell"], "size": points(delta, d, lang, L),
                              "span": sp, "from": lv(a), "to": lv(b)})


def selic_change(a, b, lang, L, span=""):
    """A change of the Selic target: the change with its own decimals, the levels with two:
    (13.75, 15.5) → "subiu 1,75 ponto, de 13,75% para 15,50%"; (14.25, 14.75) → "subiu 0,5 ponto, de 14,25%
    para 14,75%"."""
    return change(a, b, lang, L, d=selic_decimals(b - a), span=span, level=lambda v: selic(v, lang))


def move(delta, lang, L, d=1, span=""):
    """Only the movement: (0.94, span="em 12 meses") → "subiu 0,9 ponto em 12 meses"."""
    W = _fmt_words(L, lang)
    sp = f" {span}" if span else ""
    if _is_zero(_abs_text(delta, d)):
        return fill(W["steady_move_span" if span else "steady_move"], {"span": sp})
    return fill(W["move"], {"verb": W["rose" if delta > 0 else "fell"], "size": points(delta, d, lang, L), "span": sp})


def _month_index(key: str) -> int:
    return int(key[:4]) * 12 + int(key[5:7]) - 1


def across_rule(month: str, accounting_month: str | None) -> bool:
    """True when a 12-month change ending in month ("2025-06") compares the old accounting rule with the
    new one: the month is from the start of the rule to 11 months after it (jan/2025 to dec/2025).
    lib.js acrossRule gives the same answer."""
    if not accounting_month or not month:
        return False
    i, a = _month_index(month), _month_index(accounting_month)
    return a <= i < a + 12


def move_year(month, delta, lang, L, accounting_month, d=1, span=""):
    """A 12-month change ending in month: move(), plus common.across_rule when the twelve months cross the
    start of the accounting rule: ("2025-06", 0.62, span="em 12 meses") → "subiu 0,6 ponto em 12 meses
    (compara regra antiga e nova)". lib.js fmt.moveYear is the same."""
    text = move(delta, lang, L, d=d, span=span)
    if across_rule(month, accounting_month):
        return fill(L["common"]["fmt"]["with_note"], {"text": text, "note": L["common"]["across_rule"]})
    return text


MONEY_SIZES = (1e12, 1e9, 1e6)


def money(v, lang, L=None):
    """Short reais: 853e6 → "R$ 853 mi"; 7.8e12 → "R$ 7,8 tri" (one decimal below 10). Rounds first,
    then picks the unit and the decimals: 999.5e6 → "R$ 1,0 bi"; 9.96e9 → "R$ 10 bi".
    Unit words from common.fmt.money (tri, bi, mi / tn, bn, mn)."""
    words = _fmt_words(L, lang)["money"]
    a = abs(v)
    sign = MINUS if v < 0 else ""
    k = next((j for j, size in enumerate(MONEY_SIZES) if a >= size), None)
    if k is None:
        whole = _round(a, 0)
        if whole < MONEY_SIZES[-1]:
            return f"R$ {num(v, 0, lang)}"
        k = len(MONEY_SIZES) - 1
    while True:
        x = a / MONEY_SIZES[k]
        d = 1 if _round(x, 1) < 10 else 0
        r = _round(x, d)
        if r >= 1000 and k > 0:
            k -= 1
            continue
        text = _localise(f"{r:,.{d}f}", lang)
        return f"R$ {sign if not _is_zero(text) else ''}{text} {words[k]}"


def _month_parts(key, L, names):
    y, m = key.split("-")
    return y, L["common"][names][int(m) - 1]


def month_long(key, lang, L):
    """"2026-10" → "outubro de 2026" / "October 2026"."""
    y, name = _month_parts(key, L, "months")
    tpl = L["common"].get("fmt", {}).get("month_long") or ("{m} de {y}" if lang == "pt" else "{m} {y}")
    return fill(tpl, {"m": name, "y": y})


def month_short(key, lang, L):
    """"2026-10" → "out/2026" / "Oct 2026"."""
    y, name = _month_parts(key, L, "months_short")
    tpl = L["common"].get("fmt", {}).get("month_short") or ("{m}/{y}" if lang == "pt" else "{m} {y}")
    return fill(tpl, {"m": name, "y": y})


def month_range(a, b, lang, L):
    """A stretch of months: "mar a out/2026" / "Mar to Oct 2026" within one year, "jun/2016 a fev/2020" /
    "Jun 2016 to Feb 2020" across years, one month alone when both are the same (common.fmt.range*)."""
    if a == b:
        return month_short(a, lang, L)
    W = L["common"]["fmt"]
    if a[:4] == b[:4]:
        names = L["common"]["months_short"]
        return fill(W["range_year"], {"a": names[int(a[5:7]) - 1], "b": names[int(b[5:7]) - 1], "y": b[:4]})
    return fill(W["range"], {"a": month_short(a, lang, L), "b": month_short(b, lang, L)})


def lc_first(text):
    return text[:1].lower() + text[1:] if text and not text[:2].isupper() else text


def join_names(names, lang, L=None):
    """"A", "A e B", "A, B e C" / "A, B and C" (the word from common.fmt.and)."""
    names = [n for n in names if n]
    if len(names) <= 1:
        return "".join(names)
    return ", ".join(names[:-1]) + f" {_fmt_words(L, lang)['and']} " + names[-1]


def uf_in(uf: str, lang: str, L: dict, cap: bool = False) -> str:
    """A state with its preposition, from common.uf_in: "no Tocantins", "na Bahia", "em São Paulo",
    "em Mato Grosso" / "in Tocantins", "in the Federal District". cap: capital first letter, to open a
    sentence. lib.js ufIn is the same."""
    text = L["common"]["uf_in"][uf]
    return text[:1].upper() + text[1:] if cap else text


# Glossary links ------------------------------------------------------------------------------
# The method screen writes one entry per term with the anchor #glossario-<id> (screens/metodo.py GLOSSARY:
# over90, ponto, carteira, grupo, atraso_15_90, sorteio, regra_nova). Other screens link the first mention
# of a term to it: the macro term(id, text) for a word the template writes, the filter term for a sentence.

def glossary_anchor(term_id: str) -> str:
    """"regra_nova" or "regra-nova" → "glossario-regra-nova" (as screens/metodo.py anchor())."""
    return "glossario-" + term_id.replace("_", "-")


def term(term_id: str, text) -> Markup:
    """<a class="k-term" href="#glossario-<id>">text</a>, as the macro term(id, text)."""
    return Markup('<a class="k-term" href="#{}">{}</a>').format(glossary_anchor(term_id), text)


_TAG = re.compile(r"(<a\b.*?</a>|<[^>]*>)", re.S)


def link_term(text, term_id: str, L: dict, words: str | None = None) -> Markup:
    """The sentence with its first whole-word mention of a glossary term linked (term()), the rest escaped.
    words: the forms to look for, separated by "|" (default common.terms.<id>, e.g. "pontos|ponto"); the
    longest form wins and case does not count. Text that is already Markup keeps its tags and links, so two
    terms can be linked in one sentence. A sentence without a mention comes back unlinked."""
    forms = words if words is not None else L["common"]["terms"][term_id.replace("-", "_")]
    alts = sorted((w for w in forms.split("|") if w), key=len, reverse=True)
    rx = re.compile(r"(?<!\w)(" + "|".join(re.escape(str(escape(w))) for w in alts) + r")(?!\w)", re.I)
    html = str(text) if isinstance(text, Markup) else str(escape(text))
    parts = _TAG.split(html)
    for i in range(0, len(parts), 2):
        m = rx.search(parts[i])
        if m:
            parts[i] = parts[i][:m.start()] + str(term(term_id, Markup(m.group(0)))) + parts[i][m.end():]
            break
    return Markup("".join(parts))


@pass_context
def _term_filter(context, text, term_id, words=None):
    """Jinja filter: {{ s.support | term('ponto') }} (link_term with the page's locale)."""
    return link_term(text, term_id, context["L"], words)


def fill(template: str, ctx: dict) -> str:
    """Fills {name} placeholders; a missing value raises (lib.js fill() throws too)."""
    def rep(m):
        key = m.group(1)
        if key not in ctx:
            raise KeyError(f"missing placeholder {key!r} in {template!r}")
        return str(ctx[key])
    return re.sub(r"\{(\w+)\}", rep, template)


def period_name(p: dict, lang: str, L: dict, short: bool = False) -> str:
    """Period name from the locale (common.periods.<id>), falling back to the data file's label."""
    loc = L["common"].get("periods", {}).get(p["id"])
    if loc:
        return loc["short" if short else "name"]
    key = ("short_" if short else "label_") + ("pt" if lang == "pt" else "en")
    return p.get(key) or p[("label_pt" if lang == "pt" else "label_en")]


# Data and locales -----------------------------------------------------------------------

def load(settings: Settings):
    data = settings.site_data_dir
    read = lambda name: json.loads((data / name).read_text(encoding="utf-8"))  # noqa: E731
    return {name.split(".")[0]: read(name) for name in
            ("facts.json", "labels.json", "states.json", "national.json", "attention.json", "heatmap.json",
             "history.json", "periods.json")}


def locale_dir(root: Path, lang: str) -> Path:
    return root / "site" / "locales" / LANGS[lang]["locale"]


def load_locale(root: Path, lang: str, *, dev: bool = False, errors: dict | None = None) -> dict:
    """Merge site/locales/<locale>/<part>.json into one dict keyed by file stem (L["common"], L[<screen id>]).
    In development a broken screen part is left out and reported in errors; a shared part always raises."""
    out = {}
    for path in sorted(locale_dir(root, lang).glob("*.json")):
        try:
            out[path.stem] = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError) as exc:
            if not dev or path.stem in SHARED_PARTS:
                raise ValueError(f"{path}: {exc}") from exc
            if errors is not None:
                errors[path.stem] = f"{path.relative_to(root)}: {exc}"
    missing = [p for p in SHARED_PARTS if p not in out]
    if missing:
        raise FileNotFoundError(f"locale parts missing for {lang}: {missing}")
    return out


def chapter_list(L: dict) -> list[dict]:
    """The nine chapters and the method, with their questions, for the bar, the menu and the index."""
    q = L["common"]["questions"]
    return [{"id": s["id"], "n": s["n"], "q": q[s["id"]],
             "step": fill(L["common"]["chapter_step"], {"n": s["n"], "total": screens.TOTAL}) if s["n"] else ""}
            for s in screens.SCREENS]


# Shared context -------------------------------------------------------------------------

def context(D: dict, lang: str, L: dict) -> dict:
    """Formatted numbers and names that more than one screen can use, from facts.json and labels (the
    method screen fills its sentences with all of them). A value that only one screen needs belongs in
    that screen's module."""
    f = D["facts"]
    T = f["national"]["total"]
    PF = f["national"]["pf"]
    last, prev = f["meta"]["last_month"], f["meta"]["prev_month"]
    st = f["states"]
    att = f["attention"]
    bt = f["backtest"]["main"]
    sens = [r["n_flagged"] for r in D["attention"]["sensitivity"]]
    per = f["periods"]
    plist = per["list"]
    assoc = f["associations"]
    rec = T["record"]
    hist = per["watch_list_history"] or {}
    # The type of credit furthest above its own pre-pandemic level, in the site's modality groups.
    idx = per["index_by_group"]
    top_idx = idx["groups"][0] if idx["groups"] else None
    mod_label = lambda c, g: next((m["label_pt" if lang == "pt" else "label_en"] for m in D["labels"]["modality_groups"][c]  # noqa: E731
                                   if m["id"] == g), g)
    client_lc = lambda c: L["common"]["pf" if c == "PF" else "pj"].lower()  # noqa: E731
    pandemic = next((p for p in D["periods"]["periods"] if p["id"] == "pandemic"), None)
    health_end = next((e["start_date"][:7] for e in D["periods"]["events"] if e["event_id"] == "fim_espin_2022"), None)
    return {
        "month_long": month_long(last, lang, L), "month_short": month_short(last, lang, L),
        "prev_month_short": month_short(prev, lang, L),
        "start": month_short(f["meta"]["first_month"], lang, L), "end": month_short(last, lang, L),
        "start_year": f["meta"]["first_month"][:4],
        "higher_short": month_short(rec["higher_last"], lang, L) if rec.get("higher_last") else "",
        "n": st["n"], "n_up": st["n_up"], "n_down": st["n_down"], "n_above": st["n_above_range"],
        "rate": pct(T["rate"], 1, lang), "prev_rate": pct(T["prev_rate"], 1, lang), "change": pp(T["change_pp"], 1, lang, L),
        "pre_rate": pct(plist[0]["total"], 1, lang),
        "pf_change": pp(PF["change_pp"], 1, lang, L),
        "group": mod_label(top_idx["client"], top_idx["group"]) if top_idx else "", "client_lc": client_lc(top_idx["client"]) if top_idx else "",
        "times": num(top_idx["index"] / 100, 1, lang) if top_idx else "",
        "n_groups": idx["n_groups"],
        "lag": assoc["selic"]["total"]["best_lag"], "max_lag": assoc["max_lag"],
        "n_flagged": num(att["flagged"], 0, lang),
        "min_portfolio": money(att["min_portfolio"], lang, L),
        "band_hi_pct": num(100 * att["band_hi_q"], 0, lang), "band_lo_pct": num(100 * att["band_lo_q"], 0, lang),
        "peak_month": month_short(hist["peak_month"], lang, L) if hist.get("peak_month") else "",
        "list_first": month_short(hist["first_month"], lang, L) if hist.get("first_month") else "",
        "bt_start": month_short(bt["start"], lang, L), "bt_end": month_short(bt["end"], lang, L),
        "bcb_share": frac(f["accounting_change"]["bcb_share_rise_dec2024_dec2025"], 0, lang),
        "break_month": month_short(f["accounting_change"]["month"], lang, L), "break_year": f["accounting_change"]["month"][:4],
        "pandemic_start": month_short(pandemic["start"], lang, L) if pandemic else "",
        "health_end": month_short(health_end, lang, L) if health_end else "",
        "min_n": num(min(sens), 0, lang), "max_n": num(max(sens), 0, lang),
        # The shared note under charts of a 12-month change (macros figure(gradual=true)): "Parte da alta"
        # when the national rate rose, "Parte da variação" otherwise.
        "note_gradual": L["common"]["note_gradual" if not _is_zero(_abs_text(T["change_pp"], 1)) and T["change_pp"] > 0
                                   else "note_gradual_change"],
    }


def runtime_strings(L: dict, lang: str, D: dict) -> dict:
    """The subset of strings the browser needs for tooltips, toggles, charts and the top bar."""
    skip = {"meta", "notfound", "metodo"}
    keep = {k: v for k, v in L.items() if k not in skip}
    keep["lang"] = lang
    keep["locale"] = LANGS[lang]["locale"]
    keep["chapters"] = [{"id": c["id"], "n": c["n"], "q": c["q"]} for c in chapter_list(L)]
    keep["total"] = screens.TOTAL
    keep["accounting_month"] = D["facts"]["accounting_change"]["month"]   # lib.js acrossRule, fmt.moveYear
    return keep


# Stylesheet -----------------------------------------------------------------------------

CSS_BANNER = ("/* Over90 stylesheet, built by src/over90/render.py from styles/base.css and styles/screens/*.css.\n"
              "   Edit those files and render again; changes made here are overwritten. */\n")


def css_text(root: Path, *, dev: bool = False) -> str:
    """styles/base.css and one stylesheet per screen, in page order, as one stylesheet."""
    parts = [("base", root / "styles" / "base.css")] + [(sid, root / "styles" / "screens" / f"{sid}.css") for sid in SECTIONS]
    chunks = [CSS_BANNER]
    for name, path in parts:
        try:
            text = path.read_text(encoding="utf-8")
        except OSError as exc:
            if not dev or name == "base":
                raise
            print(f"OVER90_DEV: stylesheet for {name} missing: {exc}", file=sys.stderr)
            text = f"/* {name}: stylesheet missing */\n"
        rel = path.relative_to(root).as_posix()
        chunks.append(f"\n/* ==== {rel} ==== */\n{text.rstrip()}\n")
    return "".join(chunks)


def build_css(root: Path, out_root: Path, *, dev: bool = False) -> Path:
    """Writes css/over90.css (see css_text)."""
    target = out_root / "css" / "over90.css"
    _write(target, css_text(root, dev=dev))
    return target


# Render loop ----------------------------------------------------------------------------

def _write(target: Path, text: str) -> None:
    """Atomic write: a temporary file with a unique name in the same folder, then os.replace. Two renders
    running at the same time never share a temporary file, and a reader (wrangler dev, Playwright) sees
    either the old file or the new one, never a part of it."""
    target.parent.mkdir(parents=True, exist_ok=True)
    mode = (target.stat().st_mode & 0o777) if target.exists() else 0o644
    fd, name = tempfile.mkstemp(dir=target.parent, prefix=f".{target.name}.", suffix=".tmp")
    tmp = Path(name)
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="") as fh:
            fh.write(text)
        os.chmod(tmp, mode)
        os.replace(tmp, target)
    except BaseException:
        tmp.unlink(missing_ok=True)
        raise


def _write_all(files: dict[Path, str]) -> list[Path]:
    for target, text in files.items():
        _write(target, text)
    return list(files)


def _placeholder(chapter: dict, exc: BaseException) -> Markup:
    detail = "".join(traceback.format_exception_only(type(exc), exc)).strip()
    where = traceback.extract_tb(exc.__traceback__)[-1:] if exc.__traceback__ else []
    loc = f" ({where[0].filename.rsplit('/', 2)[-1]}:{where[0].lineno})" if where else ""
    return Markup(
        f'<section class="k-screen k-dev-error" id="{escape(chapter["id"])}" data-chapter="{chapter["n"] or ""}" '
        f'aria-labelledby="{escape(chapter["id"])}-title">\n'
        f'  <p class="k-kicker">{escape(chapter["question"])}</p>\n'
        f'  <h2 class="k-title" id="{escape(chapter["id"])}-title">OVER90_DEV: {escape(chapter["id"])}</h2>\n'
        f'  <pre class="k-dev-pre">{escape(detail + loc)}</pre>\n</section>\n')


def make_env(root: Path) -> Environment:
    env = Environment(loader=FileSystemLoader(str(root / "templates")), undefined=StrictUndefined,
                      autoescape=True, trim_blocks=True, lstrip_blocks=True)
    env.filters["term"] = _term_filter
    return env


def render_site(settings: Settings, out_root: Path | None = None, dev: bool | None = None) -> list[Path]:
    """Renders the stylesheet and both languages in memory, then writes every file. A strict build that
    fails anywhere writes nothing, so the pages, the stylesheet and both languages always match."""
    root = settings.root
    out_root = out_root or (settings.out / "site")
    dev = dev_mode() if dev is None else dev
    env = make_env(root)
    D = load(settings)
    files: dict[Path, str] = {out_root / "css" / "over90.css": css_text(root, dev=dev)}
    for lang, info in LANGS.items():
        errors: dict = {}
        L = load_locale(root, lang, dev=dev, errors=errors)
        ctx = context(D, lang, L)
        base = "/" if lang == "pt" else "/en/"
        chapters = chapter_list(L)
        shared = dict(lang=lang, L=L, ctx=ctx, base=base, other_base="/en/" if lang == "pt" else "/",
                      site_url=SITE_URL, chapters=chapters, total=screens.TOTAL, minus=MINUS,
                      source=fill(L["common"]["source"], ctx))
        html, texts = {}, {}
        for sc, ch in zip(screens.SCREENS, chapters):
            sid = sc["id"]
            chapter = {"id": sid, "n": sc["n"], "question": ch["q"], "step": ch["step"], "total": screens.TOTAL,
                       "details": sc["details"]}
            try:
                if sid in errors:
                    raise ValueError(errors[sid])
                s = screens.module(sid).texts(D, lang, L, ctx)
                html[sid] = Markup(env.get_template(f"screens/{sid}.html.j2").render(shared | {"s": s, "chapter": chapter}))
                texts[sid] = s
            except Exception as exc:  # noqa: BLE001 (any failure of one screen becomes a placeholder in development)
                if not dev:
                    raise
                print(f"OVER90_DEV: screen {sid} ({lang}) failed: {type(exc).__name__}: {exc}", file=sys.stderr)
                html[sid] = _placeholder(chapter, exc)
        og_title = texts.get("brasil", {}).get("title") or L["meta"]["title"]
        files[out_root / info["dir"] / "index.html"] = env.get_template("page.html.j2").render(
            shared | {"html": html, "order": SECTIONS, "og_title": og_title,
                      "strings": json.dumps(runtime_strings(L, lang, D), ensure_ascii=False,
                                            separators=(",", ":")).replace("</", "<\\/")})
        files[out_root / info["dir"] / "404.html"] = env.get_template("404.html.j2").render(shared)
    return _write_all(files)


if __name__ == "__main__":
    for p in render_site(Settings()):
        print(p, p.stat().st_size)
