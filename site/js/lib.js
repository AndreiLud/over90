// Over90 shared library: strings, number formats, colours, the top bar, detail panels, the chart kit
// (period ruler, year axis, grid, point labels, readout line and tip, data tables) and data loading.
// Ported from the revision 2 kit (_local/revisao-2/prototipos/shared/kit/kit.js) for both languages:
// every word comes from the locale strings (S), never from this file. Numbers come from site/data.
//
//   import { S, fmt, h, el, periodRuler, yearAxis, yGrid, chartReadout, dataTable } from "../lib.js";
//   fmt.pct(5.1047) → "5,1%" | "5.1%";  fmt.signedPoints(0.94) → "+0,9 ponto" | "+0.9 points"

export const S = JSON.parse(document.getElementById("strings").textContent);
export const LANG = S.lang;
export const MINUS = "−";
export const NARROW = 600;           // a chart narrower than this uses the short period names
const SVGNS = "http://www.w3.org/2000/svg";
const W = S.common.fmt;             // words of the number formats, from common.json

/* ------------------------------------------------------------------ colours */

// Period ruler tones (--ruler-a and --ruler-b in styles/base.css), lighter than the old bands.
export const TONES = ["#F0ECE3", "#E8E2D5"];
export const COLORS = {
  paper: "#F5F2EB", ink: "#1C1B18", ink2: "#57534B", context: "#CFC8BA", red: "#C75530", bandA: TONES[0], bandB: TONES[1],
};
/**
 * One colour and one line form per series, the same on every chart (styles/base.css draws them with the
 * --c-* tokens): line: class of the path (stroke, width, dash), mark: class of the end dot and focus dot
 * (fill), name: class of the name in a direct label, row: spread into a renderReading row (key colour and form).
 * subject: the one red series of a chart, the one the title talks about when it is neither individuals nor
 * businesses (Brasil on the opening, the chosen state, the highlighted type of credit, the watch list share,
 * delinquency in juros): solid, the thick line, a thicker readout key (hi), its name in bold ink.
 * pf: blue, long dashes. pj: ink, dots. Together, as a pair, on every screen that shows both.
 * selic: rust, solid, drawn in steps (d3.curveStepAfter: the target changes at Copom meetings).
 * unemp: dark blue, solid and continuous. muted: secondary ink, thin and solid (Brasil when it is not what
 * the title talks about, the other lines of a small multiple). ref: a reference level (the pre-pandemic average), a thin
 * solid line lighter than every series; it has no readout key.
 *   path.attr("class", SERIES_STYLE.pf.line); readout row: { ...SERIES_STYLE.pf.row, label, value }
 * A series the title talks about keeps its colour and form and adds the class k-s-hi (thicker).
 */
export const SERIES_STYLE = {
  subject: { color: "var(--c-subject)", line: "k-s-subject", mark: "k-mark-subject", name: "k-label-hi", row: { key: "var(--c-subject)", hi: true } },
  pf: { color: "var(--c-pf)", line: "k-s-pf", mark: "k-mark-pf", name: "k-name-pf", row: { key: "var(--c-pf)", shape: "longdash" } },
  pj: { color: "var(--c-pj)", line: "k-s-pj", mark: "k-mark-pj", name: "k-name-pj", row: { key: "var(--c-pj)", shape: "dot" } },
  selic: { color: "var(--c-selic)", line: "k-s-selic", mark: "k-mark-selic", name: "k-name-selic", step: true, row: { key: "var(--c-selic)", shape: "step" } },
  unemp: { color: "var(--c-unemp)", line: "k-s-unemp", mark: "k-mark-unemp", name: "k-name-unemp", row: { key: "var(--c-unemp)" } },
  muted: { color: "var(--ink-2)", line: "k-s-muted", mark: "k-mark-muted", name: "k-label", row: { key: "var(--ink-2)" } },
  ref: { color: "var(--c-ref)", line: "k-s-ref" },
};
// The diverging scale of the maps lives in src/over90/render.py (RISE, FALL, FLAT, BREAKS); the estados
// screen writes it into its page JSON, so the browser and the server use one palette.

/* ------------------------------------------------------------------ chapters */

// From the page strings (render.py): [{ n, id, q }], the method with n = null.
export const CHAPTERS = S.chapters.filter((c) => c.n);
export const METHOD = S.chapters.find((c) => !c.n) || null;
export const TOTAL = S.total;
/** Chapter by number or id. */
export const chapter = (key) => S.chapters.find((c) => c.n === key || c.id === key) || null;

/* ------------------------------------------------------------------ months */

export const MONTHS = S.common.months_short;
export const MONTHS_LONG = S.common.months;
/** "2026-10" → month index (year * 12 + month - 1). */
export const mi = (key) => +key.slice(0, 4) * 12 + +key.slice(5, 7) - 1;
/** Month index → "2026-10". */
export const mkey = (i) => `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`;
const toMonth = (m) => (typeof m === "string" ? mi(m) : m);

/* ------------------------------------------------------------------ periods */

/** Period name from the locale (common.periods.<id>), falling back to the data file. short: ruler names. */
export const periodName = (p, { short = false } = {}) => {
  const loc = S.common.periods?.[p.id];
  if (loc) return short ? loc.short : loc.name;
  return LANG === "pt" ? (short ? p.short_pt || p.label_pt : p.label_pt) : (short ? p.short_en || p.label_en : p.label_en);
};
/** Periods of periods.json (the whole file or .periods), with month indices and names. */
export function periodList(data) {
  const list = Array.isArray(data) ? data : data.periods;
  return list.map((p, k) => ({ ...p, k, s: mi(p.start), e: mi(p.end), name: periodName(p), short: periodName(p, { short: true }) }));
}
/** Period that holds the month (index or "yyyy-mm"); null outside the series. */
export function periodAt(periods, m) {
  const i = toMonth(m);
  return periodList(periods).find((p) => p.s <= i && i <= p.e) || null;
}
/** Full period name of a month, for the readout and the tip. */
export const periodNameAt = (periods, m) => periodAt(periods, m)?.name || "";

/* ------------------------------------------------------------------ numbers */

const nfCache = new Map();
const nf = (d, grouping = true) => {
  const key = `${d}:${grouping}`;
  if (!nfCache.has(key)) {
    nfCache.set(key, new Intl.NumberFormat(grouping ? S.locale : "en", { minimumFractionDigits: d, maximumFractionDigits: d, useGrouping: grouping }));
  }
  return nfCache.get(key);
};
const isZeroText = (s) => !/[1-9]/.test(s);
// Intl rounds half away from zero on the shortest decimal form of the number (0.35 → 0.4, 1.005 → 1.01),
// as render.py does with Decimal(repr(v)). tests/site/fmt_cases.json holds the expected results.
const absText = (v, d) => nf(d).format(Math.abs(v));
/** |v| rounded to d decimals, as a number (the same rounding as the text). */
const roundAbs = (v, d) => Number(nf(d, false).format(Math.abs(v)));
/** Fills {name} placeholders; a missing value throws, as fill() in render.py raises. */
export const fill = (template, values) => template.replace(/\{(\w+)\}/g, (_, k) => {
  if (!(k in values)) throw new Error(`missing placeholder {${k}} in "${template}"`);
  return values[k];
});
// "ponto" below 2 and "pontos" from 2 in Portuguese; "point" only for exactly 1 in English. Decided on the
// rounded value that is shown (1.95 → "2,0 pontos").
const pointWord = (v, d) => {
  const x = roundAbs(v, d);
  return (LANG === "pt" ? x < 2 : x === 1) ? W.point : W.points;
};
const MONEY_SIZES = [1e12, 1e9, 1e6];

