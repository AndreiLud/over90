// Screen 1 (brasil): the whole series of the national rate with individuals and businesses, three lines of
// almost the same weight, each in its own colour and form (SERIES_STYLE in lib.js): Brasil red and solid (the
// series the title talks about, SERIES_STYLE.subject),
// individuals blue in long dashes, businesses ink in dots; the pre-pandemic average as a thin solid line
// lighter than any series; two labelled events on desktop, one on a phone, each a small ring on the red line.
// Under it, after a short heading that says it is there for comparison, one panel aligned in time with a %
// scale common to both series (zero and the top value labelled): the Selic target in steps (it changes at
// Copom meetings) and unemployment as a continuous line, both one step thinner than the main series, each
// with its colour, its end mark (a square, a dot) and its name at the end (the values are in the readout); then the
// years, right under that panel, and the period ruler. On a phone the main panel keeps its own year ticks, so
// the first window shows years even when the lower panel is under the fold. The event labels sit inside the
// main panel, over its empty top, when no line runs there (else in a lane over it). A switch under the chart
// smooths the lines with a 12-month average that never mixes months of the old and the new accounting rule.
// Every number comes from site/data; every word from S.brasil and S.common. Panel sizes are set in OPT.
import { S, fmt, fill, el, load, fontsReady, textWidth, mi, yearAxis, yGrid, periodRuler, periodNameAt,
  pointLabel, chartReadout, dataTable, SERIES_STYLE, NARROW, ready, onResize } from "../lib.js";

const OPT = {
  events: { wide: 2, narrow: 1 },     // labelled events on desktop and on a phone (the most important first)
  mainH: 154,                         // main panel on desktop
  phoneMain: 228,                     // lane and main panel together on a phone (the panel keeps this height
                                      // when the event labels sit inside it)
  macroH: { wide: 72, narrow: 56 },   // the lower panel
  headGap: { wide: 32, narrow: 24 },  // from the main panel's zero line (its years on a phone) to the heading's baseline
  headToPanel: 19,                    // from the heading's baseline to the lower panel's top line (8 px clear over its label)
  macroGap: { wide: 6, narrow: 8 },   // least room between the lower panel's two labels
};

// Events labelled on the line, most important first (ids of periods.json events, all marked highlight).
// The other highlighted events are read on a tap, in the readout line. When the labels cannot all be placed,
// the least important go, and the same ones go in both languages.
const LABELLED = ["reg_cmn4966_contabil", "auxilio_pagamentos_2020", "novo_desenrola_mp1355"];
const LH = 17;                // line height of the labels
const ASC = 11, DESC = 4;     // text box above and below the baseline at 14 px
const LANGS = ["pt", "en"];

// Lane modes, one row first (up to three lines a label), then two rows: [most lines of a label, rows].
const MODES = [[1, 1], [2, 1], [3, 1], [1, 2], [2, 2], [3, 2]];

/**
 * Event labels in a lane over the chart, each with a leader down to its ring. Each label has up to three
 * forms (one, two or three lines); the modes are tried one row first, and in each mode the placement with
 * the fewest lines, the fewest rows and the most labels on their natural side wins. A leader never crosses
 * another label, and labels in different rows never sit over each other (stacked, two labels read as one).
 * When nothing fits, the last (least important) label is dropped.
 * items: [{ x, forms: [{ lines: [text], w }] }] in priority order.
 * Returns { rowH, rows, placed: [{ item, form, row, a, b, anchor }] }.
 */
function laneLayout(items, W) {
  for (let k = items.length; k > 0; k--) {
    const set = items.slice(0, k);
    for (const [maxLines, rows] of MODES) {
      const per = maxLines * 2 * rows;
      let best = null;
      const combos = per ** set.length;
      for (let c = 0; c < combos; c++) {
        let code = c, score = 0, ok = true;
        const placed = set.map((item) => {
          const choice = code % per; code = Math.floor(code / per);
          const f = choice % maxLines, rest = Math.floor(choice / maxLines);
          const anchor = rest % 2 ? "end" : "start", row = Math.floor(rest / 2);
          const form = item.forms[Math.min(f, item.forms.length - 1)];
          const a = anchor === "start" ? item.x - 3 : item.x + 3 - form.w;
          return { item, form, f, row, a, b: a + form.w, anchor };
        });
        for (const p of placed) {
          if (p.a < 0 || p.b > W) ok = false;
          score += p.f * 3 + p.row * 10 + (p.anchor === (p.item.x < W / 2 ? "start" : "end") ? 0 : 1);
        }
        for (let i = 0; ok && i < placed.length; i++) for (let j = 0; ok && j < placed.length; j++) {
          if (i === j) continue;
          const p = placed[i], q = placed[j];
          if (i < j && !(p.b + (p.row === q.row ? 12 : 4) <= q.a || q.b + (p.row === q.row ? 12 : 4) <= p.a)) ok = false;
          // The leader of p runs down through every row under it.
          if (q.row > p.row && p.item.x >= q.a - 6 && p.item.x <= q.b + 6) ok = false;
        }
        if (ok && (!best || score < best.score)) best = { score, placed };
      }
      if (best) {
        const used = Math.max(...best.placed.map((p) => p.form.lines.length));
        return { rowH: used * LH, rows: 1 + Math.max(...best.placed.map((p) => p.row)), placed: best.placed };
      }
    }
  }
  return { rowH: LH, rows: 0, placed: [] };
}

