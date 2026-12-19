// Screen 6 (estado): the chosen state in red against Brazil in grey, month by month over the whole window,
// with the state's own average before the pandemic (a thin solid line lighter than both, its key in the empty
// band over zero), the same month a year earlier (hollow circle, labelled), the last values beside the line
// ends, the years and the period ruler with the hatch of the new accounting rule. Lines, dots and readout keys
// take the site's series styles (SERIES_STYLE in lib.js, drawn by styles/base.css): the state is the series
// the title talks about (red, solid, the thick line), Brazil the muted one (secondary ink, thin, solid), the
// average the reference level. A switch under the chart smooths both lines with a 12-month average that never
// mixes months of the old and the new rule. Every number comes from site/data; every word from S.estado and
// S.common. The title, the support (with its glossary link), the paragraph of
// "Como ler" on the year-ago circle and the choice of the shared note on the accounting rule are written per
// state by src/over90/screens/estado.py (the JSON in [data-estado-data]); this module only swaps them.
//
// Hook with the map of chapter 5 (site/js/charts/map.js): a tap on a state sets location.hash to
// "#estado?uf=XX" and dispatches a CustomEvent "over90:state" on document with detail { uf }. Both are
// read here: the hash on load and on hashchange, the event whenever it fires. A pick in the list writes
// the same hash (replaceState), so a reload or a shared link opens the same state.
import { S, fmt, fill, el, load, fontsReady, textWidth, mi, yearAxis, yGrid, periodRuler, periodNameAt,
  pointLabel, chartReadout, dataTable, SERIES_STYLE, NARROW, ready, onResize } from "../lib.js";

const E = S.estado;
// The chosen state is what the title talks about: the red style. Brazil is the muted line; the average the
// reference level.
const ST = { state: SERIES_STYLE.subject, br: SERIES_STYLE.muted, ref: SERIES_STYLE.ref };
const LH = 17;                 // line height of the two-line labels
const ASC = 11, DESC = 4;      // text box above and below the baseline at 14 px
const GAP_R = 8;               // between a line end and its label
const HASH = /^#estado\?uf=([A-Za-z]{2})$/;