/**
 * Number formats of the site, in the page language: one decimal by default, U+2212 minus, half away
 * from zero (Intl), and a value that rounds to zero carries no sign. Words come from common.fmt.
 * render.py has the same functions with the same results (tests/site/fmt_cases.json).
 */
export const fmt = {
  /** 5.1047 → "5,1"; −0.31 → "−0,3" */
  num(v, d = 1) { const s = absText(v, d); return (v < 0 && !isZeroText(s) ? MINUS : "") + s; },
  /** 0.94 → "+0,9"; −0.31 → "−0,3"; 0.01 → "0,0" */
  signed(v, d = 1) { const s = absText(v, d); return isZeroText(s) ? s : (v > 0 ? "+" : MINUS) + s; },
  /** A value already in %: 5.1047 → "5,1%" */
  pct(v, d = 1) { return `${fmt.num(v, d)}%`; },
  /** A fraction from 0 to 1: 0.2714 → "27,1%" */
  pctOf(f, d = 1) { return fmt.pct(f * 100, d); },
  /** Integer with thousands separator: 1234 → "1.234" */
  int(v) { return fmt.num(v, 0); },
  /** Selic target level: always two decimals, as the Copom writes it (13,75%; 15,00%; 2,00%). */
  selic(v) { return fmt.pct(v, 2); },
  /** Decimals of a change of the Selic target: two when it has them (1,75 ponto), otherwise one (0,5 ponto). */
  selicDecimals(v) { return Math.abs(Math.round(v * 10) - v * 10) < 1e-6 ? 1 : 2; },
  /** Size of a change, without sign: 0.94 → "0,9 ponto"; 2.04 → "2,0 pontos" */
  points(v, d = 1) { return `${absText(v, d)} ${pointWord(v, d)}`; },
  /** Change with sign and word: 0.94 → "+0,9 ponto" */
  signedPoints(v, d = 1) { return `${fmt.signed(v, d)} ${pointWord(v, d)}`; },
  /**
   * First mention of a change: (4.1673, 5.1047) → "subiu 0,9 ponto, de 4,2% para 5,1%".
   * Options: d (decimals of the change), dFrom/dTo (decimals of the levels, default d), level(v, dd) (own
   * level format), span ("em 12 meses" → "subiu 0,9 ponto em 12 meses, de 4,2% para 5,1%").
   */
  change(from, to, { d = 1, dFrom = d, dTo = d, level = null, span = "" } = {}) {
    const lv = level || ((v, dd) => fmt.pct(v, dd));
    const delta = to - from;
    const sp = span ? ` ${span}` : "";
    if (isZeroText(absText(delta, d))) return fill(span ? W.steady_span : W.steady, { span: sp, to: lv(to, dTo) });
    return fill(W.change, { verb: delta > 0 ? W.rose : W.fell, size: fmt.points(delta, d), span: sp, from: lv(from, dFrom), to: lv(to, dTo) });
  },
  /** A change of the Selic target: (13.75, 15.5) → "subiu 1,75 ponto, de 13,75% para 15,50%". */
  selicChange(from, to, { span = "" } = {}) {
    return fmt.change(from, to, { d: fmt.selicDecimals(to - from), span, level: (v) => fmt.selic(v) });
  },
  /** Only the movement: (0.94, { span: "em 12 meses" }) → "subiu 0,9 ponto em 12 meses" */
  move(delta, { d = 1, span = "" } = {}) {
    const sp = span ? ` ${span}` : "";
    if (isZeroText(absText(delta, d))) return fill(span ? W.steady_move_span : W.steady_move, { span: sp });
    return fill(W.move, { verb: delta > 0 ? W.rose : W.fell, size: fmt.points(delta, d), span: sp });
  },
  /**
   * A 12-month change that ends in month m (index or "yyyy-mm"): fmt.move, plus common.across_rule when the
   * twelve months cross the start of the accounting rule (m from jan/2025 to dec/2025):
   * (2025-06, 0.62, { span: "em 12 meses" }) → "subiu 0,6 ponto em 12 meses (compara regra antiga e nova)".
   * accountingMonth defaults to facts.accounting_change.month (S.accounting_month, written by render.py).
   */
  moveYear(m, delta, { d = 1, span = "", accountingMonth = S.accounting_month } = {}) {
    const text = fmt.move(delta, { d, span });
    return acrossRule(m, accountingMonth) ? fill(W.with_note, { text, note: S.common.across_rule }) : text;
  },
  /** "2026-10" or index → "out/2026" | "Oct 2026" */
  month(m) { const i = toMonth(m); return fill(W.month_short, { m: MONTHS[i % 12], y: Math.floor(i / 12) }); },
  /** "2026-10" or index → "outubro de 2026" | "October 2026" */
  monthLong(m) { const i = toMonth(m); return fill(W.month_long, { m: MONTHS_LONG[i % 12], y: Math.floor(i / 12) }); },
  /**
   * Short reais: 853e6 → "R$ 853 mi"; 7.8e12 → "R$ 7,8 tri" (one decimal below 10). Rounds first, then picks
   * the unit and the decimals: 999.5e6 → "R$ 1,0 bi"; 9.96e9 → "R$ 10 bi". Unit words from common.fmt.money.
   */
  money(v) {
    const a = Math.abs(v), sign = v < 0 ? MINUS : "";
    let k = MONEY_SIZES.findIndex((s) => a >= s);
    if (k < 0) {
      if (roundAbs(a, 0) < MONEY_SIZES.at(-1)) return `R$ ${fmt.num(v, 0)}`;
      k = MONEY_SIZES.length - 1;
    }
    for (;;) {
      const x = a / MONEY_SIZES[k];
      const d = roundAbs(x, 1) < 10 ? 1 : 0;
      if (roundAbs(x, d) >= 1000 && k > 0) { k -= 1; continue; }
      const t = absText(x, d);
      return `R$ ${isZeroText(t) ? "" : sign}${t} ${W.money[k]}`;
    }
  },
  /**
   * A stretch of months: "mar a out/2026" | "Mar to Oct 2026" within one year, "jun/2016 a fev/2020" |
   * "Jun 2016 to Feb 2020" across years, one month alone when both are the same. Words from common.fmt.
   */
  monthRange(from, to) {
    const a = toMonth(from), b = toMonth(to);
    if (a === b) return fmt.month(a);
    const y = (i) => Math.floor(i / 12);
    if (y(a) === y(b)) return fill(W.range_year, { a: MONTHS[a % 12], b: MONTHS[b % 12], y: y(b) });
    return fill(W.range, { a: fmt.month(a), b: fmt.month(b) });
  },
  /** "A", "A e B", "A, B e C" | "A, B and C" */
  list(names) { const n = names.filter(Boolean); return n.length > 1 ? `${n.slice(0, -1).join(", ")} ${W.and} ${n.at(-1)}` : n.join(""); },
};

