// Screen periodos (chapter 2, "Quem piorou mais?"): a slope chart of the delinquency rate, two columns only.
// The average of the period before the pandemic and the average of the latest period, joined by straight
// lines in the site-wide forms (SERIES_STYLE in lib.js): individuals blue in long dashes, businesses ink in
// dots, Brasil thin and solid in secondary ink. The series the title talks about (data-variant on the title,
// picked in src/over90/screens/periodos.py) keeps its colour and form and gets the thicker line, the larger end
// dot and a bold name; it is never red. The value is written at both ends and the column headers say what the
// values are (the average of which months). A few faint grid lines (2%, 4%, 6%...) give the scale, labelled inside the plot where no
// line crosses them. The periods in between are not drawn: they are in the table of the screen, written by
// the template (templates/screens/periodos.html.j2). The mouse, a tap or the arrow keys read either column in
// the fixed line under the chart: its dates, months, the event that opened it and the three rates. The
// latest column carries the hatch of the new accounting rule (the ruler of this chart).
import { S, fmt, fill, el, load, fontsReady, textWidth, chartReadout, periodList, hatchPattern, mi,
  COLORS, TONES, NARROW, SERIES_STYLE, ready, onResize } from "../lib.js";

const T = S.periodos;
const NBSP = "\u00a0";
// The three lines; Brasil is not what this title talks about, so it is the muted line.
const BASE = [
  { key: "Total", name: S.common.series_total, st: SERIES_STYLE.muted },
  { key: "PJ", name: S.common.pj, st: SERIES_STYLE.pj },
  { key: "PF", name: S.common.pf, st: SERIES_STYLE.pf },
];
// Who the title talks about, by its variant: individuals, businesses, or both when it names the two.
const SUBJECT = { pf: ["PF"], pf_only: ["PF"], pj: ["PJ"], pj_only: ["PJ"], both: ["PF", "PJ"], none: ["PF", "PJ"] };
/** The lines with their classes, drawn in this order (the subject last, on top); the readout lists them the
 *  other way round. The subject: k-s-hi, bold name in its colour, value in bold ink; the others: name in
 *  their colour (Brasil in secondary ink), value in secondary ink. */
function seriesFor(variant) {
  const subject = SUBJECT[variant] || SUBJECT.pf;
  return BASE.map((s) => {
    const hi = subject.includes(s.key);
    return { ...s, hi, lineCls: hi ? `${s.st.line} k-s-hi` : s.st.line,
      nameCls: hi ? `k-label-hi ${s.st.name}` : s.st.name, valCls: hi ? "k-value" : "k-label" };
  }).sort((a, b) => a.hi - b.hi);
}
const LH = 20, BL = 15;          // line height and baseline of 14 px text
const SPAN = 480;                // desktop distance between the two columns

