// Chapter 8, lista: share of the tracked credit groups that are on the watch list, month by month, as one
// red line (the series the title talks about: SERIES_STYLE.subject, red, solid, the thick line). The months
// that compare the two accounting rules are a stretch in secondary ink and short dashes joined to both sides,
// as in juros (their reading says so with the shared words, common.across_rule); the typical level is the
// site's reference line (thin, solid, lighter than any series: dashes and dots name series on this site)
// with a direct label that names the year left out; the pandemic peak, Novo Desenrola and the latest value
// are annotated. The event is drawn as on the opening chart: a small paper ring on the red line and a
// hairline in the context tone up to its label. A time chart (k-time): the grid almost invisible and the zero
// line in the context tone. Readout line under the chart (tip on desktop), and the month table of "Ver os
// dados em tabela". Every number comes from facts.json and periods.json; every word from S.lista and S.common.
import { S, LANG, fmt, fill, load, fontsReady, textWidth, mi, periodNameAt, yearAxis, yGrid, periodRuler,
  chartReadout, dataTable, SERIES_STYLE, NARROW, ready, onResize } from "../lib.js";

// Line styles (styles/base.css): the share is the subject, the months across the rule are muted and dashed
// (class wl-cross, styles/screens/lista.css), the typical level is the reference line.
const ST = { share: SERIES_STYLE.subject, cross: SERIES_STYLE.muted, ref: SERIES_STYLE.ref };
const CROSS_KEY = { key: SERIES_STYLE.muted.color, dash: true };   // readout key of a month across the rule

const T = S.lista;
const EVENT_ID = "novo_desenrola_mp1355";   // the event marked on the chart (periods.json events)
const LH = 17;                              // line height of the two-line labels
const ROW = 20;                             // height of a header row above the plot (unit, keys)
const PLOT_H = { wide: 256, narrow: 220 };  // the plot keeps the screen inside a 900 px window

const overlap = (a, b, pad = 0) => !(a.x1 + pad <= b.x0 || b.x1 + pad <= a.x0 || a.y1 + pad <= b.y0 || b.y1 + pad <= a.y0);