/**
 * True when a 12-month change ending in month m compares the old accounting rule with the new one: the
 * month is from the start of the rule to 11 months after it (jan/2025 to dec/2025). render.across_rule
 * gives the same answer in Python.
 */
export function acrossRule(m, accountingMonth = S.accounting_month) {
  if (accountingMonth == null || m == null) return false;
  const i = toMonth(m), a = toMonth(accountingMonth);
  return i >= a && i < a + 12;
}

/**
 * A state with its preposition, from common.uf_in: "no Tocantins", "na Bahia", "em São Paulo" |
 * "in the Federal District". cap: capital first letter, to open a sentence. render.uf_in is the same.
 */
export function ufIn(uf, { cap = false } = {}) {
  const t = S.common.uf_in?.[uf];
  if (t == null) throw new Error(`common.uf_in has no ${uf}`);
  return cap ? t.charAt(0).toUpperCase() + t.slice(1) : t;
}

/* ------------------------------------------------------------------ fonts and measures */

/** Waits for the faces the charts use, so text measures come out with the right font. */
export async function fontsReady() {
  const faces = ["400 14px 'Instrument Sans'", "600 14px 'Instrument Sans'", "400 12px 'Instrument Sans'"];
  await Promise.all(faces.map((f) => document.fonts.load(f, "Over90 0123456789 ↑↓−")));
  await document.fonts.ready;
}

let canvasCtx = null;
/** Width of a text in px. With an SVG on the page, measures in it (class and all); otherwise on a canvas. */
export function textWidth(text, { svg = null, cls = "", size = 12, weight = 400 } = {}) {
  if (svg && svg.isConnected) {
    const t = el("text", { class: cls, x: -9999, y: -9999 }, svg);
    t.textContent = text;
    const w = t.getComputedTextLength();
    t.remove();
    return w;
  }
  canvasCtx ||= document.createElement("canvas").getContext("2d");
  canvasCtx.font = `${weight} ${size}px "Instrument Sans"`;
  return canvasCtx.measureText(text).width;
}

/* ------------------------------------------------------------------ small DOM helpers */

const nodeOf = (t) => (t && typeof t.node === "function" ? t.node() : t);
const svgOf = (n) => (n instanceof SVGSVGElement ? n : n.ownerSVGElement);
/** Creates an SVG element with attributes and appends it to the parent. */
export function el(tag, attrs = {}, parent = null) {
  const n = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) n.setAttribute(k, v);
  if (parent) parent.append(n);
  return n;
}
/** Creates an HTML element: h("p", { class: "x" }, "text", otherNode). Text is never parsed as HTML. */
export function h(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === "class") n.className = v; else if (k === "style") n.style.cssText = v; else n.setAttribute(k, v === true ? "" : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) n.append(c instanceof Node ? c : String(c));
  return n;
}
let uid = 0;
const nextId = (p) => `${p}-${++uid}`;
function svgWidth(svg) {
  const vb = svg.viewBox && svg.viewBox.baseVal;
  if (vb && vb.width) return vb.width;
  return svg.clientWidth || +svg.getAttribute("width") || 0;
}

/** Light ink hatch, one per SVG. Returns "url(#id)". */
export function hatchPattern(target) {
  const svg = svgOf(nodeOf(target));
  if (svg.dataset.kHatch) return `url(#${svg.dataset.kHatch})`;
  const id = nextId("k-hatch");
  let defs = svg.querySelector(":scope > defs");
  if (!defs) { defs = el("defs"); svg.prepend(defs); }
  const pat = el("pattern", { id, patternUnits: "userSpaceOnUse", width: 4, height: 4, patternTransform: "rotate(45)" }, defs);
  el("line", { x1: 0, y1: 0, x2: 0, y2: 4, stroke: COLORS.ink, "stroke-opacity": 0.3, "stroke-width": 1.2 }, pat);
  svg.dataset.kHatch = id;
  return `url(#${id})`;
}

/* ------------------------------------------------------------------ top bar */

/**
 * Wires the top bar that render.py writes on every page (templates/macros.html.j2, topbar): the
 * Capítulos menu (button, Escape, click outside, focus leaving the bar), the "capítulo N de 9" text, the
 * question, the progress line, the current chapter in the menu and the language link (keeps the section).
 * The brand hides when the longest chapter question would not fit beside it, so the bar keeps one layout
 * while the reader scrolls. Below 600 px the step sits above the question, and the bar shows the brand
 * "Over90" instead of them while the current chapter's kicker is still in view under the bar (brand(true),
 * class k-bar--brand, called by main.js on scroll), so the question never shows twice. The progress line
 * runs on a light track. The question is cut only as a last resort.
 * Returns { bar, set(id), brand(on), open(), close(), current(), destroy() }; set() takes a chapter id.
 */
export function topBar(container = document.querySelector("[data-bar]")) {
  const bar = nodeOf(container);
  if (!bar) return null;
  const btn = bar.querySelector("[data-bar-btn]");
  const nav = bar.querySelector(".k-menu-nav");
  const menu = bar.querySelector(".k-menu");
  const step = bar.querySelector("[data-bar-step]");
  const live = bar.querySelector("[data-bar-where]");
  const where = live || bar.querySelector(".k-where");
  const progress = bar.querySelector("[data-bar-progress]");
  const langLink = bar.querySelector("[data-lang-switch]");
  const langBase = langLink ? langLink.getAttribute("href").split("#")[0] : null;
  let current = null;

  const isOpen = () => !!nav && !nav.hidden;
  const setOpen = (open, focusBtn = false) => {
    if (!btn || !nav) return;
    btn.setAttribute("aria-expanded", String(open));
    nav.hidden = !open;
    if (!open && focusBtn) btn.focus();
  };
  const onClick = () => setOpen(!isOpen());
  const onMenu = (e) => { if (e.target.closest("a")) setOpen(false); };
  const onKey = (e) => { if (e.key === "Escape" && isOpen()) setOpen(false, true); };
  const onDown = (e) => { if (isOpen() && !nav.contains(e.target) && !btn.contains(e.target)) setOpen(false); };
  // Tab out of the menu: focus would land on content under the open menu, so the menu closes.
  const onFocusOut = (e) => { if (isOpen() && e.relatedTarget && !bar.contains(e.relatedTarget)) setOpen(false); };
  btn?.addEventListener("click", onClick);
  menu?.addEventListener("click", onMenu);
  bar.addEventListener("focusout", onFocusOut);
  document.addEventListener("keydown", onKey);
  document.addEventListener("pointerdown", onDown);

  // Every text the slot can show: the chapter questions on the page, its own label on the 404 page.
  const texts = live ? S.chapters.map((c) => c.q) : where ? [where.textContent] : [];
  const fit = () => {
    if (!where) return;
    bar.classList.remove("k-bar--tight");
    const keep = where.textContent;
    const tight = texts.some((t) => { where.textContent = t; return where.scrollWidth > where.clientWidth + 0.5; });
    where.textContent = keep;
    bar.classList.toggle("k-bar--tight", tight);
  };
  const set = (id) => {
    const ch = chapter(id);
    if (!ch || ch.id === current) return;
    current = ch.id;
    if (step) { step.textContent = ch.n ? fill(S.common.chapter_step, { n: ch.n, total: TOTAL }) : ""; step.hidden = !ch.n; }
    if (live) live.textContent = ch.q;
    if (progress) progress.style.width = `${(100 * Math.min(ch.n || TOTAL, TOTAL)) / TOTAL}%`;
    menu?.querySelectorAll("a[data-chapter-link]").forEach((a) => {
      if (a.dataset.chapterLink === ch.id) a.setAttribute("aria-current", "location"); else a.removeAttribute("aria-current");
    });
    syncLang();
  };
  // The language link keeps the section, and the whole hash when it belongs to that section ("#estado?uf=BA",
  // written by a screen with history.replaceState, which fires no event): refreshed on hover, focus and click.
  const syncLang = () => {
    if (!langLink || !current) return;
    const hash = location.hash.startsWith(`#${current}?`) ? location.hash : `#${current}`;
    langLink.setAttribute("href", `${langBase}${hash}`);
  };
  for (const type of ["pointerenter", "focus", "click"]) langLink?.addEventListener(type, syncLang);
  addEventListener("hashchange", syncLang);
  fit();
  let lastW = 0;
  const ro = new ResizeObserver(() => { if (bar.clientWidth !== lastW) { lastW = bar.clientWidth; fit(); } });
  ro.observe(bar);
  document.fonts?.ready.then(fit);
  return {
    bar, set, open: () => setOpen(true), close: () => setOpen(false), current: () => current,
    brand: (on) => bar.classList.toggle("k-bar--brand", !!on),
    destroy() {
      ro.disconnect(); btn?.removeEventListener("click", onClick); menu?.removeEventListener("click", onMenu);
      bar.removeEventListener("focusout", onFocusOut); removeEventListener("hashchange", syncLang);
      for (const type of ["pointerenter", "focus", "click"]) langLink?.removeEventListener(type, syncLang);
      document.removeEventListener("keydown", onKey); document.removeEventListener("pointerdown", onDown);
    },
  };
}