export async function render(el0, d3) {
  const section = el0.closest("section");
  const figure = el0.closest("figure");
  const readout = figure.querySelector('[data-readout-for="state"]');
  const toggle = figure.querySelector('[data-ma="state"]');
  const select = section.querySelector("[data-uf-select]");
  const titleEl = section.querySelector("[data-uf-title]");
  const supportEl = section.querySelector("[data-uf-support]");
  const tableBox = section.querySelector('[data-table-for="state"]');
  const howEl = section.querySelector("[data-uf-how]");
  const gradualEl = figure.querySelector('[data-note="gradual"]');
  const T = JSON.parse(section.querySelector("[data-estado-data]").textContent);
  const [hist, per, states, facts] = await Promise.all(["history.json", "periods.json", "states.json", "facts.json"].map(load));
  await fontsReady();

  /* ---------- data shared by every state ---------- */
  const months = hist.national.Total.map((r) => mi(r[0]));
  const i0 = months[0], i1 = months.at(-1), n = months.length;
  const iAgo = i1 - 12;
  const brk = mi(facts.accounting_change.month);
  const rawB = hist.national.Total.map((r) => r[1]);
  // 12-month average inside each accounting regime: a window that crosses the rule month has no value.
  const average = (vals) => vals.map((_, j) => {
    if (j < 11 || (months[j] >= brk && months[j - 11] < brk)) return null;
    const win = vals.slice(j - 11, j + 1);
    return win.some((v) => v == null) ? null : d3.mean(win);
  });
  const smoothB = average(rawB);
  const ufs = Object.keys(T.states);

  let cur = null;                // { uf, name, raw, smooth, pre }
  let smoothOn = !!toggle?.checked;
  let ro = null, want = null, drawn = false;

  /* ---------- readout: the month's two values and their change in 12 months ---------- */
  const shown = (vals, sm) => (smoothOn ? sm : vals);
  // A change whose twelve months cross the start of the accounting rule says so (fmt.moveYear).
  const note = (vals, sm, j) => {
    if (smoothOn) return sm[j] != null ? `${S.common.ma_head}: ${fmt.pct(sm[j])}` : null;
    if (j < 12 || vals[j] == null || vals[j - 12] == null) return null;
    return fmt.moveYear(months[j], vals[j] - vals[j - 12], { span: E.in_12, accountingMonth: brk });
  };
  const reading = (i) => {
    const j = i - i0;
    const rows = [
      { ...ST.state.row, label: cur.name, value: cur.raw[j] == null ? "" : fmt.pct(cur.raw[j]), note: note(cur.raw, cur.smooth, j) },
      { ...ST.br.row, label: S.common.series_total, value: fmt.pct(rawB[j]), note: note(rawB, smoothB, j) },
    ];
    return { head: [fmt.month(i), periodNameAt(per, i)], rows };
  };

  /* ---------- table: the chosen state and Brazil, latest month first ---------- */
  const fillTable = () => {
    if (!tableBox) return;
    const table = dataTable({
      bare: true,
      cols: [{ label: S.common.month }, { label: cur.name, num: true }, { label: S.common.series_total, num: true }],
      rows: [...months].reverse().map((i) => {
        const j = i - i0;
        return [fmt.month(i), cur.raw[j] == null ? "" : fmt.num(cur.raw[j]), fmt.num(rawB[j])];
      }),
    });
    tableBox.replaceChildren(table);
  };

  /* ---------- chart ---------- */
  const draw = () => {
    if (!cur) return;
    const W = Math.round(el0.clientWidth);
    if (!W) return;
    const narrow = W < NARROW;
    // k-time: the grid almost invisible and the zero line in the context tone (styles/base.css).
    const svg = d3.create("svg").attr("class", "k-svg k-time").attr("viewBox", `0 0 ${W} 400`);
    el0.replaceChildren(svg.node());
    const sv = svg.node();
    const tw = (t, cls) => textWidth(t, { svg: sv, cls });
    const S1 = shown(cur.raw, cur.smooth), B1 = shown(rawB, smoothB);
    const lastOf = (vals) => { for (let j = n - 1; j >= 0; j--) if (vals[j] != null) return [months[j], vals[j]]; return [i1, null]; };

    /* -- end labels decide the right margin: the same for every state, so the axes do not move when the
       reader flips through them. Desktop: the state's name; phone: its two letters. -- */
    const endName = (uf) => (narrow ? uf : T.states[uf].name);
    const nameW = Math.max(...ufs.map((uf) => tw(endName(uf), "k-label-hi")));
    const valW = Math.max(tw(fmt.pct(88.8), "k-value"), tw(fmt.pct(88.8), "k-label"));
    const marginR = Math.ceil(Math.max(nameW, valW, tw(S.common.series_total, "k-label"))) + GAP_R + 2;
    const R = W - marginR;
    // y from zero in a few round steps; one more step of headroom when the year-ago label needs it.
    const vmax = Math.max(d3.max(cur.raw) ?? 0, d3.max(rawB) ?? 0, cur.pre ?? 0) * 1.03;
    const step = [1, 2, 4, 5, 10, 20].find((s) => Math.ceil(vmax / s) <= 5) ?? 20;
    const ticksFor = (extra) => d3.range(0, (Math.ceil(vmax / step) + extra) * step + step / 2, step);
    // Left margin for two-digit ticks ("10%") at least, so the plot keeps its place from state to state.
    const Lm = Math.ceil(Math.max(...[10, ...ticksFor(1)].map((v) => tw(fmt.pct(v, 0), "k-tick")))) + 8;
    const x = d3.scaleLinear().domain([i0 - 0.5, i1 + 0.5]).range([Lm, R]);
    const PH = narrow ? 204 : 208;

    const boxHit = (a, b, pad = 3) => !(a[2] + pad <= b[0] || b[2] + pad <= a[0] || a[3] + pad <= b[1] || b[3] + pad <= a[1]);
    const boxOf = (xx, yLast, lines, anchor, w) => {
      const x0 = anchor === "end" ? xx - w : anchor === "middle" ? xx - w / 2 : xx;
      return [x0, yLast - (lines.length - 1) * LH - ASC, x0 + w, yLast + DESC];
    };
    const widthOf = (lines) => Math.max(...lines.map((l) => tw(l.text, l.cls)));

    // Everything inside the plot depends on its top (PT) and on the y ticks (one more step of headroom when
    // the year-ago label finds no free place).
    const plan = (PT, tickVals) => {
      const PB = PT + PH;
      const y = d3.scaleLinear().domain([0, tickVals.at(-1)]).range([PB, PT]);
      const polyOf = (vals) => months.map((i, j) => (vals[j] == null ? null : [x(i), y(vals[j])]));
      const polys = [polyOf(S1), polyOf(B1)];
      if (smoothOn) polys.push(polyOf(cur.raw), polyOf(rawB));
      const hitsLine = (r, pad = 3) => polys.some((poly) => {
        for (let k = 1; k < poly.length; k++) {
          const a = poly[k - 1], b = poly[k];
          if (!a || !b || b[0] < r[0] - pad || a[0] > r[2] + pad) continue;
          const xa = Math.max(a[0], r[0] - pad), xb = Math.min(b[0], r[2] + pad);
          const at = (xx) => (b[0] === a[0] ? a[1] : a[1] + ((b[1] - a[1]) * (xx - a[0])) / (b[0] - a[0]));
          const lo = Math.min(at(xa), at(xb)), hi = Math.max(at(xa), at(xb));
          if (hi >= r[1] - pad && lo <= r[3] + pad) return true;
        }
        return false;
      });
      const boxes = [];
      const out = { PT, PB, y, polys, boxes, tickVals, agoCost: 0 };

      /* the last values, beside the line ends, pushed apart so neither touches the other */
      const [iS, vS] = lastOf(S1), [iB, vB] = lastOf(B1);
      const ends = [
        { k: "end-state", py: y(vS), lines: [{ text: endName(cur.uf), cls: "k-label-hi" }, { text: fmt.pct(vS), cls: "k-value" }] },
        { k: "end-br", py: y(vB), lines: [{ text: S.common.series_total, cls: "k-label" }, { text: fmt.pct(vB), cls: "k-label" }] },
      ];
      // Two lines (name over value); the value sits on the point's height. Two labels that would touch
      // are moved apart around their middle, then kept between the top and the bottom of the plot.
      const hgt = LH + ASC + DESC, sep = hgt + 4;
      for (const e of ends) e.c = e.py + 5 - ASC - LH + hgt / 2;
      ends.sort((a, b) => a.c - b.c);
      if (ends[1].c - ends[0].c < sep) { const m = (ends[0].c + ends[1].c) / 2; ends[0].c = m - sep / 2; ends[1].c = m + sep / 2; }
      const lo = PT - 10 + hgt / 2, hi = PB + 6 - hgt / 2;
      if (ends[0].c < lo) { const s = lo - ends[0].c; ends[0].c += s; ends[1].c = Math.max(ends[1].c, ends[0].c + sep); }
      if (ends[1].c > hi) { const s = ends[1].c - hi; ends[1].c -= s; ends[0].c = Math.min(ends[0].c, ends[1].c - sep); }
      for (const e of ends) e.top = e.c - hgt / 2;
      for (const e of ends) {
        e.x = x(e.k === "end-state" ? iS : iB) + GAP_R;
        e.yLast = e.top + ASC + LH;
        e.w = widthOf(e.lines);
        boxes.push(boxOf(e.x, e.yLast, e.lines, "start", e.w));
      }
      out.ends = ends;

      /* with smoothing, one note over the upper end label says the values are averages */
      if (smoothOn) {
        const yTop = Math.min(...ends.map((e) => e.top));
        const w = tw(S.common.ma_label, "k-label"), base = yTop + ASC - LH - 4;
        boxes.push([W - w, base - ASC, W, base + DESC]);
        out.ma = { x: W, y: base };
      }

      /* the state's average before the pandemic: a key (a short stretch of its line and the label) in the
         empty band over zero, at the left, the same place for every state and the same as the national chart
         of chapter 1 */
      if (cur.pre != null) {
        // The short form ("média antes da pandemia: 3,1%") where the full one would run past the plot.
        const full = fill(E.pre_avg, { rate: fmt.pct(cur.pre) });
        const text = Lm + 32 + tw(full, "k-label") <= R ? full : fill(E.pre_avg_short, { rate: fmt.pct(cur.pre) });
        const base = PB - 10;
        const r = [Lm + 6, base - ASC, Lm + 32 + tw(text, "k-label"), base + DESC];
        boxes.push(r);
        out.pre = { x: Lm + 32, base, text };
      }

      /* the same month a year earlier: hollow circle and a two-line label in the empty space on the side
         away from Brazil's line, as close as it can be; past a few pixels a thin leader joins them */
      const jAgo = iAgo - i0;
      if (!smoothOn && jAgo >= 0 && cur.raw[jAgo] != null) {
        const px = x(iAgo), py = y(cur.raw[jAgo]);
        const value = { text: fmt.pct(cur.raw[jAgo]), cls: "k-label-hi" };
        // Two lines ("out/2025, um ano antes" over the value) or, where that does not fit, three narrow ones.
        const forms = [[{ text: fill(E.year_ago, { month: fmt.month(iAgo) }), cls: "k-label" }, value],
          [{ text: E.year_ago_short, cls: "k-label" }, { text: fmt.month(iAgo), cls: "k-label" }, value]];
        const away = rawB[jAgo] == null || cur.raw[jAgo] <= rawB[jAgo] ? 1 : -1;      // 1: below the circle
        let best = null;
        for (const [f, lines] of forms.entries()) {
          const w = widthOf(lines), hgt = (lines.length - 1) * LH + ASC + DESC;
          // Centred on the circle, or slid left or right while the leader still enters the label.
          const xs = [px - w / 2];
          for (let v = px - w + 6; v <= px - 6; v += 6) xs.push(v);
          const cands = [...new Set(xs.map((v) => Math.round(Math.max(Lm + 2, Math.min(v, R - 2 - w)))))]
            .filter((v) => px >= v + 4 && px <= v + w - 4);
          for (const side of [away, -away]) {
            for (const d of [9, 16, 24, 34, 46, 60, 76, 94]) for (const x0 of cands) {
              const top = side > 0 ? py + d : py - d - hgt;
              const r = [x0, top, x0 + w, top + hgt];
              let cost = d / 8 + Math.abs(x0 + w / 2 - px) / 40 + f * 3 + (side === away ? 0 : 6);
              if (r[1] < 2 || r[3] > PB - 4) cost += 1000;
              if (boxes.some((bx) => boxHit(bx, r))) cost += 100;
              // Text over a line is worse than a thin leader across one.
              if (hitsLine(r, 4)) cost += 60;
              // The leader runs from the circle to the label: better if it does not cross the other line.
              const ly0 = side > 0 ? py + 6 : r[3] + 2, ly1 = side > 0 ? r[1] - 2 : py - 6;
              if (d > 12 && ly1 > ly0 && hitsLine([px - 0.5, ly0, px + 0.5, ly1], 0)) cost += 25;
              if (!best || cost < best.cost) best = { cost, r, d, ly0, ly1, lines };
            }
          }
          // Or just left of the circle, at its height (the line usually climbs to its right).
          for (const d of [10, 16]) {
            const r = [px - d - w, py - hgt / 2, px - d, py + hgt / 2];
            let cost = d / 8 + 4 + f * 3;
            if (r[0] < Lm + 2 || r[1] < 2 || r[3] > PB - 4) cost += 1000;
            if (boxes.some((bx) => boxHit(bx, r))) cost += 100;
            if (hitsLine(r, 4)) cost += 60;
            if (!best || cost < best.cost) best = { cost, r, d: 0, lines };
          }
        }
        if (best) { boxes.push(best.r); out.agoCost = best.cost; }
        if (best) out.ago = { px, py, lines: best.lines, x: (best.r[0] + best.r[2]) / 2, y: best.r[3] - DESC, anchor: "middle",
          leader: best.d > 12 ? [best.ly0, best.ly1] : null };
      }

      return out;
    };

    let P = plan(18, ticksFor(0));
    if (P.agoCost >= 25) { const Q = plan(18, ticksFor(1)); if (Q.agoCost < P.agoCost) P = Q; }
    const { PT, PB, y, tickVals } = P;

    yGrid(sv, y, { left: Lm, right: R, values: tickVals });
    const ax = yearAxis(sv, x, { top: PB, first: i0, last: i1 });
    const ruler = periodRuler(sv, x, { top: PB + ax.height + 2, periods: per, accountingMonth: brk, first: i0, last: i1, narrow });
    const H = Math.ceil(ruler.bottom + 4);
    svg.attr("viewBox", `0 0 ${W} ${H}`);

    /* -- the average: a thin solid line lighter than both series (dashes and dots name series on this site),
       and its key over zero (a paper halo in case a line ever runs that low) -- */
    const labels = [];
    if (cur.pre != null) {
      const yT = Math.round(y(cur.pre)) + 0.5;
      el("line", { class: ST.ref.line, x1: Lm, x2: R, y1: yT, y2: yT, "data-k": "pre-line" }, sv);
      el("line", { class: ST.ref.line, x1: Lm + 6, x2: Lm + 26, y1: P.pre.base - 4.5, y2: P.pre.base - 4.5, "data-k": "pre-key" }, sv);
      const t = el("text", { class: "k-label k-halo", x: P.pre.x, y: P.pre.base, "data-k": "pre" }, sv);
      t.textContent = P.pre.text;
      labels.push(t);
    }

    /* -- lines: Brazil under the state; with smoothing, the raw months stay faint behind -- */
    const line = d3.line().defined((d) => d != null).x((d) => d[0]).y((d) => d[1]);
    const [polyS, polyB] = P.polys;
    if (smoothOn) {
      svg.append("path").attr("class", "es-raw").attr("data-series", "state-raw").attr("d", line(P.polys[2]));
      svg.append("path").attr("class", "es-raw").attr("data-series", "br-raw").attr("d", line(P.polys[3]));
    }
    svg.append("path").attr("class", ST.br.line).attr("data-series", "br").attr("d", line(polyB));
    svg.append("path").attr("class", ST.state.line).attr("data-series", "state").attr("d", line(polyS));

    /* -- a year earlier: hollow circle on the red line -- */
    if (P.ago) {
      if (P.ago.leader) el("line", { class: "es-leader", x1: P.ago.px, x2: P.ago.px, y1: P.ago.leader[0], y2: P.ago.leader[1], "data-k": "ago-leader" }, sv);
      el("circle", { class: "es-ago", cx: P.ago.px, cy: P.ago.py, r: 4, "data-k": "ago-dot" }, sv);
      const t = pointLabel(sv, { x: P.ago.x, y: P.ago.y, anchor: P.ago.anchor, lines: P.ago.lines, lineHeight: LH });
      t.dataset.k = "ago";
      labels.push(t);
    }

    /* -- the line ends: dots and the two-line labels -- */
    const [iS] = lastOf(S1), [iB] = lastOf(B1);
    el("circle", { class: ST.br.mark, cx: x(iB), cy: y(B1[iB - i0]), r: 3.25, "data-k": "dot-br" }, sv);
    el("circle", { class: ST.state.mark, cx: x(iS), cy: y(S1[iS - i0]), r: narrow ? 4 : 4.25, "data-k": "dot-state" }, sv);
    for (const e of P.ends) {
      const t = pointLabel(sv, { x: e.x, y: e.yLast, anchor: "start", lines: e.lines, lineHeight: LH });
      t.dataset.k = e.k;
      labels.push(t);
    }
    if (P.ma) {
      const t = pointLabel(sv, { x: P.ma.x, y: P.ma.y, anchor: "end", lines: [{ text: S.common.ma_label, cls: "k-label" }] });
      t.dataset.k = "ma-note";
      labels.push(t);
    }

    /* -- the reading: crosshair, focus dots, tip, keyboard -- */
    const focusB = el("circle", { class: ST.br.mark, r: 3.5, style: "display:none" }, sv);
    const focusS = el("circle", { class: ST.state.mark, r: 5, style: "display:none" }, sv);
    const state = ro?.state();
    ro?.destroy();
    ro = chartReadout({
      svg: sv, readout, x, points: months,
      plot: { left: Lm, right: R, top: PT, bottom: PB },
      hit: { left: Lm, right: Math.min(W, R + GAP_R), top: 0, bottom: PB },
      nearest: (px) => months[Math.max(0, Math.min(n - 1, Math.round(x.invert(px)) - i0))],
      label: fill(E.chart_label, { name: cur.name, start: fmt.month(i0), end: fmt.month(i1) }),
      render: reading,
      mark: (i, st) => {
        const j = i - i0;
        for (const [c, vals] of [[focusS, S1[j] ?? cur.raw[j]], [focusB, B1[j] ?? rawB[j]]]) {
          c.style.display = st === "active" && vals != null ? "" : "none";
          if (vals != null) { c.setAttribute("cx", x(i)); c.setAttribute("cy", y(vals)); }
        }
      },
      anchor: (i) => ({ x: x(i), y: y(S1[i - i0] ?? cur.raw[i - i0] ?? 0) }),
      state,
    });
    // Labels stay over the crosshair, so it never crosses text.
    labels.forEach((t) => sv.append(t));
    sv.dataset.uf = cur.uf;
    sv.dataset.smooth = smoothOn ? "1" : "0";
  };

  /* ---------- picking a state ---------- */
  const choose = async (code) => {
    const uf = String(code || "").toUpperCase();
    if (!T.states[uf] || uf === want) return;
    want = uf;
    const data = await load(`uf/${uf}.json`);
    if (want !== uf) return;                         // a later pick won
    const byMonth = new Map(data.series.Total.map((r) => [mi(r[0]), r[1]]));
    const raw = months.map((i) => byMonth.get(i) ?? null);
    const pre = states.states[uf]?.Total?.pre_pandemic_rate ?? data.meta?.Total?.pre_pandemic_rate ?? null;
    cur = { uf, name: T.states[uf].name, raw, smooth: average(raw), pre };
    if (select.value !== uf) select.value = uf;
    const one = T.states[uf];
    titleEl.textContent = one.title;
    // The support carries its link to the glossary entry "ponto": HTML written and escaped by estado.py.
    supportEl.innerHTML = one.support_html;
    if (howEl) howEl.textContent = one.how;
    if (gradualEl) gradualEl.textContent = one.gradual === "rise" ? S.common.note_gradual : S.common.note_gradual_change;
    fillTable();
    draw();
    if (!drawn) { drawn = true; ready(el0); }
  };
  const fromHash = () => { const m = HASH.exec(location.hash); return m ? m[1].toUpperCase() : null; };

  select.addEventListener("change", () => {
    const uf = select.value;
    history.replaceState(history.state, "", `#estado?uf=${uf}`);
    choose(uf);
  });
  addEventListener("hashchange", () => { const uf = fromHash(); if (uf) choose(uf); });
  document.addEventListener("over90:state", (e) => choose(e.detail?.uf));
  toggle?.addEventListener("change", () => { smoothOn = toggle.checked; draw(); });

  await choose(fromHash() || select.value || T.default);
  onResize(el0, draw);
}