/** Words into lines no wider than maxW (a no-break space keeps a date range together). */
function wrap(text, maxW, width) {
  const lines = [];
  let cur = "";
  for (const w of text.split(" ")) {
    const next = cur ? `${cur} ${w}` : w;
    if (!cur || width(next) <= maxW) cur = next; else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  return lines;
}

/** Pushes label centres apart (each { c, h }), keeping them between lo and hi where possible. */
function spread(list, lo, hi, gap = 2) {
  list.sort((a, b) => a.c - b.c);
  for (let i = 1; i < list.length; i++) {
    const min = list[i - 1].c + (list[i - 1].h + list[i].h) / 2 + gap;
    if (list[i].c < min) list[i].c = min;
  }
  const last = list.at(-1);
  const over = last ? last.c + last.h / 2 - hi : 0;
  if (over > 0) {
    last.c -= over;
    for (let i = list.length - 2; i >= 0; i--) {
      const max = list[i + 1].c - (list[i + 1].h + list[i].h) / 2 - gap;
      if (list[i].c > max) list[i].c = max;
    }
  }
  const first = list[0];
  if (first && first.c - first.h / 2 < lo) {
    const d = lo - (first.c - first.h / 2);
    list.forEach((l) => { l.c += d; });
  }
  return list;
}

export async function render(root, d3) {
  const [per, facts] = await Promise.all(["periods.json", "facts.json"].map(load));
  await fontsReady();
  const readout = root.closest("figure").querySelector('[data-readout-for="periods"]');
  const SERIES = seriesFor(root.closest("section")?.querySelector("[data-title]")?.dataset.variant);

  /* ---------- data: the period before the pandemic, the latest one, and the rate of each ---------- */
  const all = periodList(per);
  const cols = all.slice(Math.max(0, all.findIndex((p) => p.id === "pre_pandemic")));
  const n = cols.length;
  const ends = [0, n - 1];                         // the two columns drawn (indices into cols)
  const rows = per.group_rates || per.rates;
  const byKey = new Map(rows.filter((r) => r[1] === "").map((r) => [`${r[0]}|${r[2]}`, r]));
  const val = (key, k) => byKey.get(`${key}|${cols[k].id}`)?.[3] ?? null;
  const monthsOf = (k) => byKey.get(`PF|${cols[k].id}`)?.[5] ?? cols[k].e - cols[k].s + 1;
  const events = new Map((per.events || []).map((e) => [e.event_id, e]));
  const acc = facts.accounting_change?.month ? mi(facts.accounting_change.month) : null;
  const ruled = acc != null && cols[n - 1].e >= acc;
  /** "jun/2016 a fev/2020"; within one year "mar a out/2026" | "Mar to Oct 2026". */
  const range = (p) => fmt.monthRange(p.s, p.e);
  const values = ends.flatMap((k) => SERIES.map((s) => val(s.key, k))).filter((v) => v != null);
  const vMax = Math.max(...values);

  /* ---------- reading of one column (fixed line under the chart and tip) ---------- */
  const reading = (k) => {
    const p = cols[k];
    const m = monthsOf(k);
    const head = [...(k === n - 1 ? [T.now] : []), p.name, range(p), m === 1 ? T.month_one : fill(T.months_n, { n: fmt.int(m) })];
    const rowsOut = [...SERIES].reverse().map((s) => {
      const v = val(s.key, k);
      return { ...s.st.row, label: s.name, value: v == null ? "" : fmt.pct(v) };
    });
    const ev = p.starts_with_event ? events.get(p.starts_with_event) : null;
    const opened = ev ? fill(T.opened_by, { event: S.lang === "pt" ? ev.label_pt : ev.label_en }) : k === 0 ? T.no_event : null;
    const rule = acc == null || p.e < acc ? null : p.s >= acc ? T.rule_all : fill(T.rule_from, { month: fmt.month(acc) });
    const foot = [opened, rule].filter(Boolean).join(" ");
    return { head, rows: rowsOut, foot: foot || null };
  };

  /* ---------- chart ---------- */
  let ro = null;
  const draw = () => {
    const W = Math.round(root.clientWidth);
    if (!W || n < 2) return;
    const narrow = W < NARROW;
    const svg = el("svg", { class: "k-svg k-time", viewBox: `0 0 ${W} 400` });
    root.replaceChildren(svg);                      // attached before measuring text
    const tw = (t, cls) => textWidth(t, { svg, cls });
    const text = (parent, s, attrs) => { const t = el("text", attrs, parent); t.textContent = s; return t; };

    // End labels: name and value on one line on a wide chart; on a phone the value only on the left and
    // the name above the value on the right.
    const gap = 6;
    const labelParts = (s, side) => {
      const v = val(s.key, side === "L" ? 0 : n - 1);
      const value = { t: fmt.pct(v), cls: s.valCls }, name = { t: s.name, cls: s.nameCls };
      if (!narrow) return [side === "L" ? [name, value] : [value, name]];
      return side === "L" ? [[value]] : [[name], [value]];
    };
    const lineW = (line) => line.reduce((a, q) => a + tw(q.t, q.cls), 0) + gap * (line.length - 1);
    const endLabels = { L: [], R: [] };
    for (const s of SERIES) {
      for (const side of ["L", "R"]) {
        if (val(s.key, side === "L" ? 0 : n - 1) == null) continue;
        const lines = labelParts(s, side);
        endLabels[side].push({ s, lines, w: Math.max(...lines.map(lineW)), h: lines.length * LH - 4 });
      }
    }
    const pad = narrow ? 11 : 14;                   // from the column to its labels
    const wL = Math.max(0, ...endLabels.L.map((l) => l.w));
    const wR = Math.max(0, ...endLabels.R.map((l) => l.w));
    const xL = Math.ceil(wL + pad + 1);
    const xR = Math.floor(Math.min(xL + (narrow ? W : SPAN), W - wR - pad - 1));
    const xOf = (k) => (k === 0 ? xL : xR);

    // Reading line, then the two column headers: name, "média de <months>", and on the latest column the
    // mark of the new accounting rule.
    let y = 0;
    const readLines = wrap(T.reading, W, (t) => tw(t, "k-label"));
    const readTop = y;
    y += readLines.length * LH + 12;
    const headTop = y;
    const avg = (p) => fill(T.avg_range, { range: range(p).split(" ").join(NBSP) });
    const head = (k, title, extra, maxW) => {
      const lines = [{ t: title, cls: "k-label-hi" },
        ...wrap(avg(cols[k]), maxW, (t) => tw(t, "k-label")).map((t) => ({ t, cls: "k-label" }))];
      if (extra) lines.push(extra);
      lines.forEach((l) => { l.w = tw(l.t, l.cls) + (l.swatch ? 20 : 0); });
      return { k, lines, w: Math.max(...lines.map((l) => l.w)) };
    };
    const right = head(n - 1, T.now, ruled ? { t: S.common.accounting_label, cls: "k-hatch-label", swatch: true } : null, narrow ? W / 2 - 8 : 280);
    right.x0 = narrow ? Math.max(W / 2 + 8, Math.min(xR - 6, W - right.w)) : Math.max(0, Math.min(W - right.w, xR - right.w / 2));
    const left = head(0, cols[0].name, null, narrow ? right.x0 - 17 : 280);
    left.x0 = narrow ? 1 : Math.max(1, Math.min(right.x0 - 16 - left.w, xL - left.w / 2));
    const heads = [left, right];
    const headH = Math.max(...heads.map((hd) => hd.lines.length)) * LH;
    const plotTop = headTop + headH + (narrow ? 20 : 14);
    // Headroom over the highest value: on a phone the name of the top series sits above its value.
    const top = vMax * (narrow ? 1.16 : 1.08);
    const plotH = narrow ? Math.round(Math.min(250, Math.max(200, W * 0.62))) : 232;
    const plotBottom = plotTop + plotH;
    const yOf = (v) => plotBottom - (v / top) * plotH;
    const H = Math.ceil(plotBottom + 6);
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);

    // Layers, back to front.
    const gBand = el("g", { "aria-hidden": "true" }, svg);
    const gGrid = el("g", { "aria-hidden": "true" }, svg);
    const gLines = el("g", { "aria-hidden": "true" }, svg);
    const gDots = el("g", { "aria-hidden": "true" }, svg);
    const gText = el("g", { "aria-hidden": "true" }, svg);

    // Highlight of the column being read (hidden at rest).
    const bw = 40;
    const band = el("rect", { class: "pd-band", x: 0, y: plotTop - 8, width: bw, height: plotBottom - plotTop + 8, fill: COLORS.bandA, style: "display:none" }, gBand);

    // Column strips: the period tone on the left, the hatch of the new rule on the right.
    const strip = (x, fillTone, hatched) => {
      const a = { x: x - 5, y: plotTop - 8, width: 10, height: plotBottom - plotTop + 8 };
      el("rect", { ...a, fill: fillTone, "data-k": "strip" }, gGrid);
      if (hatched) el("rect", { ...a, fill: hatchPattern(svg), "data-k": "hatch" }, gGrid);
    };
    strip(xL, TONES[0], false);
    strip(xR, ruled ? TONES[1] : TONES[0], ruled);

    // Lines from the first column to the last (colour, width and dashes from the series classes), with a dot
    // at both ends: larger for the subject.
    const width = {};
    for (const s of SERIES) {
      const a = val(s.key, 0), b = val(s.key, n - 1);
      if (a == null || b == null) continue;
      const line = el("line", { class: s.lineCls, x1: xL, y1: yOf(a), x2: xR, y2: yOf(b), "data-series": s.key }, gLines);
      width[s.key] = parseFloat(getComputedStyle(line).strokeWidth) || 2;
    }
    const dotR = (s) => (s.hi ? (narrow ? 4 : 4.25) : s.st === SERIES_STYLE.muted ? 3 : 3.25);
    for (const s of SERIES) {
      for (const k of ends) {
        const v = val(s.key, k);
        if (v != null) el("circle", { class: s.st.mark, cx: xOf(k), cy: yOf(v), r: dotR(s), "data-series": s.key, "data-end": k ? "R" : "L" }, gDots);
      }
    }

    // Scale: a faint line every 2 points and the zero line. The labels sit inside the plot, just above
    // their line, by the left column or else by the right one, wherever no series line runs through them;
    // a label that would touch a line on both sides is left out (its grid line stays).
    const ticks = [0];
    for (let v = 2; v <= top; v += 2) ticks.push(v);
    const tickH = 12, tickW = (t) => tw(t, "k-tick");
    const segs = SERIES.map((s) => ({ a: val(s.key, 0), b: val(s.key, n - 1), hw: (width[s.key] || 2) / 2 + 1.5 }))
      .filter((q) => q.a != null && q.b != null);
    const lineYAt = (q, x) => yOf(q.a + ((q.b - q.a) * (x - xL)) / (xR - xL));
    const box = (v, side) => {
      const t = fmt.pct(v, 0), w = tickW(t), yy = Math.round(yOf(v)) + 0.5;
      const x0 = side === "L" ? xL + 9 : xR - 9 - w;
      return { v, t, yy, x0, x1: x0 + w, y0: yy - 4 - tickH + 1, y1: yy - 1, side };
    };
    const hits = (b) => segs.some((q) => {
      const ya = lineYAt(q, b.x0 - 2), yb = lineYAt(q, b.x1 + 2);
      return Math.max(ya, yb) + q.hw > b.y0 && Math.min(ya, yb) - q.hw < b.y1;
    });
    const placed = ["L", "R"].map((side) => {
      const boxes = ticks.map((v) => box(v, side));
      return { side, boxes, bad: boxes.filter(hits).length };
    }).sort((a, b) => a.bad - b.bad)[0];
    for (const b of placed.boxes) {
      el("line", { class: b.v === 0 ? "k-baseline" : "k-grid", x1: xL - 5, x2: xR + 5, y1: b.yy, y2: b.yy, "data-k": "grid" }, gGrid);
      if (hits(b)) continue;
      text(gGrid, b.t, { class: "k-tick", x: b.side === "L" ? b.x0 : b.x1, y: b.yy - 4, "text-anchor": b.side === "L" ? "start" : "end", "data-k": "tick" });
    }

    // End labels, kept apart.
    for (const side of ["L", "R"]) {
      const k = side === "L" ? 0 : n - 1;
      // The last line (the value) sits level with the dot: the centre of the block is above it.
      const lift = (l) => ((l.lines.length - 1) * LH) / 2;
      const list = endLabels[side].map((l) => ({ ...l, c: yOf(val(l.s.key, k)) - lift(l) }));
      spread(list, plotTop - (narrow ? 4 : 10), plotBottom - 2, 6);
      for (const l of list) {
        const top0 = l.c - (l.lines.length * LH) / 2;
        l.lines.forEach((line, j) => {
          const x = side === "L" ? xL - pad : xR + pad;
          const t = el("text", { x, y: top0 + j * LH + BL, "text-anchor": side === "L" ? "end" : "start", "data-k": "end", "data-side": side, "data-series": l.s.key }, gText);
          line.forEach((q, i) => {
            const sp = el("tspan", { class: q.cls || null, dx: i ? gap : null }, t);
            sp.textContent = q.t;
          });
        });
      }
    }

    // Reading line and headers.
    readLines.forEach((l, j) => text(gText, l, { class: "k-label", x: 0, y: readTop + j * LH + BL, "data-k": "reading" }));
    for (const hd of heads) {
      const x0 = hd.x0;
      hd.lines.forEach((l, j) => {
        const base = headTop + j * LH + BL;
        const lx = narrow ? x0 : x0 + (hd.w - l.w) / 2;
        if (l.swatch) {
          el("rect", { x: lx, y: base - 10, width: 14, height: 10, fill: TONES[1] }, gText);
          el("rect", { x: lx, y: base - 10, width: 14, height: 10, fill: hatchPattern(svg) }, gText);
          text(gText, l.t, { class: l.cls, x: lx + 20, y: base, "data-k": "rule" });
        } else {
          text(gText, l.t, { class: l.cls || null, x: lx, y: base, "data-k": "head", "data-col": hd.k });
        }
      });
    }

    // Readout: the latest period at rest; mouse, tap and arrows read the other column.
    const mark = (k, st) => {
      const on = st === "active";
      band.style.display = on ? "" : "none";
      band.setAttribute("x", xOf(k) - bw / 2);
      for (const t of gText.querySelectorAll('[data-k="head"]')) t.classList.toggle("is-on", on && +t.dataset.col === k);
    };
    const state = ro?.state();
    ro?.destroy();
    ro = chartReadout({
      svg, readout, x: xOf, points: ends, crosshair: false,
      plot: { left: 0, right: W, top: headTop, bottom: H }, hit: { left: 0, right: W, top: 0, bottom: H },
      label: T.chart_label, keysHelp: T.keys, hints: { fine: T.hint_fine, touch: T.hint_touch },
      render: reading, mark,
      state: state && ends.includes(state.current) ? state : undefined,
    });
    svg.dataset.mode = narrow ? "narrow" : "wide";
    svg.dataset.ticks = placed.side;
  };

  draw();
  ready(root);
  onResize(root, draw);
}