/* ------------------------------------------------------------------ year axis and grid */

/**
 * Years under a time chart, with few ticks: step of 1, 2, 5 or 10 years, aligned to the latest year, with
 * no label leaving the chart or touching its neighbour. x: month index → px (a month spans i ± 0.5).
 * Returns { height } (4 px tick plus the label).
 */
export function yearAxis(target, x, { top = 0, first, last, maxTicks = 6, minGap = 24, bounds } = {}) {
  const g0 = nodeOf(target), svg = svgOf(g0);
  const i0 = toMonth(first), i1 = toMonth(last);
  const [lo, hi] = bounds || [x(i0 - 0.5), x(i1 + 0.5)];
  const g = el("g", { class: "k-years" }, g0);
  const years = [];
  for (let y = Math.ceil(i0 / 12); y * 12 <= i1; y++) if (y * 12 > i0) years.push(y);
  if (!years.length) return { height: 0 };
  const w = textWidth("0000", { svg, cls: "k-tick", size: 12 });
  const span = years.length > 1 ? x(years[1] * 12) - x(years[0] * 12) : Infinity;
  const stepY = [1, 2, 5, 10].find((s) => span * s >= w + minGap && Math.ceil(years.length / s) <= maxTicks) || 10;
  const yLast = years.at(-1);
  for (const y of years) {
    if ((yLast - y) % stepY !== 0) continue;
    const xx = x(y * 12 - 0.5);
    if (xx - w / 2 < lo - 0.5 || xx + w / 2 > hi + 0.5) continue;
    el("line", { class: "k-axis-mark", x1: xx, x2: xx, y1: top, y2: top + 4 }, g);
    const t = el("text", { class: "k-tick", x: xx, y: top + 17, "text-anchor": "middle", "data-k": "year" }, g);
    t.textContent = String(y);
  }
  return { height: 22 };
}

/**
 * Almost invisible grid and y labels, with few ticks. y: scale with ticks() (d3) or pass values.
 * Zero becomes the baseline in secondary ink; on a time chart (class k-time on its svg) the grid is lighter
 * still and the zero line takes the context tone. format: value → text (default fmt.pct with no decimals).
 */
export function yGrid(target, y, { left, right, ticks = 3, values, format = (v) => fmt.pct(v, 0), labelGap = 8 } = {}) {
  const g = el("g", { class: "k-ygrid" }, nodeOf(target));
  const vals = values || y.ticks(ticks);
  for (const v of vals) {
    const yy = Math.round(y(v)) + 0.5;
    el("line", { class: v === 0 ? "k-baseline" : "k-grid", x1: left, x2: right, y1: yy, y2: yy }, g);
    const t = el("text", { class: "k-tick", x: left - labelGap, y: yy + 4, "text-anchor": "end" }, g);
    t.textContent = format(v);
  }
  return g;
}

/* ------------------------------------------------------------------ period ruler */

/**
 * Period ruler, the same on every time chart: a 10 px band just under the year axis, stretches in two
 * alternating tones (the first period included), a 1 px tick in secondary ink at every boundary between
 * periods, and a light ink hatch from the accounting rule to the end (3 px taller than the band above and
 * below), labelled with common.accounting_label.
 *
 * One row of names under the band, in time order. Each name sits left-aligned inside its stretch, only where
 * it fits: the full name on desktop (the short one when the full one does not fit), the short name when the
 * chart is under 600 px. A stretch too narrow for its name stays unnamed: the readout names the period of the
 * touched month. The last stretch may right-align its name to the end of the chart when it clears the name
 * before it. The hatch label sits on the hatch itself (with a thin paper outline, class k-hatch-on) when it
 * fits inside the hatch, as on desktop; otherwise (phones) it takes the end of the names row, after a small
 * hatch swatch, ahead of any name. Either way the ruler is one band and one row: 30 px under its top.
 *
 * target: <svg> or <g>. x: month index → px. Options: top, periods (periods.json or .periods),
 * accountingMonth ("2025-01" or index), narrow (default: SVG width < 600), first/last (default: x domain),
 * bounds [left, right] (default: from the start of the first month to the end of the last), height (10),
 * gap (8, between names), rowHeight (16).
 * Returns { height, bottom, rows: 1, narrow, labels: [{ id, text, x, w, row: 0 }], hatch: { x, w, row, on } | null },
 * hatch.on "band" (the label on the hatch, row null) or "row" (in the names row, row 0).
 */