export async function render(el, d3) {
  const [facts, per] = await Promise.all(["facts.json", "periods.json"].map(load));
  await fontsReady();
  const figure = el.closest("figure");
  const readout = figure.querySelector(`[data-readout-for="${el.dataset.chart}"]`);

  /* ---------- data ---------- */
  const rows = per.watch_list.map(([month, eligible, flagged, share, cross]) =>
    ({ i: mi(month), month, eligible, flagged, v: share * 100, cross: !!cross }));
  const byI = new Map(rows.map((r) => [r.i, r]));
  const first = rows[0], last = rows.at(-1);
  const WL = facts.periods.watch_list_history || {};
  const peak = (WL.peak_month && byI.get(mi(WL.peak_month))) || rows.filter((r) => !r.cross).reduce((a, b) => (b.v > a.v ? b : a));
  const typical = WL.typical_share != null ? WL.typical_share * 100 : null;
  const accMonth = facts.accounting_change?.month;
  const ev = per.events.find((e) => e.event_id === EVENT_ID);
  const iEv = ev ? mi(ev.start_date.slice(0, 7)) : null;
  const evName = ev ? (LANG === "pt" ? ev.label_pt : ev.label_en) : "";
  const EV_LABEL = ev ? fill(T.event_label, { name: evName }) : "";
  const showEvent = ev && byI.has(iEv);

  const UNIT = T.unit;
  // The typical level leaves out the months that compare the two rules: the label names their year(s).
  const crossYears = [...new Set(rows.filter((r) => r.cross).map((r) => r.month.slice(0, 4)))];
  const TYP = typical != null ? fill(T.typical, { year: fmt.list(crossYears), value: fmt.pct(typical) }) : "";
  const PEAK = [fill(T.peak, { month: fmt.month(peak.i) }), fmt.pct(peak.v)];
  const NOW = [T.now, fmt.pct(last.v)];

  const count = (r) => fill(T.count, { flagged: fmt.int(r.flagged), eligible: fmt.int(r.eligible) });
  const reading = (i) => {
    const r = byI.get(i);
    return {
      head: [fmt.month(i), periodNameAt(per, i)],
      rows: [{ ...(r.cross ? CROSS_KEY : ST.share.row), label: T.on_list, value: fmt.pct(r.v),
        note: r.cross ? fill(S.common.fmt.with_note, { text: count(r), note: S.common.across_rule }) : count(r) }],
      foot: showEvent && i === iEv ? fill(T.foot_event, { event: EV_LABEL }) : null,
    };
  };
  const label = fill(T.chart_label, { first: fmt.month(first.i), last: fmt.month(last.i), peak: fmt.pct(peak.v),
    peak_month: fmt.month(peak.i), typical: TYP, now: fmt.pct(last.v) });

  /* ---------- chart ---------- */
  let ro = null;
  const draw = () => {
    const W = Math.round(el.clientWidth);
    if (!W) return;
    const narrow = W < NARROW;
    const svgSel = d3.create("svg").attr("class", "k-svg k-time").attr("viewBox", `0 0 ${W} 600`);
    const svg = svgSel.node();
    el.replaceChildren(svg);                         // attached first, so text is measured in its own SVG
    const tw = (t, cls) => textWidth(t, { svg, cls });

    const plotH = narrow ? PLOT_H.narrow : PLOT_H.wide;
    const y0 = d3.scaleLinear().domain([0, d3.max(rows, (r) => r.v)]).nice(3);
    const ticks = y0.ticks(3);
    const tickW = Math.max(...ticks.map((t) => tw(fmt.pct(t, 0), "k-tick")));
    const endW = Math.max(tw(NOW[0], "k-label"), tw(NOW[1], "k-value"));
    const m = { l: Math.ceil(tickW) + 8, r: Math.ceil(endW) + 12 };
    const x = d3.scaleLinear().domain([first.i - 0.5, last.i + 0.5]).range([m.l, W - m.r]);
    const dx = x(1) - x(0);
    const ringR = narrow ? 3.25 : 3.5;               // the event ring, as on the opening chart
    let evRow = null;                                // header row for the event, only when the plot has no room

    // Label plan for a plot top (mt). Everything is relative to the top, so it can be redone with one more
    // header row above the plot.
    const plan = (mt) => {
      const yB = mt + plotH;
      const y = y0.copy().range([yB, mt]);
      const P = (r) => ({ x: x(r.i), y: y(r.v) });
      const boxes = [];
      const clearOfData = (b, pad) => rows.filter((r) => x(r.i) >= b.x0 - dx && x(r.i) <= b.x1 + dx)
        .every((r) => y(r.v) > b.y1 + pad || y(r.v) < b.y0 - pad);

      // Latest value: two lines just right of the point.
      const pl = P(last);
      const now = { x: pl.x + 9, y1: pl.y - 3, y2: pl.y + 14 };
      boxes.push({ x0: pl.x - 6, x1: now.x + endW, y0: pl.y - 15, y1: pl.y + 18 });

      // Peak: two lines right of the point.
      const pp = P(peak);
      const pkW = Math.max(tw(PEAK[0], "k-label"), tw(PEAK[1], "k-value"));
      const pk = { x: pp.x + 10, y1: pp.y - 3, y2: pp.y + 14 };
      boxes.push({ x0: pp.x - 6, x1: pk.x + pkW, y0: pp.y - 15, y1: pp.y + 18 });

      // Event: at the top of the plot with a thin rule down to its month. One line, then two; ending at the
      // rule, centred on it or flush right. Without room in the plot it goes up to a header row.
      let evt = null;
      if (showEvent) {
        const pe = P(byI.get(iEv));
        outer: for (const lines of [[EV_LABEL], [evName, T.event_note]]) {
          const w = Math.max(...lines.map((t) => tw(t, "k-label")));
          for (const x1 of [pe.x + 3, pe.x + w / 2, W]) {
            const b = { x0: x1 - w, x1, y0: mt + 4, y1: mt + 19 + (lines.length - 1) * LH };
            if (b.x0 < m.l || b.x1 > W || pe.x < b.x0 + 4 || pe.x > b.x1) continue;
            if (boxes.some((o) => overlap(o, b, 8)) || !clearOfData(b, 8)) continue;
            evt = { lines, b, base: mt + 15 };
            break outer;
          }
        }
        if (!evt && evRow != null) {
          const w = tw(EV_LABEL, "k-label"), x1 = Math.min(W, Math.max(pe.x + 3, w));
          evt = { lines: [EV_LABEL], b: { x0: x1 - w, x1, y0: evRow - 11, y1: evRow + 4 }, base: evRow };
        }
        if (evt) {
          evt.ring = pe;
          evt.rule = { x: Math.round(pe.x) + 0.5, y0: evt.b.y1 + 2, y1: pe.y - ringR - 1.5 };
          boxes.push(evt.b, { x0: pe.x - 2, x1: pe.x + 2, y0: evt.rule.y0, y1: evt.rule.y1 });
        }
      }

      // Typical level: direct label on the dotted line, on the side away from the data; among the free
      // stretches, the one nearest to "today", in its middle.
      let typ = null;
      const yT = typical != null ? y(typical) : null;
      if (typical != null) {
        const typW = tw(TYP, "k-label");
        const ok = rows.map((r) => {
          const b0 = { x0: x(r.i), x1: x(r.i) + typW };
          if (b0.x0 < m.l + 4 || b0.x1 > W - m.r - 4) return null;
          for (const side of ["above", "below"]) {
            const b = side === "above" ? { ...b0, y0: yT - 18, y1: yT - 3 } : { ...b0, y0: yT + 3, y1: yT + 19 };
            const inRange = rows.filter((q) => x(q.i) >= b.x0 - dx && x(q.i) <= b.x1 + dx);
            const away = inRange.every((q) => (side === "above" ? y(q.v) >= yT + 3 : y(q.v) <= yT - 3));
            if (away && !boxes.some((o) => overlap(o, b, 6))) return { side, b };
          }
          return null;
        });
        const jEnd = ok.findLastIndex(Boolean);
        if (jEnd >= 0) {
          let jStart = jEnd;
          while (jStart > 0 && ok[jStart - 1] && ok[jStart - 1].side === ok[jEnd].side) jStart--;
          const c = ok[Math.round((jStart + jEnd) / 2)];
          typ = { x: c.b.x0, base: c.side === "above" ? yT - 6 : yT + 15, b: c.b };
          boxes.push(typ.b);
        }
      }
      return { mt, yB, y, yT, now, pk, evt, typ, pl, pp };
    };

    // Header: the unit on the first row. Without room by the line, the typical label and the event get a
    // row each (narrow charts only); everything in the plot is relative to its top, so the plan is redone.
    const rowBase = (r) => 14 + r * ROW, topFor = (n) => rowBase(n - 1) + 16;
    let Lp = plan(topFor(1));
    const keyed = typical != null && !Lp.typ;
    let nRows = keyed ? 2 : 1;
    if (keyed) Lp = plan(topFor(nRows));
    if (showEvent && !Lp.evt) { evRow = rowBase(nRows); nRows++; Lp = plan(topFor(nRows)); }
    const { mt, yB, y, yT } = Lp;

    svgSel.append("text").attr("class", "k-label").attr("x", 0).attr("y", rowBase(0)).attr("data-k", "unit").text(UNIT);
    if (keyed) {
      const yy = Math.round(rowBase(1) - 4.5) + 0.5;
      svgSel.append("line").attr("class", ST.ref.line).attr("data-k", "typical-key").attr("x1", 1).attr("x2", 19).attr("y1", yy).attr("y2", yy);
      svgSel.append("text").attr("class", "k-label").attr("x", 26).attr("y", rowBase(1)).attr("data-k", "typical").text(TYP);
    }

    yGrid(svg, y, { left: m.l, right: W - m.r, values: ticks });
    const ax = yearAxis(svg, x, { top: yB, first: first.i, last: last.i });
    const ruler = periodRuler(svg, x, { top: yB + ax.height + 2, periods: per, accountingMonth: accMonth, narrow,
      first: first.i, last: last.i });
    const H = Math.ceil(ruler.bottom + 4);
    svgSel.attr("viewBox", `0 0 ${W} ${H}`);

    if (typical != null) {
      const yy = Math.round(yT) + 0.5;
      svgSel.append("line").attr("class", ST.ref.line).attr("data-k", "typical-line").attr("x1", m.l).attr("x2", W - m.r).attr("y1", yy).attr("y2", yy);
    }

    // The series: red outside the months that compare the two rules; those months in secondary ink and short
    // dashes, joined to the month before and the month after.
    const line = d3.line().x((r) => x(r.i)).y((r) => y(r.v));
    const c0 = rows.findIndex((r) => r.cross), c1 = rows.findLastIndex((r) => r.cross);
    if (c0 >= 0) {
      svgSel.append("path").attr("class", "wl-cross").attr("data-series", "cross")
        .attr("d", line(rows.slice(Math.max(0, c0 - 1), c1 + 2)));
    }
    svgSel.append("path").attr("class", ST.share.line).attr("data-series", "share").attr("d", line.defined((r) => !r.cross)(rows));

    // The event: a hairline from its label down to a small paper ring on the red line.
    const e = Lp.evt;
    if (e) {
      svgSel.append("line").attr("class", "k-event-leader").attr("data-k", "event-leader")
        .attr("x1", e.rule.x).attr("x2", e.rule.x).attr("y1", e.rule.y0).attr("y2", e.rule.y1);
      e.lines.forEach((t, j) => svgSel.append("text").attr("class", "k-label k-halo").attr("x", e.b.x1).attr("y", e.base + j * LH)
        .attr("text-anchor", "end").attr("data-k", "event").text(t));
      svgSel.append("circle").attr("class", "k-event-ring").attr("data-k", "event-ring")
        .attr("cx", e.ring.x).attr("cy", e.ring.y).attr("r", ringR);
    }
    if (Lp.typ) svgSel.append("text").attr("class", "k-label k-halo").attr("x", Lp.typ.x).attr("y", Lp.typ.base).attr("data-k", "typical").text(TYP);

    // Peak and latest value: dots in the series colour with a paper ring (the latest a little larger, as the
    // end dot of the opening chart).
    const dot = (p, r, k) => svgSel.append("circle").attr("class", ST.share.mark).attr("data-k", k)
      .attr("cx", p.x).attr("cy", p.y).attr("r", r);
    dot(Lp.pp, 3.5, "peak-dot");
    dot(Lp.pl, narrow ? 4 : 4.25, "now-dot");
    const two = (pos, lines, k) => {
      const t = svgSel.append("text").attr("data-k", k);
      t.append("tspan").attr("class", "k-halo k-label").attr("x", pos.x).attr("y", pos.y1).text(lines[0]);
      t.append("tspan").attr("class", "k-halo k-value").attr("x", pos.x).attr("y", pos.y2).text(lines[1]);
    };
    two(Lp.pk, PEAK, "peak");
    two(Lp.now, NOW, "now");

    // Dot of the month in focus (the latest has its own): red, or secondary ink on the dashed months.
    const focus = svgSel.append("circle").attr("r", 5).attr("data-k", "focus").style("display", "none");

    const state = ro?.state();
    ro?.destroy();
    ro = chartReadout({
      svg, readout, x, points: rows.map((r) => r.i),
      // The crosshair starts under the event label, so it never strikes through the text.
      plot: { left: m.l, right: W - m.r, top: e && e.b.y0 >= mt ? e.b.y1 + 4 : mt, bottom: yB },
      hit: { left: Math.max(0, m.l - 8), right: W, top: 0, bottom: H },
      label, render: reading, state,
      mark: (i, st) => {
        if (st === "idle") { focus.style("display", "none"); return; }
        const r = byI.get(i);
        focus.style("display", null).attr("cx", x(i)).attr("cy", y(r.v))
          .attr("class", r.cross ? ST.cross.mark : ST.share.mark);
      },
    });
  };

  draw();
  ready(el);
  onResize(el, draw);

  // "Ver os dados em tabela": every month, latest first; the months that compare the two rules muted.
  const box = el.closest("section").querySelector('[data-table-for="watchlist"]');
  if (box) {
    const cap = box.previousElementSibling?.classList.contains("k-table-cap") ? box.previousElementSibling.textContent : undefined;
    const table = dataTable({
      bare: true,
      label: cap,
      cols: [{ label: S.common.month }, { label: T.col_share, num: true }, { label: T.col_flagged, num: true },
        { label: T.col_eligible, num: true }, { label: T.col_period }],
      rows: [...rows].reverse().map((r) => Object.assign(
        [fmt.month(r.i), fmt.pct(r.v), fmt.int(r.flagged), fmt.int(r.eligible), periodNameAt(per, r.i)], { muted: r.cross })),
    });
    box.replaceChildren(table);
  }
}
