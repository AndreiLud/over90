// Chapter 9, teste: did the list's rule work on the past? Three horizontal bars from zero on a 0 to 100
// scale: of every 100 credit groups each criterion flagged (jun/2019 to dez/2023), how many had a higher
// delinquency rate a year later. Each bar has its own draw in the same months (the share of all tracked
// groups that got worse in each month, weighted by the groups that criterion flagged that month), drawn as a
// short dashed mark across the bar; the first mark is labelled once ("sorteio nos mesmos meses: 53,0").
// Each criterion has its name and one muted line saying what it is, the value outside the bar end and its
// verdict in words beside the bar ("acima do sorteio" when the 90% interval of the difference to its draw is
// wholly above zero), with the difference in points under the verdict of a bar above its draw. The interval
// itself is in the table and in "Como ler". The red bar is the criterion the title talks about: the same
// rule as lead_key() in src/over90/screens/teste.py.
// Every number comes from facts.json; every word from S.teste.
import { S, fmt, fill, load, fontsReady, textWidth, el, chartReadout, NARROW, ready, onResize } from "../lib.js";

const T = S.teste;
const KEYS = ["leading", "rule", "baseline"];   // order on ties (as KEYS in teste.py)
const LH = 20;                                  // line height of the 14 px labels
const BL = 15;                                  // baseline of a 14 px label inside its line
const NAME_COL_MAX = 260;                       // the muted lines wrap at this width beside the bars
const SCALE_MAX = 620;                          // 0 to 100 on a wide screen
const SCALE_MIN_WIDE = 300;                     // below this, the names go above the bars
const BESIDE_ONE = 0.55;                        // on the phone, verdicts in one line if the scale keeps this share
const BESIDE_MIN = 0.45;                        // and in two lines down to this share of the width
const EDGE = 8;                                 // on the phone, texts end at least this far from the right edge
const MARK = 4;                                 // the draw mark reaches this far above and below its bar

const verdictOf = (d) => (!d || d.low == null || d.high == null ? null : d.low > 0 ? "above" : d.high < 0 ? "below" : "tie");
const per100 = (f) => fmt.num(f * 100);
const drawOf = (bt, k) => bt[`draw_${k}`] ?? bt.ci?.metrics?.[`draw_${k}`]?.estimate ?? null;

// Words glued to a number never break apart ("15 a 90 dias", "90 dias").
function chunks(text) {
  const w = text.split(" ");
  const num = (s) => /\d/.test(s ?? "");
  const out = [];
  w.forEach((t, i) => {
    if (out.length && (num(t) || num(w[i - 1]))) out[out.length - 1] += ` ${t}`; else out.push(t);
  });
  return out;
}
// Line wrapping by phrases: joins phrases while they fit; a phrase wider than the line breaks by words.
function wrapText(units, maxW, width) {
  const lines = [];
  let cur = "";
  const push = (u) => { const next = cur ? `${cur} ${u}` : u; if (!cur || width(next) <= maxW) cur = next; else { lines.push(cur); cur = u; } };
  for (const u of [].concat(units)) {
    if (width(u) <= maxW) push(u); else chunks(u).forEach(push);
  }
  if (cur) lines.push(cur);
  return lines;
}

/** The criterion the title talks about: the highest hit rate, if it beat its draw (and, for the leading
 *  signal, the list's rule too). null otherwise. Same rule as lead_key() in teste.py. */
function leadKey(bt) {
  const M = bt.ci.metrics;
  let top = null;
  for (const k of KEYS) if (bt[k]?.precision != null && (top == null || bt[k].precision > bt[top].precision)) top = k;
  if (top == null || verdictOf(M[`${top}_minus_draw`]) !== "above") return null;
  if (top === "leading" && bt.rule?.precision != null && verdictOf(M.leading_minus_rule) !== "above") return null;
  return top;
}