export function periodRuler(target, x, opts = {}) {
  const g0 = nodeOf(target), svg = svgOf(g0);
  const dom = typeof x.domain === "function" ? x.domain() : null;
  const first = opts.first != null ? toMonth(opts.first) : Math.ceil(+dom[0]);
  const last = opts.last != null ? toMonth(opts.last) : Math.floor(+dom[1]);
  const narrow = opts.narrow ?? svgWidth(svg) < NARROW;
  const top = opts.top ?? 0, H = opts.height ?? 10, gap = opts.gap ?? 8, rowH = opts.rowHeight ?? 16;
  const pad = 4;                                   // a name starts this far after its boundary tick
  const L = x(first - 0.5), R = x(last + 0.5);
  const [lo, hi] = opts.bounds || [L, R];
  const g = el("g", { class: "k-ruler" }, g0);
  const label = S.common.accounting_label;
  const measure = (text, cls) => textWidth(text, { svg, cls, size: 12 });

  const segs = periodList(opts.periods)
    .map((p) => ({ ...p, a: Math.max(p.s, first), b: Math.min(p.e, last) }))
    .filter((p) => p.a <= p.b)
    .map((p) => ({ ...p, x0: x(p.a - 0.5), x1: x(p.b + 0.5) }));
  for (const p of segs) {
    el("rect", { x: p.x0, y: top, width: Math.max(0, p.x1 - p.x0), height: H, fill: TONES[p.k % 2], "data-period": p.id }, g);
  }
  const acc = opts.accountingMonth != null ? toMonth(opts.accountingMonth) : null;
  let hx = null;
  if (acc != null && acc <= last) {
    hx = x(Math.max(acc, first) - 0.5);
    el("rect", { class: "k-hatch", x: hx, y: top - 3, width: Math.max(0, R - hx), height: H + 6, fill: hatchPattern(svg) }, g);
  }
  const ticks = segs.slice(1).map((p) => p.x0);
  const base = top + H + 15;                        // baseline of the names row
  const taken = [];
  const free = (a, b) => a >= lo - 0.5 && b <= hi + 0.5 && taken.every(([c, d]) => b + gap <= c || a >= d + gap);

  // The hatch label first: on the hatch when it fits inside it, else at the end of the names row. On the
  // hatch it starts after the hatch's own start or after a boundary tick, so no tick runs into its text.
  let hatch = null;
  const inPad = 4, sw = 14, sg = 6;
  if (hx != null) {
    const lw = measure(label, "k-hatch-label"), span = lw + 2 * inPad;
    const clear = (a) => a + span <= R - pad && ticks.every((t) => t <= a - 1 || t >= a + span + 2);
    const at = [hx + pad, ...ticks.filter((t) => t > hx).map((t) => t + pad)].find(clear);
    if (at != null || hx + pad + span <= R - pad) {
      hatch = { x: at ?? hx + pad, w: span, row: null, on: "band" };
    } else {
      const w = sw + sg + lw;
      const a = Math.max(lo, hi - w);
      taken.push([a, a + w]);
      hatch = { x: a, w, row: 0, on: "row" };
    }
  }
  // Boundary ticks: over the band and 4 px under it, where the names start; only under the band where the
  // hatch label sits on it (when no clear place was found).
  for (const t of ticks) {
    const under = hatch?.on === "band" && t > hatch.x - 2 && t < hatch.x + hatch.w + 2;
    el("line", { class: "k-ruler-tick", x1: t, x2: t, y1: under ? top + H + 1 : top, y2: top + H + 4, "data-k": "boundary" }, g);
  }

  const labels = [];
  segs.forEach((p, k) => {
    const cands = narrow ? [p.short] : [...new Set([p.name, p.short])];
    let pick = null;
    for (const text of cands) {
      const w = measure(text, "k-period"), a = p.x0 + pad;
      if (a + w <= p.x1 - 2 && free(a, a + w)) { pick = { text, x: a, w }; break; }
    }
    // The last stretch: its name right-aligned to the end, reaching back at most into the stretch before it.
    if (!pick && k === segs.length - 1) {
      const from = (k ? segs[k - 1].x0 : lo) + pad;
      for (const text of cands) {
        const w = measure(text, "k-period"), a = hi - w;
        if (a >= from && free(a, a + w)) { pick = { text, x: a, w }; break; }
      }
    }
    if (pick) { taken.push([pick.x, pick.x + pick.w]); labels.push({ id: p.id, ...pick, row: 0 }); }
  });
  for (const l of labels) {
    const t = el("text", { class: "k-period", x: l.x, y: base, "data-k": "period", "data-row": 0, "data-period": l.id }, g);
    t.textContent = l.text;
  }
  if (hatch) {
    const hg = el("g", { "data-k": "hatch", "data-on": hatch.on }, g);
    let t;
    if (hatch.on === "band") {
      t = el("text", { class: "k-hatch-label k-hatch-on", x: hatch.x + inPad, y: top + H / 2 + 4.2, "data-k": "hatch-label" }, hg);
    } else {
      hg.setAttribute("data-row", 0);
      const y = base - 9;
      el("rect", { x: hatch.x, y, width: sw, height: 10, fill: TONES[1] }, hg);
      el("rect", { x: hatch.x, y, width: sw, height: 10, fill: hatchPattern(svg) }, hg);
      t = el("text", { class: "k-hatch-label", x: hatch.x + sw + sg, y: base, "data-k": "hatch-label", "data-row": 0 }, hg);
    }
    t.textContent = label;
  }
  const height = H + 4 + rowH;
  return { height, bottom: top + height, rows: 1, narrow, labels, hatch };
}

/* ------------------------------------------------------------------ point label (last value and peak) */

/**
 * Direct label of a point, in up to two lines (name above, value below), with a paper halo.
 * lines: [{ text, cls }] top to bottom. anchor: "start" | "middle" | "end". y: baseline of the last line.
 */
export function pointLabel(target, { x, y, lines, anchor = "end", lineHeight = 17 }) {
  const t = el("text", { x, y: y - (lines.length - 1) * lineHeight, "text-anchor": anchor }, nodeOf(target));
  lines.forEach((l, j) => {
    const s = el("tspan", { class: `k-halo ${l.cls || "k-label"}`, x, dy: j ? lineHeight : 0 }, t);
    s.textContent = l.text;
  });
  return t;
}

/* ------------------------------------------------------------------ readout line and tip */

/**
 * Writes a reading into an element (the fixed line or the tip).
 * content: { head: ["out/2026", "Juros caem de novo"], rows: [{ key, dash, hi, shape, box, label, value, note }], foot }.
 * key is a CSS colour (e.g. "var(--red)") and draws a legend stroke (dash: dashed; hi: thicker, for the red
 * series of the title); shape draws it in the series' own form: "longdash", "dot" or "step" (class
 * k-key-<shape>; SERIES_STYLE.<series>.row gives key, shape and hi together); box: true draws a 12 px square
 * instead, for bar charts; no key, no mark.
 */