export async function render(el0, d3) {
  const [hist, per, facts] = await Promise.all(["history.json", "periods.json", "facts.json"].map(load));
  await fontsReady();
  const B = S.brasil;
  const ST = SERIES_STYLE;
  const figure = el0.closest("figure");
  const readout = figure.querySelector('[data-readout-for="long"]');
  const toggle = figure.querySelector('[data-ma="long"]');
  const tableBox = el0.closest("section").querySelector('[data-table-for="long"]');

  /* ---------- data ---------- */
  const months = hist.national.Total.map((r) => mi(r[0]));
  const i0 = months[0], i1 = months.at(-1), n = months.length;
  const brk = mi(facts.accounting_change.month);
  const raw = Object.fromEntries(["Total", "PF", "PJ"].map((g) => [g, hist.national[g].map((r) => r[1])]));
  // 12-month average inside each accounting regime: a window that crosses the rule month has no value.
  const average = (vals) => vals.map((_, j) => {
    if (j < 11 || (months[j] >= brk && months[j - 11] < brk)) return null;
    const win = vals.slice(j - 11, j + 1);
    return win.some((v) => v == null) ? null : d3.mean(win);
  });
  const smooth = Object.fromEntries(Object.entries(raw).map(([g, v]) => [g, average(v)]));
  const SERIES = [
    { key: "PF", name: S.common.pf, st: ST.pf },
    { key: "Total", name: S.common.series_total, hi: true, st: ST.subject },
    { key: "PJ", name: S.common.pj, st: ST.pj },
  ];
  const macroOf = (list) => new Map(list.map(([k, v]) => [mi(k), v]));
  const selic = macroOf(hist.macro.selic), unemp = macroOf(hist.macro.unemployment);
  // The lower panel: both series on one % scale (both are rates), so they can be compared directly.
  const MACRO = [
    { key: "selic", map: selic, name: B.selic, st: ST.selic, text: (v) => fmt.selic(v) },
    { key: "unemployment", map: unemp, name: B.unemployment, st: ST.unemp, text: (v) => fmt.pct(v) },
  ];
  const base = facts.periods.list.find((p) => p.id === "pre_pandemic") || facts.periods.list[0];
  const events = per.events
    .map((e) => ({ ...e, i: mi(e.start_date.slice(0, 7)), name: S.lang === "pt" ? e.label_pt : e.label_en,
      names: { pt: e.label_pt, en: e.label_en } }))
    .filter((e) => e.highlight && e.i >= i0 && e.i <= i1);
  const labelled = LABELLED.map((id) => events.find((e) => e.event_id === id)).filter(Boolean);
  const eventsAt = (i) => events.filter((e) => e.i === i);
  // First month of the smoothed lines after the rule (the average starts again 11 months after it).
  const restart = months.find((i) => i >= brk && smooth.Total[i - i0] != null);

  let smoothOn = false;
  const shown = (g) => (smoothOn ? smooth[g] : raw[g]);
  const valueAt = (g, i) => { const j = i - i0; return shown(g)[j] ?? raw[g][j]; };

  /* ---------- readout: the month's values, each key in its line's colour and form ---------- */
  const reading = (i) => {
    const j = i - i0;
    const t = raw.Total[j];
    // The 12-month change; from jan to dec of the rule's first year it compares the old rule with the new one.
    const note = smoothOn
      ? (smooth.Total[j] != null ? `${S.common.ma_head}: ${fmt.pct(smooth.Total[j])}` : null)
      : (j >= 12 ? fmt.moveYear(i, t - raw.Total[j - 12], { span: B.in_12 }) : null);
    const rows = [
      { ...ST.subject.row, label: S.common.series_total, value: fmt.pct(t), note },
      { ...ST.pf.row, label: S.common.pf, value: fmt.pct(raw.PF[j]) },
      { ...ST.pj.row, label: S.common.pj, value: fmt.pct(raw.PJ[j]) },
    ];
    for (const m of MACRO) if (m.map.has(i)) rows.push({ ...m.st.row, label: m.name, value: m.text(m.map.get(i)) });
    const ev = eventsAt(i);
    return {
      head: [fmt.month(i), periodNameAt(per, i)],
      rows,
      foot: ev.length ? fill(B.event_foot, { events: ev.map((e) => e.name).join("; ") }) : null,
    };
  };

  /* ---------- table (once) ---------- */
  if (tableBox && !tableBox.firstChild) {
    const table = dataTable({
      bare: true,
      // Six columns; on a narrow phone the box scrolls and lib.js adds the "swipe for more" cue.
      cols: ["month", "total", "pf", "pj", "selic", "unemployment"].map((k, j) => ({ label: B.table_cols[k], num: j > 0 })),
      rows: [...months].reverse().map((i) => {
        const j = i - i0;
        return [fmt.month(i), fmt.num(raw.Total[j]), fmt.num(raw.PF[j]), fmt.num(raw.PJ[j]),
          selic.has(i) ? fmt.num(selic.get(i), 2) : "", unemp.has(i) ? fmt.num(unemp.get(i)) : ""];
      }),
    });
    tableBox.replaceChildren(table);
  }

  /* ---------- chart ---------- */
  let ro = null;
  const draw = () => {
    const W = Math.round(el0.clientWidth);
    if (!W) return;
    const narrow = W < NARROW;
    const pick = (o) => (narrow ? o.narrow : o.wide);
    const svg = d3.create("svg").attr("class", "k-svg k-time").attr("viewBox", `0 0 ${W} 600`);
    el0.replaceChildren(svg.node());
    const sv = svg.node();
    const bold = (cls) => /k-label-hi|k-value/.test(cls);
    const tw = (t, cls, size = 14) => textWidth(t, { svg: sv, cls, size, weight: bold(cls) ? 600 : 400 });
    const boxes = [];                                  // text already placed: [x0, y0, x1, y1]
    const leaders = [];                                // event leaders: [x0, y0, x1, y1]
    const clear = (r, list, dx = 4, dy = 2) => list.every((b) => r[2] + dx <= b[0] || r[0] >= b[2] + dx || r[3] + dy <= b[1] || r[1] >= b[3] + dy);
    const free = (r) => clear(r, boxes) && clear(r, leaders, 3, 0);
    // Best split of a label into 2 or 3 lines (the widest line as short as possible).
    const splits = (text, parts, cls) => {
      const words = text.split(" ");
      if (words.length < parts) return null;
      let best = null, bw = Infinity;
      const cut = (from, left) => (left === 1 ? [[words.slice(from).join(" ")]]
        : Array.from({ length: words.length - from - left + 1 }, (_, k) => k + from + 1)
          .flatMap((to) => cut(to, left - 1).map((rest) => [words.slice(from, to).join(" "), ...rest])));
      for (const ls of cut(0, parts)) {
        const w = Math.max(...ls.map((t) => tw(t, cls)));
        if (w < bw) { bw = w; best = ls; }
      }
      return best;
    };

    /* -- the last values and their labels decide the right margin -- */
    // Names in their series colour (Brasil in ink, bold: red text would be too light on paper), values in ink.
    const ends = SERIES.map((s) => ({ ...s, v: valueAt(s.key, i1) }))
      .map((s) => ({ ...s, lines: [{ text: s.name, cls: s.st.name }, { text: fmt.pct(s.v), cls: s.hi ? "k-value" : "k-label" }] }))
      .map((s) => ({ ...s, w: Math.max(...s.lines.map((l) => tw(l.text, l.cls))) }));
    const top = ends.reduce((a, b) => (b.v > a.v ? b : a));
    // The lower panel's end labels: the name only, in one line and in its colour, at every size. No main
    // label has that form (they always add the value), and no value there can be read as one of the main
    // panel's (unemployment and Brasil may end on the same figure). The readout gives both values.
    const macroEnds = MACRO.filter((m) => m.map.has(i1))
      .map((m) => ({ ...m, lines: [{ text: m.name, cls: m.st.name }], w: tw(m.name, m.st.name) }));
    // Desktop: every label beside its point. Phone: when the top line has the widest label, it goes above its
    // point, so the margin only has to fit the others.
    const others = ends.filter((s) => s !== top);
    const topAbove = narrow && top.w > Math.max(...others.map((s) => s.w), ...macroEnds.map((m) => m.w));
    const mainW = Math.max(...(topAbove ? others : ends).map((s) => s.w));
    const besideW = Math.max(mainW, ...macroEnds.map((m) => m.w));
    const gapR = 10;
    const R = W - Math.ceil(besideW) - gapR - 2;
    const Lm = Math.ceil(Math.max(tw(fmt.pct(10, 0), "k-tick", 12), tw(fmt.pct(15, 0), "k-tick", 12))) + 8;
    const x = d3.scaleLinear().domain([i0 - 0.5, i1 + 0.5]).range([Lm, R]);
    const xEnd = x(i1);

    /* -- event lane over the chart: the same events in both languages -- */
    const maxEvents = pick(OPT.events);
    const formsOf = (text) => [[text], splits(text, 2, "k-event"), splits(text, 3, "k-event")].filter(Boolean)
      .map((lines) => ({ lines, w: Math.max(...lines.map((t) => tw(t, "k-event"))) }));
    const itemsIn = (lang) => labelled.slice(0, maxEvents).map((e) => ({ e, x: x(e.i), forms: formsOf(e.names[lang]) }));
    const keep = Math.min(...LANGS.map((lang) => laneLayout(itemsIn(lang), W).placed.length));
    const lane = laneLayout(itemsIn(S.lang).slice(0, keep), W);
    const laneH = lane.rows ? lane.rows * lane.rowH + 8 : 0;
    let laneTop = 0;                                   // inside the main panel, the labels may start lower
    const lineY = (p) => laneTop + 14 + p.row * lane.rowH;   // baseline of a label's first line
    const laneBox = (p) => [p.a, lineY(p) - ASC, p.b, lineY(p) + (p.form.lines.length - 1) * LH + DESC];
    const leaderX = lane.placed.map((p) => p.item.x);

    // Phone: the top line's label above its point, right-aligned 2 px inside the chart (the glyphs and their
    // paper halo run a little past the text box); when a leader would run through it, the name takes two
    // lines (narrower), or the label moves left of the leader.
    let topLabel = null;
    if (topAbove) {
      const value = top.lines[1];
      const two = splits(top.name, 2, top.lines[0].cls);
      const forms = [top.lines, two && [...two.map((t) => ({ text: t, cls: top.lines[0].cls })), value]].filter(Boolean)
        .map((lines) => ({ lines, w: Math.max(...lines.map((l) => tw(l.text, l.cls))) }));
      const clearOf = (a, b) => leaderX.every((lx) => lx < a - 4 || lx > b + 4);
      const RIGHT = W - 2;
      topLabel = forms.map((f) => ({ ...f, right: RIGHT })).find((f) => clearOf(RIGHT - f.w, RIGHT));
      if (!topLabel) {
        const lx = Math.min(...leaderX.filter((v) => v > W - forms[0].w - 4));
        topLabel = { ...forms[0], right: lx - 6 };
      }
    }

    /* -- vertical layout -- */
    // On a phone the main panel has a fixed height (lane included), so the title and the main panel fit one
    // window in both languages.
    const PH = narrow ? Math.max(160, OPT.phoneMain - laneH - 6) : OPT.mainH;
    // y: from zero, with room above the top line for its label on the phone.
    const vmax = d3.max(SERIES, (s) => d3.max(raw[s.key]));
    let yMax = Math.ceil(vmax * 1.04);
    if (topLabel) while ((yMax - top.v) * PH / yMax < topLabel.lines.length * LH + 6) yMax += 1;
    const yFrom = (pt) => d3.scaleLinear().domain([0, yMax]).range([pt + PH, pt]);
    // The event labels go inside the main panel, over its empty top, when no line (monthly or smoothed) runs
    // under any of them there, no grid line runs through them and they clear the phone's top label; they may
    // start a little lower to clear the top grid line. Else they keep their lane over the panel.
    const inPT = yMax % 2 ? 6 : 10;                    // a grid line at the very top needs room for its label
    const yIn = yFrom(inPT);
    const gridYs = d3.range(0, yMax + 0.01, 2).map((v) => Math.round(yIn(v)) + 0.5);
    const fitsAt = (top0) => {
      laneTop = top0;
      return lane.placed.every((p) => {
        const [, b0, , b1] = laneBox(p);
        if (topLabel && p.b + 6 >= topLabel.right - topLabel.w) return false;
        if (gridYs.some((gy) => gy >= b0 - 3 && gy <= b1 + 3)) return false;
        return months.every((i, j) => x(i) < p.a - 4 || x(i) > p.b + 4
          || SERIES.every((s) => [raw[s.key][j], smooth[s.key][j]].every((v) => v == null || yIn(v) > b1 + 4)));
      });
    };
    const inside = lane.placed.length > 0 && [0, 2, 4, 6, 8, 10, 12, 14, 16].some(fitsAt);
    if (!inside) laneTop = 0;
    for (const p of lane.placed) boxes.push(laneBox(p));
    const PT = inside ? inPT : laneH + 6;
    const PB = PT + PH;
    const y = yFrom(PT);
    const mainYears = narrow;                          // phone: years under the main panel too
    const G = PB + (mainYears ? 22 : 0);

    // The lower panel's heading, in one line: the full form when it fits, else the shorter one.
    const headBase = G + pick(OPT.headGap);
    const headForms = [B.macro_title, B.macro_title_short].filter(Boolean);
    const headW = (t) => tw(t, "k-chart-head");
    const headText = headForms.find((t) => headW(t) <= W) || headForms.reduce((a, b) => (headW(b) < headW(a) ? b : a));
    const MT = headBase + OPT.headToPanel;
    const MH = pick(OPT.macroH);
    const MB = MT + MH;
    // One % scale for both, from zero to the first multiple of 5 at or over the highest value of either.
    const mMax = d3.max(MACRO, (m) => d3.max(months, (i) => m.map.get(i) ?? 0));
    const mTop = Math.max(5, Math.ceil(mMax / 5) * 5);
    const ym = d3.scaleLinear().domain([0, mTop]).range([MB, MT]);

    yGrid(sv, y, { left: Lm, right: R, values: d3.range(0, yMax + 0.01, 2) });
    yGrid(sv, ym, { left: Lm, right: R, values: [0, mTop] }).dataset.panel = "macro";
    {
      const [lead, ...rest] = headText.split(": ");
      const t = el("text", { class: "k-chart-head k-halo", x: 0, y: headBase, "data-k": "strip-title" }, sv);
      if (rest.length) {
        el("tspan", { class: "k-chart-head-lead" }, t).textContent = `${lead}: `;
        el("tspan", {}, t).textContent = rest.join(": ");
      } else t.textContent = headText;
      boxes.push([0, headBase - ASC, headW(headText), headBase + DESC]);
    }
    if (mainYears) yearAxis(sv, x, { top: PB, first: i0, last: i1 });
    const ax = yearAxis(sv, x, { top: MB, first: i0, last: i1 });
    const ruler = periodRuler(sv, x, { top: MB + ax.height + 4, periods: per, accountingMonth: brk, first: i0, last: i1, narrow });
    const H = Math.ceil(ruler.bottom + 4);
    svg.attr("viewBox", `0 0 ${W} ${H}`);
    sv.dataset.mainBottom = G;                         // bottom of the main panel with its years (tests, probes)
    sv.querySelectorAll(".k-years text, .k-ruler text, .k-ygrid text").forEach((t) => {
      const b = t.getBBox(); boxes.push([b.x, b.y, b.x + b.width, b.y + b.height]);
    });
    // Leaders: from under their label down to the top of their ring on the red line.
    const ringR = narrow ? 3.25 : 3.5;
    const leaderOf = (p) => {
      const yTop = lineY(p) + (p.form.lines.length - 1) * LH + 5;
      return [p.item.x - 1, yTop, p.item.x + 1, y(valueAt("Total", p.item.e.i)) - ringR - 1.5];
    };
    for (const p of lane.placed) leaders.push(leaderOf(p));

    /* -- pre-pandemic average: a thin solid line lighter than any series, and its key over zero -- */
    const yRef = Math.round(y(base.total)) + 0.5;
    el("line", { class: ST.ref.line, x1: Lm, x2: R, y1: yRef, y2: yRef, "data-k": "ref-line" }, sv);
    const refText = fill(B.ref, { rate: fmt.pct(base.total) });
    const keyY = PB - 10;
    el("line", { class: ST.ref.line, x1: Lm + 6, x2: Lm + 26, y1: keyY - 4.5, y2: keyY - 4.5 }, sv);
    pointLabel(sv, { x: Lm + 32, y: keyY, anchor: "start", lines: [{ text: refText, cls: "k-label" }] }).dataset.k = "ref";
    boxes.push([Lm + 6, keyY - ASC, Lm + 32 + tw(refText, "k-label"), keyY + DESC]);

    /* -- the lower panel: the Selic in steps and unemployment, on the same scale, no fill -- */
    // Its lines are one step thinner than the main series (styles/screens/brasil.css), and its end and focus
    // marks differ in shape too: a small square for the Selic, a dot for unemployment, so the two lines part
    // without colour (in grey they have almost the same tone).
    const MARK = narrow ? 2.5 : 2.75;
    const moveMark = (node, cx, cy) => {
      if (node.tagName === "rect") { node.setAttribute("x", cx - MARK); node.setAttribute("y", cy - MARK); }
      else { node.setAttribute("cx", cx); node.setAttribute("cy", cy); }
    };
    const macroMark = (m, cx, cy, attrs = {}) => {
      const node = m.st.step
        ? el("rect", { class: m.st.mark, width: 2 * MARK, height: 2 * MARK, ...attrs }, sv)
        : el("circle", { class: m.st.mark, r: MARK, ...attrs }, sv);
      moveMark(node, cx, cy);
      return node;
    };
    for (const m of MACRO) {
      const line = d3.line().curve(m.st.step ? d3.curveStepAfter : d3.curveLinear).defined((i) => m.map.has(i))
        .x((i) => x(i)).y((i) => ym(m.map.get(i)));
      svg.append("path").attr("class", m.st.line).attr("data-series", m.key).attr("d", line(months));
    }

    /* -- lines -- */
    const pts = (vals) => months.map((i, j) => (vals[j] == null ? null : [x(i), y(vals[j])]));
    const line = d3.line().defined((d) => d != null).x((d) => d[0]).y((d) => d[1]);
    const polys = [];
    if (smoothOn) {
      for (const s of SERIES) {
        svg.append("path").attr("class", "k-raw").attr("data-series", `${s.key}-raw`).attr("d", line(pts(raw[s.key])));
        polys.push(pts(raw[s.key]));
      }
    }
    for (const s of [...SERIES].sort((a, b) => (a.hi ? 1 : 0) - (b.hi ? 1 : 0))) {
      const p = pts(shown(s.key));
      polys.push(p);
      svg.append("path").attr("class", s.st.line).attr("data-series", s.key).attr("d", line(p));
    }
    for (const m of macroEnds) macroMark(m, xEnd, ym(m.map.get(i1))).dataset.k = `mark-${m.key}`;

    const hitsLine = (r, list) => list.some((poly) => {
      for (let k = 1; k < poly.length; k++) {
        const a = poly[k - 1], b = poly[k];
        if (!a || !b || b[0] < r[0] - 2 || a[0] > r[2] + 2) continue;
        const xa = Math.max(a[0], r[0] - 2), xb = Math.min(b[0], r[2] + 2);
        const at = (xx) => (b[0] === a[0] ? a[1] : a[1] + ((b[1] - a[1]) * (xx - a[0])) / (b[0] - a[0]));
        const lo = Math.min(at(xa), at(xb)), hi = Math.max(at(xa), at(xb));
        if (hi >= r[1] - 3 && lo <= r[3] + 3) return true;
      }
      return false;
    });

    /* -- end labels -- */
    const boxOf = (xx, yLast, lines, anchor, w) => {
      const x0 = anchor === "end" ? xx - w : anchor === "middle" ? xx - w / 2 : xx;
      return [x0, yLast - (lines.length - 1) * LH - ASC, x0 + w, yLast + DESC];
    };
    // The first free candidate; if none is free, the one that covers the least (text and leaders first,
    // then lines). With a limit, null when even the best one costs more (0: nothing touched; 1: a line only).
    const place = (item, cands, list, limit = Infinity) => {
      const cost = (cc) => {
        const r = boxOf(cc.x, cc.y, item.lines, cc.anchor, item.w);
        if (r[0] < 0 || r[2] > W + 0.5 || r[1] < 0 || r[3] > H) return 1000;
        return (free(r) ? 0 : 100) + (hitsLine(r, list) ? 1 : 0);
      };
      let c = cands[0], best = Infinity;
      for (const cc of cands) { const k = cost(cc); if (k < best) { best = k; c = cc; } if (!k) break; }
      if (best > limit) return null;
      boxes.push(boxOf(c.x, c.y, item.lines, c.anchor, item.w));
      return pointLabel(sv, { x: c.x, y: c.y, anchor: c.anchor, lines: item.lines, lineHeight: LH });
    };
    const heightOf = (item) => (item.lines.length - 1) * LH + ASC + DESC;
    // Labels beside the last points, in the order of the points, pushed apart so none comes nearer the next
    // than gap, and kept between lo and hi.
    const besideAll = (list, lo, hi, gap = 3) => {
      list.sort((a, b) => a.py - b.py);
      let prev = -Infinity;
      for (const it of list) { it.top = Math.max(it.py - heightOf(it.item) / 2, prev + gap); prev = it.top + heightOf(it.item); }
      let limit = hi;
      for (let k = list.length - 1; k >= 0; k--) { const it = list[k]; it.top = Math.min(it.top, limit - heightOf(it.item)); limit = it.top - gap; }
      let floor = lo;
      for (const it of list) { it.top = Math.max(it.top, floor); floor = it.top + heightOf(it.item) + gap; }
      for (const it of list) {
        const yLast = it.top + ASC + (it.item.lines.length - 1) * LH;
        boxes.push(boxOf(xEnd + gapR, yLast, it.item.lines, "start", it.item.w));
        pointLabel(sv, { x: xEnd + gapR, y: yLast, anchor: "start", lines: it.item.lines, lineHeight: LH }).dataset.k = it.k;
      }
    };
    const besideMain = [];
    let lo = PT - 4;
    for (const s of ends) {
      const py = y(s.v);
      el("circle", { class: s.st.mark, cx: xEnd, cy: py, r: s.hi ? (narrow ? 4 : 4.25) : 3.25 }, sv);
      if (topLabel && s === top) {
        // Phone: the top line's label sits above its point, clear of the line's highest value under the
        // label (the raw line too, when smoothed) and of the event leaders.
        const item = { lines: topLabel.lines, w: topLabel.w };
        const under = months.filter((i) => x(i) >= topLabel.right - item.w - 4);
        const pyA = Math.min(py, ...under.map((i) => y(Math.max(raw[s.key][i - i0], shown(s.key)[i - i0] ?? 0))));
        place(item, [9, 15, 21].map((d) => ({ x: topLabel.right, y: pyA - d, anchor: "end" })), polys).dataset.k = `end-${s.key}`;
        lo = Math.max(lo, boxes.at(-1)[3] + 3);
      } else besideMain.push({ item: s, py, k: `end-${s.key}` });
    }
    besideAll(besideMain, lo, G - 8);
    if (smoothOn) {
      // One note by the end labels: their values are averages. Over them, right-aligned; when a leader runs
      // there (phones), in two lines in the margin, over the top end label or under the lowest one.
      const ys0 = [...sv.querySelectorAll("[data-k^='end-']")].map((t) => t.getBBox());
      const yTop = Math.min(...ys0.map((b) => b.y)), yLow = Math.max(...ys0.map((b) => b.y + b.height));
      const one = { lines: [{ text: S.common.ma_label, cls: "k-label" }] };
      one.w = tw(S.common.ma_label, "k-label");
      const halves = splits(S.common.ma_label, 2, "k-label");
      const two = halves && { lines: halves.map((t) => ({ text: t, cls: "k-label" })) };
      if (two) two.w = Math.max(...two.lines.map((l) => tw(l.text, l.cls)));
      const xx = Math.min(W, xEnd + gapR + one.w);
      const twoCands = [{ x: xEnd + gapR, y: yTop - 6, anchor: "start" },
        ...[0, 6, 12, 18, 24].map((d) => ({ x: xEnd + gapR, y: yLow + 3 + d + ASC + LH, anchor: "start" }))];
      const t = place(one, [{ x: xx, y: yTop - 6, anchor: "end" }], polys, 1)
        || (two && place(two, twoCands, polys, 1))
        || place(one, [{ x: xx, y: yTop - 6, anchor: "end" }], polys);
      t.dataset.k = "ma-note";
    }
    // The lower panel's labels beside their last points, apart from each other; they stay under the heading
    // when the heading reaches the margin, else they may rise a little over the panel; on a phone they may go
    // down beside the years (nothing else is drawn right of the plot there).
    const headClear = headW(headText) + 6 <= xEnd + gapR;
    const loM = headClear ? MT - 14 : headBase + DESC + 4;
    const hiM = narrow ? MB + 30 : MB + 8;
    besideAll(macroEnds.map((m) => ({ item: m, py: ym(m.map.get(i1)), k: `end-${m.key}` })), loM, hiM, pick(OPT.macroGap));

    /* -- events: a ring on the red line and a hairline up to the label -- */
    lane.placed.forEach((p, k) => {
      const e = p.item.e;
      const [, ly0, , ly1] = leaders[k];
      el("line", { class: "k-event-leader k-leader", x1: p.item.x, x2: p.item.x, y1: ly0, y2: ly1, "data-event": e.event_id }, sv);
      const lines = p.form.lines.map((text) => ({ text, cls: "k-event" }));
      const t = pointLabel(sv, { x: p.anchor === "start" ? p.a : p.b, y: lineY(p) + (lines.length - 1) * LH, anchor: p.anchor, lines, lineHeight: LH });
      t.dataset.k = "event";
      t.dataset.event = e.event_id;
      el("circle", { class: "k-event-ring k-event-dot", cx: p.item.x, cy: y(valueAt("Total", e.i)), r: ringR, "data-event": e.event_id }, sv);
    });

    /* -- smoothed: why the averages stop for a year at the rule, by the gap -- */
    if (smoothOn && restart != null && restart > brk) {
      const gx = (x(brk) + x(restart)) / 2;
      const text = fill(B.ma_gap, { restart: fmt.month(restart) });
      const halves = splits(text, 2, "k-tick") || [text];
      const item = { lines: halves.map((t) => ({ text: t, cls: "k-tick" })) };
      item.w = Math.max(...item.lines.map((l) => tw(l.text, l.cls, 12)));
      const yLowest = Math.max(...SERIES.flatMap((s) => raw[s.key].slice(brk - i0, restart - i0 + 1).map((v) => y(v))));
      const cands = [];
      for (const dy of [14, 24, 34]) for (const dx of [0, -0.25, 0.25, -0.5]) {
        cands.push({ x: gx + dx * item.w, y: yLowest + dy + LH, anchor: "middle" });
      }
      const t = place(item, cands, polys, 0);
      if (t) t.dataset.k = "ma-gap";
    }

    /* -- peak of the red line, when it is not the last month -- */
    const tot = shown("Total");
    const pk = d3.maxIndex(tot);
    if (pk >= 0 && pk < n - 1 && tot[pk] > tot[n - 1]) {
      const px = x(months[pk]), py = y(tot[pk]);
      const item = { lines: [{ text: `${S.common.peak} ${fmt.pct(tot[pk])}`, cls: "k-label" }, { text: fmt.month(months[pk]), cls: "k-label" }] };
      item.w = Math.max(...item.lines.map((l) => tw(l.text, l.cls)));
      el("circle", { class: ST.subject.mark, cx: px, cy: py, r: 3.5 }, sv);
      const mid = py - heightOf(item) / 2 + ASC + LH;
      place(item, [
        { x: px, y: py - 9, anchor: "middle" }, { x: px, y: py - 15, anchor: "middle" },
        { x: px - 8, y: mid, anchor: "end" }, { x: px + 8, y: mid, anchor: "start" },
        { x: px - 8, y: py - 9, anchor: "end" }, { x: px + 8, y: py - 9, anchor: "start" },
        { x: px, y: py + 9 + ASC + LH, anchor: "middle" },
      ], polys).dataset.k = "peak";
    }

    /* -- the reading: crosshair, focus dots (every line, in its colour), tip, keyboard -- */
    const focus = SERIES.map((s) => el("circle", { class: s.st.mark, r: s.hi ? 5 : 3.5, style: "display:none" }, sv));
    const focusM = MACRO.map((m) => macroMark(m, 0, 0, { style: "display:none" }));
    const state = ro?.state();
    ro?.destroy();
    ro = chartReadout({
      svg: sv, readout, x, points: months,
      plot: { left: Lm, right: R, top: PT, bottom: MB },
      hit: { left: Lm, right: Math.min(W, R + gapR), top: 0, bottom: MB },
      // Near an event ring, the tap or the mouse picks its month.
      nearest: (px, py) => {
        const ev = events.find((e) => Math.hypot(x(e.i) - px, y(valueAt("Total", e.i)) - py) <= 14);
        if (ev) return ev.i;
        return months[Math.max(0, Math.min(n - 1, Math.round(x.invert(px)) - i0))];
      },
      label: fill(B.chart_label, { start: fmt.month(i0), end: fmt.month(i1) }),
      render: reading,
      mark: (i, st) => {
        SERIES.forEach((s, k) => {
          focus[k].setAttribute("cx", x(i));
          focus[k].setAttribute("cy", y(valueAt(s.key, i)));
          focus[k].style.display = st === "active" ? "" : "none";
        });
        MACRO.forEach((m, k) => {
          const has = m.map.has(i);
          if (has) moveMark(focusM[k], x(i), ym(m.map.get(i)));
          focusM[k].style.display = st === "active" && has ? "" : "none";
        });
      },
      state,
    });
    // Labels stay over the crosshair, so it never crosses text.
    sv.querySelectorAll("[data-k='event'], [data-k^='end-'], [data-k='ref'], [data-k='ma-note'], [data-k='ma-gap'], [data-k='peak'], [data-k='strip-title']").forEach((t) => sv.append(t));
    sv.dataset.smooth = smoothOn ? "1" : "0";
  };

  smoothOn = !!toggle?.checked;
  toggle?.addEventListener("change", () => { smoothOn = toggle.checked; draw(); });
  draw();
  ready(el0);
  onResize(el0, draw);
}