export async function render(chartEl) {
  const facts = await load("facts.json");
  await fontsReady();
  const readEl = chartEl.closest("figure").querySelector(`[data-readout-for="${chartEl.dataset.chart}"]`);

  /* ---------- data ---------- */
  const bt = facts.backtest.main;
  const M = bt.ci.metrics;
  const lead = leadKey(bt);
  const rows = KEYS.filter((k) => bt[k]?.precision != null && drawOf(bt, k) != null).map((k) => {
    const d = M[`${k}_minus_draw`];
    return { key: k, m: bt[k], v: bt[k].precision, draw: drawOf(bt, k), d, verdict: verdictOf(d), red: k === lead };
  }).sort((a, b) => b.v - a.v);
  if (!rows.length) { ready(chartEl); return; }
  const start = fmt.month(bt.start), end = fmt.month(bt.end);
  const R = T.reading;

  // The reading of one bar: hits per 100, its draw and the difference (the interval is in "Como ler").
  const reading = (key) => {
    const r = rows.find((q) => q.key === key);
    const out = [
      { key: r.red ? "var(--red)" : "var(--context)", box: true, label: R.worse, value: fill(R.per100, { value: per100(r.v) }) },
      { key: "var(--ink)", dash: true, label: R.draw, value: per100(r.draw) },
    ];
    if (r.d?.estimate != null) out.push({ label: R.diff, value: fmt.signedPoints(r.d.estimate * 100) });
    return { head: [T.names[r.key], r.verdict ? T.verdict[r.verdict] : ""], rows: out };
  };
  const pv = (k) => (bt[k]?.precision != null ? per100(bt[k].precision) : "");
  const dv = (k) => (drawOf(bt, k) != null ? per100(drawOf(bt, k)) : "");
  const label = fill(T.chart.label, { start, end, leading: pv("leading"), rule: pv("rule"), baseline: pv("baseline"),
    draw_leading: dv("leading"), draw_rule: dv("rule"), draw_baseline: dv("baseline") });

  /* ---------- chart ---------- */
  let ro = null;
  const draw = () => {
    const W = Math.round(chartEl.clientWidth);
    if (!W) return;
    const svg = el("svg", { class: "k-svg bt-svg", viewBox: `0 0 ${W} 100` });
    chartEl.replaceChildren(svg);                 // attached before measuring, so text is measured in the SVG
    const tw = (t, cls) => textWidth(t, { svg, cls });
    const tickHalf = tw(fmt.int(100), "k-tick") / 2;

    const Rw = rows.map((r) => {
      const nameCls = r.red ? "k-label-hi" : "bt-ink";
      const valCls = r.red ? "k-value" : "bt-ink";
      const valTxt = per100(r.v);
      const vTxt = r.verdict ? T.verdict[r.verdict] : "";
      const vCls = r.red ? "k-label-hi" : "k-label";
      const diffTxt = r.verdict === "above" && r.d?.estimate != null ? fmt.signedPoints(r.d.estimate * 100) : "";
      return { ...r, name: T.names[r.key], nameCls, valCls, valTxt, valW: tw(valTxt, valCls), vTxt, vCls, diffTxt };
    });

    // The verdict lines of a bar within maxW: the verdict (wrapped by words) and, for a bar above its draw,
    // the difference under it; at most maxLines lines in all. null when they do not fit.
    const verdictLines = (r, maxW, maxLines) => {
      if (!r.vTxt) return [];
      const lines = wrapText(r.vTxt, maxW, (s) => tw(s, r.vCls)).map((t) => ({ t, cls: r.vCls, k: "verdict" }));
      if (r.diffTxt) lines.push({ t: r.diffTxt, cls: "k-label", k: "diff" });
      return lines.length > Math.max(maxLines, r.diffTxt ? 2 : 1) || lines.some((l) => tw(l.t, l.cls) > maxW) ? null : lines;
    };

    // Horizontal placement: the value always outside the bar end; if the bar's own draw mark would cross the
    // value, the value moves past the mark. The verdicts sit in one column after the rightmost value and
    // mark ("below": under each bar). Returns null when something does not fit.
    const place = (mode, x0, Tw, maxLines = 1) => {
      const x = (v) => x0 + v * Tw, gap = mode === "wide" ? 24 : 14, right = mode === "wide" ? W : W - EDGE;
      if (x(1) + tickHalf > W) return null;
      const pos = Rw.map((r) => {
        const endX = x(r.v), xs = x(r.draw);
        let valX = endX + 8;
        if (valX - 6 <= xs && xs <= valX + r.valW + 6) valX = xs + 8;
        return { endX, xs, valX, valEnd: valX + r.valW };
      });
      if (pos.some((p) => p.valEnd > right)) return null;
      if (mode === "below") {
        const vl = Rw.map((r) => verdictLines(r, right, maxLines));
        return vl.every(Boolean) ? { mode, x, x0, pos, vl } : null;
      }
      let vX = Math.max(...pos.map((p) => p.valEnd)) + gap;
      const marks = Math.max(...pos.map((p) => p.xs));
      if (vX - 6 <= marks) vX = Math.max(vX, marks + gap);
      const vl = Rw.map((r) => verdictLines(r, right - vX, maxLines));
      if (!vl.every(Boolean)) return null;
      pos.forEach((p) => { p.vX = vX; });
      return { mode, x, x0, pos, vl };
    };

    // Wide: names in a left column, if the bars get at least SCALE_MIN_WIDE px for 0 to 100. Narrow: names
    // above the bars and the verdict beside them: in one line while the scale keeps BESIDE_ONE of the width,
    // else in two lines while it keeps BESIDE_MIN; else the verdict goes under the bar.
    let P = null;
    const defsAt = (maxW) => Rw.map((r) => wrapText(T.defs[r.key], maxW, (s) => tw(s, "k-label")));
    let defLines = defsAt(Math.min(W, NAME_COL_MAX));
    if (W >= NARROW) {
      const nameCol = Math.ceil(Math.max(...Rw.map((r, i) => Math.max(tw(r.name, r.nameCls), ...defLines[i].map((l) => tw(l, "k-label")))))) + 32;
      for (let t = Math.floor(Math.min(SCALE_MAX, W - nameCol - tickHalf - 2)); t >= SCALE_MIN_WIDE && !P; t -= 2) P = place("wide", nameCol, t);
    }
    if (!P) defLines = defsAt(W - EDGE);       // names above the bars: the muted lines take the whole width
    const t1 = Math.floor(Math.min(W - tickHalf - 2, W * 0.8));
    if (!P) for (let t = t1; t >= W * BESIDE_ONE && !P; t -= 2) P = place("beside", 0, t, 1);
    if (!P) for (let t = t1; t >= W * BESIDE_MIN && !P; t -= 2) P = place("beside", 0, t, 2);
    if (!P) for (let t = Math.floor(W - tickHalf - 2); t >= 80 && !P; t -= 2) P = place("below", 0, t, 2);
    if (!P) {
      const x = (v) => v * 80;
      P = { mode: "below", x, x0: 0, pos: Rw.map((r) => ({ endX: x(r.v), xs: x(r.draw), valX: x(r.v) + 8 })),
        vl: Rw.map((r) => [{ t: r.vTxt, cls: r.vCls, k: "verdict" }].filter((l) => l.t)) };
    }
    const { mode, x, x0 } = P;
    const wide = mode === "wide";

    // Vertical placement. The draw label sits right above the first bar's mark: over the bars on a wide
    // screen (with its second line), between the first bar's name and the bar on a narrow one.
    const barH = wide ? 28 : 24, rowGap = wide ? 24 : mode === "below" ? 24 : 16;
    let y = 0;
    const measureLines = wrapText(wide ? T.chart.measure : T.chart.measure_short, W, (s) => tw(s, "bt-ink"));
    const measureTop = y;
    y += measureLines.length * LH + 10;
    const DRAW = (wide ? [fill(T.chart.draw, { value: per100(Rw[0].draw) }), T.chart.draw_sub]
      : [fill(T.chart.draw, { value: per100(Rw[0].draw) })]);
    let drawTop = y;
    if (wide) y += DRAW.length * LH + 2 + MARK + 2;
    Rw.forEach((r, i) => {
      r.top = y;
      r.nameLines = [r.name, ...defLines[i]];
      r.vLines = P.vl[i];
      if (wide) {
        r.barY = y; r.textTop = y + (barH - LH) / 2; r.vTop = r.textTop;
        r.bottom = Math.max(r.barY + barH, r.textTop + r.nameLines.length * LH, r.vTop + r.vLines.length * LH);
      } else {
        r.textTop = y;
        let by = y + r.nameLines.length * LH + MARK + 2;
        if (i === 0) { drawTop = by; by += DRAW.length * LH + 6; }
        r.barY = by;
        if (mode === "beside") { r.vTop = r.barY + (barH - LH) / 2; r.bottom = Math.max(r.barY + barH + MARK, r.vTop + r.vLines.length * LH); }
        else { r.vTop = r.barY + barH + 6; r.bottom = r.vTop + r.vLines.length * LH; }
      }
      y = r.bottom + rowGap;
    });
    const axisY = Math.round(Rw.at(-1).bottom + 12) + 0.5;
    const H = Math.ceil(axisY + 22);
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);

    // Layers: selection band, zero and scale, bars, draw marks, texts
    const gBand = el("g", { "aria-hidden": "true" }, svg), gAxis = el("g", { "aria-hidden": "true" }, svg);
    const gBars = el("g", { "aria-hidden": "true" }, svg), gDraw = el("g", { "aria-hidden": "true" }, svg);
    const gText = el("g", { "aria-hidden": "true" }, svg);
    const text = (s, attrs) => { const t = el("text", attrs, gText); t.textContent = s; return t; };

    const bands = new Map();
    Rw.forEach((r) => {
      const pad = rowGap / 2 - 2;
      bands.set(r.key, el("rect", { class: "bt-band", x: -8, width: W + 16, y: r.top - pad, height: r.bottom - r.top + 2 * pad }, gBand));
    });

    // Scale from 0 to 100 at the bottom in a light line; a light zero line along the bars (names on the left)
    const x100 = x(1);
    el("line", { class: "bt-scale", x1: x0, x2: x100, y1: axisY, y2: axisY }, gAxis);
    for (const v of [0, 1]) el("line", { class: "bt-scale", x1: Math.round(x(v)) + 0.5, x2: Math.round(x(v)) + 0.5, y1: axisY, y2: axisY + 4 }, gAxis);
    if (wide) el("line", { class: "bt-scale", x1: x0 + 0.5, x2: x0 + 0.5, y1: Rw[0].barY - 6, y2: axisY }, gAxis);
    const t0 = el("text", { class: "k-tick", x: x0, y: axisY + 17, "text-anchor": wide ? "middle" : "start" }, gAxis);
    t0.textContent = fmt.int(0);
    const t100 = el("text", { class: "k-tick", x: x100, y: axisY + 17, "text-anchor": "middle" }, gAxis);
    t100.textContent = fmt.int(100);

    // Bars: square at zero, rounded at the end
    Rw.forEach((r) => {
      const w = Math.max(0, x(r.v) - x0), rad = Math.min(3, w / 2);
      el("path", { class: r.red ? "bt-bar bt-bar-hi" : "bt-bar", "data-row": r.key,
        d: `M${x0},${r.barY}h${w - rad}a${rad},${rad} 0 0 1 ${rad},${rad}v${barH - 2 * rad}a${rad},${rad} 0 0 1 ${-rad},${rad}h${-(w - rad)}z` }, gBars);
    });

    // Draw marks: one short dashed ink line across each bar, at that criterion's draw in the same months
    Rw.forEach((r) => {
      const xs = Math.round(x(r.draw)) + 0.5;
      el("line", { class: "bt-draw", "data-row": r.key, x1: xs, x2: xs, y1: r.barY - MARK, y2: r.barY + barH + MARK }, gDraw);
    });

    // Texts: the measure on top (left-aligned to the column), the draw label once above the first mark,
    // names, values, verdicts and the difference under the verdict of a bar above its draw
    measureLines.forEach((l, j) => text(l, { class: "bt-ink", x: 0, y: measureTop + j * LH + BL, "data-k": "measure" }));
    const dW = Math.max(...DRAW.map((l, j) => tw(l, j ? "k-label" : "k-label-hi")));
    const dRight = wide ? W : W - EDGE;
    const dX = Math.max(dW / 2, Math.min(x(Rw[0].draw), dRight - dW / 2));
    DRAW.forEach((l, j) => text(l, { class: j ? "k-label" : "k-label-hi", x: dX, y: drawTop + j * LH + BL, "text-anchor": "middle", "data-k": "draw" }));
    Rw.forEach((r, i) => {
      const p = P.pos[i];
      r.nameLines.forEach((l, j) => text(l, { class: j ? "k-label" : r.nameCls, x: 0, y: r.textTop + j * LH + BL, "data-k": j ? "def" : "name", "data-row": r.key }));
      text(r.valTxt, { class: r.valCls, x: p.valX, y: r.barY + barH / 2 + 5, "data-k": "value", "data-row": r.key });
      r.vLines.forEach((l, j) => text(l.t, { class: l.cls, x: mode === "below" ? 0 : p.vX, y: r.vTop + j * LH + BL, "data-k": l.k, "data-row": r.key }));
    });

    // Reading: the fixed line under the chart; the tip on desktop; up and down arrows change the bar.
    const nearest = (px, py) => {
      let best = Rw[0], bd = Infinity;
      for (const r of Rw) {
        const d = py < r.top ? r.top - py : py > r.bottom ? py - r.bottom : 0;
        if (d < bd) { bd = d; best = r; }
      }
      return best.key;
    };
    const state = ro?.state();
    ro?.destroy();
    ro = chartReadout({
      svg, readout: readEl,
      points: Rw.map((r) => r.key).reverse(),    // bottom to top: the up arrow goes up; the default is the top bar
      nearest, crosshair: false,
      plot: { left: 0, right: W, top: 0, bottom: H },
      label,
      keysHelp: T.chart.keys,
      hints: { fine: T.chart.hint_fine, touch: T.chart.hint_touch },
      render: reading,
      mark: (k, st) => bands.forEach((b, key) => b.classList.toggle("is-on", st === "active" && key === k)),
      state,
    });
    svg.dataset.mode = mode;
  };

  draw();
  ready(chartEl);
  onResize(chartEl, draw);
}