export function renderReading(target, content, { hint = null } = {}) {
  const box = nodeOf(target);
  const head = h("p", { class: "k-ro-head" }, h("b", { class: "k-ro-when" }, content.head?.[0] ?? ""));
  for (const s of (content.head || []).slice(1)) if (s) head.append(h("span", { class: "k-ro-sep", "aria-hidden": "true" }, "·"), h("span", { class: "k-ro-period" }, s));
  if (hint) head.append(h("span", { class: "k-ro-hint" }, hint));
  const parts = [head];
  if (content.rows?.length) {
    const rows = h("p", { class: "k-ro-rows" });
    // Key, label and value stay together in .k-ro-main (the label may wrap, the value never starts a line);
    // the note follows, on its own line on a phone (styles/base.css).
    for (const r of content.rows) {
      const keyCls = `k-key${r.box ? " k-key-box" : r.shape ? ` k-key-${r.shape}` : r.dash ? " k-dash" : r.hi ? " k-key-hi" : ""}`;
      rows.append(h("span", { class: "k-ro-item" },
        h("span", { class: "k-ro-main" },
          r.key ? h("span", { class: keyCls, style: `--key: ${r.key}`, "aria-hidden": "true" }) : null,
          r.label ? h("span", { class: "k-ro-label" }, r.label) : null,
          r.value != null ? h("span", { class: "k-ro-val" }, r.value) : null),
        r.note ? h("span", { class: "k-ro-note" }, r.note) : null));
    }
    parts.push(rows);
  }
  if (content.foot) parts.push(h("p", { class: "k-ro-foot" }, content.foot));
  box.replaceChildren(...parts);
}

// One floating tip for the whole page (chartReadout and the screens with their own hit testing, like the map).
// It remembers who showed it, so a chart that redraws or loses the mouse never closes another one's tip.
let kTip = null, tipOwner = null;
function tipNode() {
  if (!kTip) {
    kTip = h("div", { class: "k-tip", hidden: true, "aria-hidden": "true" });
    document.body.append(kTip);
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") hideTip(); });
  }
  return kTip;
}
function placeTip(t, cx, cy, side = "right") {
  t.hidden = false;
  const w = t.offsetWidth, hh = t.offsetHeight;
  const vw = document.documentElement.clientWidth, vh = document.documentElement.clientHeight;
  const barH = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--bar-h")) || 48;
  const right = cx + 16, leftSide = cx - 16 - w;
  let left = side === "left" ? (leftSide < 8 ? right : leftSide) : (right + w > vw - 8 ? leftSide : right);
  left = Math.max(8, Math.min(left, vw - w - 8));
  let top = cy - 16 - hh;
  if (top < barH + 8) top = Math.min(cy + 20, vh - hh - 8);
  t.style.left = `${Math.round(left)}px`;
  t.style.top = `${Math.round(top)}px`;
}
/**
 * Shows the page's floating tip with a reading (renderReading content) next to a point in viewport
 * coordinates (clientX, clientY): above the point, on its right (side "left": on its left, as chartReadout
 * does in the right half of a chart, so the tip does not cover the line ends), flipped to stay inside the
 * window and below the top bar. owner: who shows it; a string (the screen id, e.g. "estados") also goes to
 * data-tip-for. compact: only the month and the values (no notes, no foot), as chartReadout shows it.
 */
export function showTip(content, cx, cy, { owner = null, side = "right", compact = false } = {}) {
  const t = tipNode();
  renderReading(t, content);
  t.classList.toggle("k-tip--compact", compact);
  tipOwner = owner;
  if (typeof owner === "string") t.dataset.tipFor = owner; else delete t.dataset.tipFor;
  placeTip(t, cx, cy, side);
}
/** Hides the tip; with an owner, only when that owner showed it. Escape always hides it. */
export const hideTip = (owner = null) => {
  if (!kTip || (owner != null && owner !== tipOwner)) return;
  kTip.hidden = true;
  tipOwner = null;
};

/**
 * Reading of a chart: a fixed line under it (the latest month by default; the touched month after a tap)
 * and, on desktop, a compact tip (month and values, no notes) that follows the mouse, picks the nearest
 * point anywhere in the plot and sits left of the cursor in the right half of the chart, so it does not
 * cover the line ends. A click fixes the month in the line. Keyboard: arrows month by month, Home and End to
 * the first and last, PageUp and PageDown jump 12, Escape back to the latest; the keyboard moves only the
 * fixed line (no tip). Focus outline only from the keyboard (:focus-visible). The fixed line is aria-live;
 * the mouse does not announce it.
 *
 * The line keeps at least the height of the default reading and grows after a tap when a reading is
 * longer. On a phone (under 600 px), after the first touch the line sticks to the bottom of the window
 * (class k-ro-sticky) while its chart is in view, so the numbers of the touched month are always seen.
 *
 * Options:
 *   svg, readout: elements (or d3 selections). The template's figure(readout=true) gives the readout slot.
 *   points: keys in reading order (e.g. month indices). x: key → px, to find the nearest.
 *   nearest(px, py): replaces the nearest search (e.g. bars, by height).
 *   plot: { left, right, top, bottom } in SVG units: crosshair area. hit: sensitive area (default: plot).
 *   render(key) → content for renderReading. mark(key, "idle" | "active"): the chart's own marks.
 *   anchor: accepted and ignored (the keyboard no longer shows a tip). crosshair (true), label (aria-label),
 *   state (from an earlier draw).
 *   initial: the default reading (default: the last point), shown at rest and after Escape.
 *   keys(event, current) → the key to read next, or null for the standard keys (e.g. up and down change panel).
 *   hints { fine, touch } and keysHelp: usage hint and end of the aria-label (default: common.hints, about months).
 *   The touch hint stays under every reading on a phone (no empty line after a tap); the mouse hint only at rest.
 * Returns { select(key, how = "tap"), reset, state(), destroy }.
 */
export function chartReadout(o) {
  const svg = nodeOf(o.svg), box = nodeOf(o.readout);
  const pts = o.points, initial = o.initial ?? pts.at(-1);
  const plot = o.plot, hit = o.hit || plot;
  const fine = matchMedia("(hover: hover) and (pointer: fine)");
  const hints = { fine: S.common.hints.fine, touch: S.common.hints.touch, ...(o.hints || {}) };
  const keysHelp = o.keysHelp ?? S.common.hints.keys;
  let current = o.state?.current ?? initial;
  let touched = o.state?.touched ?? false;
  let scrub = false, lastPointer = "mouse";
  const me = {};                        // owner of the tip while this chart shows it
  const phone = matchMedia(`(max-width: ${NARROW - 1}px)`);
  const stick = (on) => box.classList.toggle("k-ro-sticky", on && phone.matches);

  box.classList.add("k-readout");
  box.id ||= nextId("k-readout");
  box.setAttribute("aria-live", "polite");
  svg.classList.add("k-svg");
  svg.setAttribute("tabindex", "0");
  svg.setAttribute("role", "group");
  svg.setAttribute("aria-roledescription", S.common.chart_role);
  if (o.label) svg.setAttribute("aria-label", `${o.label} ${keysHelp}`);
  svg.setAttribute("aria-describedby", box.id);

  const layer = el("g", { class: "k-interact" }, svg);
  const cross = o.crosshair === false ? null
    : el("line", { class: "k-cross", y1: plot.top, y2: plot.bottom, x1: 0, x2: 0, style: "display:none" }, layer);
  const hitRect = el("rect", { class: "k-hit", x: hit.left, y: hit.top, width: hit.right - hit.left, height: hit.bottom - hit.top }, layer);

  const toSvg = (ev) => new DOMPoint(ev.clientX, ev.clientY).matrixTransform(svg.getScreenCTM().inverse());
  const nearest = o.nearest || ((px) => {
    let a = 0, b = pts.length - 1;
    while (b - a > 1) { const m = (a + b) >> 1; if (o.x(pts[m]) < px) a = m; else b = m; }
    return Math.abs(o.x(pts[a]) - px) <= Math.abs(o.x(pts[b]) - px) ? pts[a] : pts[b];
  });
  const hintFor = (k, isTouched) => (!fine.matches ? hints.touch : isTouched || k !== initial ? null : hints.fine);
  const hint = () => hintFor(current, touched);
  const draw = (k, state) => {
    if (cross) {
      cross.style.display = state === "active" && o.x ? "" : "none";
      if (o.x) { cross.setAttribute("x1", o.x(k)); cross.setAttribute("x2", o.x(k)); }
    }
    o.mark?.(k, state);
  };
  const rest = () => draw(current, current === initial && !touched ? "idle" : "active");
  const write = () => renderReading(box, o.render(current), { hint: hint() });
  // Tip left of the cursor in the right half of the chart, right of it in the left half.
  const tipAt = (k, cx, cy) => {
    const r = svg.getBoundingClientRect();
    showTip(o.render(k), cx, cy, { owner: me, compact: true, side: cx > r.left + r.width / 2 ? "left" : "right" });
  };
  const select = (k, how = "tap") => {
    current = k; touched = true;
    write(); draw(k, "active");
    if (how === "touch") stick(true);
    if (how !== "mouse-move") hideTip(me);
  };
  const reset = () => { current = initial; touched = false; stick(false); write(); rest(); hideTip(me); };

  // Minimum height: the default reading (the latest month), so the line under the chart has no blank paper
  // at rest; a longer reading after a tap makes it grow. The probe sits right after the readout, with its
  // classes and data-readout-for, so the screen's own readout rules (#<screen> .k-readout ...) apply to it.
  const measure = () => {
    const cls = [...box.classList].filter((c) => c !== "k-ro-sticky").join(" ");
    const probe = h("div", { class: cls, "data-readout-for": box.dataset.readoutFor ?? null, "aria-hidden": "true",
      style: `position:absolute; visibility:hidden; pointer-events:none; left:0; top:0; width:${box.clientWidth}px` });
    box.after(probe);
    renderReading(probe, o.render(initial), { hint: hintFor(initial, false) });
    const hh = probe.offsetHeight;
    probe.remove();
    box.style.minHeight = `${Math.ceil(hh)}px`;
  };

  const onMove = (ev) => {
    lastPointer = ev.pointerType;
    const p = toSvg(ev);
    if (ev.pointerType === "mouse") {
      const k = nearest(p.x, p.y);
      draw(k, "active");
      tipAt(k, ev.clientX, ev.clientY);
    } else if (scrub) select(nearest(p.x, p.y), "touch");
  };
  const onDown = (ev) => {
    lastPointer = ev.pointerType;
    if (ev.pointerType === "mouse") return;
    scrub = true;
    const p = toSvg(ev);
    select(nearest(p.x, p.y), "touch");
  };
  const onUp = () => { scrub = false; };
  const onClick = (ev) => {
    if (lastPointer !== "mouse") return;
    const p = toSvg(ev);
    select(nearest(p.x, p.y), "click");
  };
  const onLeave = (ev) => { if (ev.pointerType === "mouse") { hideTip(me); rest(); } };
  const onKey = (ev) => {
    const own = o.keys?.(ev, current);
    if (own != null) { ev.preventDefault(); select(own, "key"); return; }
    const i = pts.indexOf(current);
    const stepK = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -12, PageUp: 12 }[ev.key];
    let j = null;
    if (stepK) j = Math.max(0, Math.min(pts.length - 1, i + stepK));
    else if (ev.key === "Home") j = 0;
    else if (ev.key === "End") j = pts.length - 1;
    else if (ev.key === "Escape") { ev.preventDefault(); reset(); return; }
    if (j == null) return;
    ev.preventDefault();
    select(pts[j], "key");
  };
  const onFocus = () => { if (svg.matches(":focus-visible")) draw(current, "active"); };
  const onBlur = () => { hideTip(me); rest(); };
  hitRect.addEventListener("pointermove", onMove);
  hitRect.addEventListener("pointerdown", onDown);
  hitRect.addEventListener("click", onClick);
  hitRect.addEventListener("pointerleave", onLeave);
  hitRect.addEventListener("pointerup", onUp);
  hitRect.addEventListener("pointercancel", onUp);
  svg.addEventListener("keydown", onKey);
  svg.addEventListener("focus", onFocus);
  svg.addEventListener("blur", onBlur);

  write(); rest(); measure();   // a redraw keeps the readout element, and with it k-ro-sticky
  return {
    select: (k, how = "tap") => select(k, how), reset,
    state: () => ({ current, touched }),
    destroy() { hideTip(me); layer.remove(); svg.removeEventListener("keydown", onKey); svg.removeEventListener("focus", onFocus); svg.removeEventListener("blur", onBlur); },
  };
}

/* ------------------------------------------------------------------ detail buttons and panels */

/**
 * Wires the detail buttons that render.py writes (templates/macros.html.j2, details): 44 px buttons with a
 * plus icon, one panel open at a time per screen. Opening a panel fires "k-open" on it (bubbles); a chart
 * inside it (data-chart) is drawn by main.js as soon as it becomes visible.
 */
export function detailPanels(root = document) {
  for (const group of root.querySelectorAll("[data-details]")) {
    if (group.dataset.wired) continue;
    group.dataset.wired = "1";
    const btns = [...group.querySelectorAll(":scope > .k-more > .k-btn")];
    const panelOf = (b) => document.getElementById(b.getAttribute("aria-controls"));
    const close = () => btns.forEach((b) => { b.setAttribute("aria-expanded", "false"); const p = panelOf(b); if (p) p.hidden = true; });
    const open = (b) => {
      close();
      b.setAttribute("aria-expanded", "true");
      const p = panelOf(b);
      if (!p) return;
      p.hidden = false;
      p.dispatchEvent(new CustomEvent("k-open", { bubbles: true, detail: { id: b.dataset.detail } }));
    };
    btns.forEach((b) => b.addEventListener("click", () => (b.getAttribute("aria-expanded") === "true" ? close() : open(b))));
  }
}

/** Opens the closed panel that holds the element (for links to #calor or #mistura). Returns true if it opened one. */
export function openPanelFor(target) {
  const panel = target?.closest?.(".k-panel[hidden]");
  if (!panel) return false;
  const btn = document.querySelector(`[aria-controls="${panel.id}"]`);
  if (btn) btn.click(); else panel.hidden = false;
  return true;
}

/**
 * Detail buttons built in JavaScript, for content that only exists in the browser (same look as the
 * server-rendered ones). items: [{ id, label, content: () => Node | Node[] | string, wide }]. The content
 * is built on the first opening. Returns { open(id), close() }.
 */
export function detailButtons(container, items) {
  const root = nodeOf(container);
  const row = h("div", { class: "k-more" });
  const panels = h("div", { class: "k-panels" });
  root.append(row, panels);
  const entries = items.map((it) => {
    const pid = nextId(`k-panel-${it.id}`);
    const b = h("button", { class: "k-btn", type: "button", "aria-expanded": "false", "aria-controls": pid, id: `${pid}-btn` },
      h("span", { class: "k-plus", "aria-hidden": "true" }), h("span", { class: "k-btn-label" }, it.label));
    const p = h("div", { class: `k-panel${it.wide ? " k-wide" : ""}`, id: pid, role: "region", "aria-labelledby": `${pid}-btn`, hidden: true });
    row.append(b); panels.append(p);
    return { it, b, p, built: false };
  });
  const close = () => entries.forEach((e) => { e.b.setAttribute("aria-expanded", "false"); e.p.hidden = true; });
  const open = (id) => {
    const e = entries.find((x) => x.it.id === id);
    if (!e) return;
    close();
    if (!e.built) {
      const c = e.it.content();
      e.p.append(...(Array.isArray(c) ? c : [c]).map((n) => (n instanceof Node ? n : h("p", {}, n))));
      e.built = true;
    }
    e.b.setAttribute("aria-expanded", "true"); e.p.hidden = false;
  };
  for (const e of entries) {
    e.b.addEventListener("click", () => (e.b.getAttribute("aria-expanded") === "true" ? close() : open(e.it.id)));
  }
  fitDetailButtons(root);
  return { open, close };
}

/**
 * Phone layout of the detail buttons: under 600 px styles/base.css sets each row of buttons in two columns,
 * where a label may take two lines; a button whose label would need more than two lines spans both columns
 * (class k-btn-full). Runs again when the width changes, when the fonts arrive and when a panel opens (a
 * row inside a closed panel has no size until then). main.js calls it once for the page.
 */
const fitted = new WeakSet();
export function fitDetailButtons(root = document) {
  const scope = nodeOf(root);
  const phone = matchMedia(`(max-width: ${NARROW - 1}px)`);
  const run = () => {
    for (const b of scope.querySelectorAll(".k-more > .k-btn")) {
      const lab = b.querySelector(".k-btn-label");
      b.classList.remove("k-btn-full");
      if (!phone.matches || !lab || !lab.offsetParent) continue;
      const lh = parseFloat(getComputedStyle(lab).lineHeight) || 17;
      if (lab.getBoundingClientRect().height > 2 * lh + 1) b.classList.add("k-btn-full");
    }
  };
  run();
  if (fitted.has(scope)) return run;
  fitted.add(scope);
  let w = innerWidth, timer = null;
  addEventListener("resize", () => {
    if (innerWidth === w) return;
    w = innerWidth; clearTimeout(timer); timer = setTimeout(run, 100);
  });
  document.fonts?.ready.then(run);
  scope.addEventListener("k-open", () => requestAnimationFrame(run));
  return run;
}

/* ------------------------------------------------------------------ data table */

/**
 * Data table for "Ver os dados em tabela". cols: [{ label, num }] (num aligns right); rows: arrays of texts,
 * the first cell becomes the row header (row.muted = true shows the row in secondary ink). The caption stays
 * out of the scroll so it is never cut; cells do not wrap, only the header. Returns a fragment (caption and
 * scroll box), or with bare: true only the <table>, for the box that m.table() writes in the template:
 *   box.replaceChildren(dataTable({ cols, rows, bare: true }))
 */
export function dataTable({ caption, cols, rows, label = S.common.table_label, bare = false }) {
  const capId = bare || !caption ? null : nextId("k-table-cap");
  const t = h("table", { class: "k-table", "aria-labelledby": capId, "aria-label": capId ? null : caption || label });
  t.append(h("thead", {}, h("tr", {}, cols.map((c) => h("th", { scope: "col", class: c.num ? "k-n" : null }, c.label)))));
  t.append(h("tbody", {}, rows.map((r) => h("tr", { class: r.muted ? "k-muted" : null },
    r.map((v, j) => (j === 0 ? h("th", { scope: "row" }, v) : h("td", { class: cols[j]?.num ? "k-n" : null }, v)))))));
  if (bare) return t;
  const frag = document.createDocumentFragment();
  if (caption) frag.append(h("p", { class: "k-table-cap", id: capId }, caption));
  const box = h("div", { class: "k-table-scroll", tabindex: "0", role: "region", "aria-label": label }, t);
  frag.append(box);
  scrollCue(box);
  return frag;
}

/**
 * Cue for a table wider than its box (phones): a line "deslize para ver mais" | "swipe for more"
 * (common.scroll_more, 12 px, right-aligned) right above the box, and a paper fade on the right edge (class
 * k-scroll-more) until the reader has scrolled to the end. Follows the box size and its content (a chart
 * fills or replaces its table later). scrollCues() wires every .k-table-scroll of the page (main.js);
 * dataTable() wires the boxes it builds. Returns the update function.
 */
const cued = new WeakMap();
export function scrollCue(box) {
  box = nodeOf(box);
  if (cued.has(box)) return cued.get(box);
  const hint = h("p", { class: "k-scroll-hint", "aria-hidden": "true", hidden: true }, S.common.scroll_more);
  const update = () => {
    if (!hint.isConnected && box.isConnected) box.before(hint);
    const more = box.scrollWidth > box.clientWidth + 1;
    hint.hidden = !more;
    box.classList.toggle("k-scroll-more", more && box.scrollLeft + box.clientWidth < box.scrollWidth - 1);
  };
  cued.set(box, update);
  box.addEventListener("scroll", update, { passive: true });
  new ResizeObserver(update).observe(box);
  new MutationObserver(update).observe(box, { childList: true, subtree: true });
  update();
  return update;
}
export const scrollCues = (root = document) => nodeOf(root).querySelectorAll(".k-table-scroll").forEach((b) => scrollCue(b));

/* ------------------------------------------------------------------ data loading */

const cache = new Map();
export const load = (name) => {
  if (!cache.has(name)) cache.set(name, fetch(`/data/${name}`).then((r) => {
    if (!r.ok) throw new Error(`${name}: ${r.status}`);
    return r.json();
  }));
  return cache.get(name);
};

// D3 is loaded once, when the first chart comes near the viewport.
let d3Promise = null;
export const loadD3 = () => {
  if (window.d3) return Promise.resolve(window.d3);
  if (!d3Promise) d3Promise = new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "/vendor/d3-7.9.2/d3.min.js";
    s.onload = () => resolve(window.d3);
    s.onerror = reject;
    document.head.append(s);
  });
  return d3Promise;
};

/* ------------------------------------------------------------------ controls and drawing cycle */

// Segmented buttons: keeps aria-pressed in sync and calls back with the data attribute value.
export const segmented = (name, attr, onChange) => {
  const group = document.querySelector(`[data-seg="${name}"]`);
  if (!group) return;
  group.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    group.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    onChange(b.dataset[attr]);
  });
};

// Redraw on width change (debounced).
export const onResize = (elm, draw) => {
  let w = elm.clientWidth, timer = null;
  new ResizeObserver(() => {
    if (!elm.clientWidth) return;   // hidden (a closed detail panel): redraw when it shows again
    if (Math.abs(elm.clientWidth - w) < 8) return;
    w = elm.clientWidth;
    clearTimeout(timer);
    timer = setTimeout(draw, 120);
  }).observe(elm);
};

export const ready = (elm) => { elm.removeAttribute("aria-busy"); const l = elm.querySelector(".loading"); if (l) l.remove(); };
