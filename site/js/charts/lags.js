// Chapter 7, juros: two thin strips on one time axis, with no dual axis. On top, in the Selic's own colour and
// form (rust, in steps: the target only changes at Copom meetings, so its 12-month change moves in steps too),
// the 12-month change of the Selic target shifted forward by the best lag
// (facts.associations.selic.total.best_lag) and cut at the last data month; below, as the red line of the
// subject, the 12-month change of the national delinquency rate. Colours, widths and keys come from
// SERIES_STYLE (lib.js) and styles/base.css, the same as on the opening. Each strip has its own scale around a
// marked zero, with the words "sobe" and "cai" inside it, just above and below the zero, and the last value
// as a direct label at the line end. The changes that cross the accounting rule (history.json excluded_first
// to excluded_last) are a grey dashed line, labelled once over the lower strip, and stay out of the
// calculation; the only hatch is the one of the period ruler (the new rule itself). A time chart (k-time):
// the year lines almost invisible, the zero lines in the context tone.
// Readout: the latest month by default, any month after a click, a tap or the arrows (tip on hover); each key
// repeats its line (a step for the Selic, a solid red stroke for the rate, grey dashes out of the calculation).
// The table under "Ver os dados em tabela" lists both changes month by month.
import { S, fmt, fill, load, fontsReady, textWidth, mi, yearAxis, periodRuler, periodNameAt,
  chartReadout, dataTable, COLORS, SERIES_STYLE, NARROW, ready, onResize } from "../lib.js";

const SEL = SERIES_STYLE.selic, RATE = SERIES_STYLE.subject;   // the rate: the red series of the title

export async function render(box, d3) {
  const [facts, history, per] = await Promise.all(["facts.json", "history.json", "periods.json"].map(load));
  await fontsReady();
  const J = S.juros.chart;
  const figure = box.closest("figure");
  const readout = figure.querySelector('[data-readout-for="lags"]');
  const tableBox = box.closest("section").querySelector('[data-table-for="lags"]');

  /* ---------- data: everything from the site files ---------- */
  const A = facts.associations.selic.total;
  const LAG = A.best_lag ?? 0;
  const i0 = mi(A.first_month), i1 = mi(A.last_month);
  const xFirst = mi(history.excluded_first), xLast = mi(history.excluded_last);
  const SPAN = xLast - xFirst + 1;                       // the changes that cross the rule are one span long
  const OUT = fill(J.out_label, { rule: S.common.across_rule });
  const RO_OUT = fill(J.ro_out, { rule: S.common.across_rule });
  const rate = new Map(history.national.Total.map(([k, v]) => [mi(k), v]));
  const selic = new Map(history.macro.selic.map(([k, v]) => [mi(k), v]));
  const rows = [];
  for (let i = i0; i <= i1; i++) {
    const r1 = rate.get(i), r0 = rate.get(i - SPAN), si = i - LAG, s1 = selic.get(si), s0 = selic.get(si - SPAN);
    if ([r0, r1, s0, s1].some((v) => v == null)) continue;
    rows.push({ i, r0, r1, dR: r1 - r0, si, s0, s1, dS: s1 - s0, out: i >= xFirst && i <= xLast });
  }
  const byI = new Map(rows.map((r) => [r.i, r]));
  const months = rows.map((r) => r.i);
  const last = rows.at(-1);
  const iEnd = last.i;

  /* ---------- reading of one month ---------- */
  // Value: the movement ("subiu 1,75 ponto"); note: over how long and between which levels, so a phone row
  // and the compact tip keep label and value on one line. The Selic row names its own month (the strip name
  // says "9 meses antes").
  const fromTo = (a, b, f) => (f(a) === f(b) ? fill(J.steady_at, { to: f(b), span: SPAN })
    : fill(J.from_to, { from: f(a), to: f(b), span: SPAN }));
  const reading = (i) => {
    const r = byI.get(i);
    return {
      head: [fmt.month(i), periodNameAt(per, i)],
      rows: [
        { ...SEL.row, label: fill(J.ro_selic, { month: fmt.month(r.si) }),
          value: fmt.move(r.dS, { d: fmt.selicDecimals(r.dS) }), note: fromTo(r.s0, r.s1, (v) => fmt.selic(v)) },
        { ...(r.out ? { key: COLORS.ink2, dash: true } : RATE.row), label: J.ro_rate,
          value: fmt.move(r.dR),
          note: `${fromTo(r.r0, r.r1, (v) => fmt.pct(v))}${r.out ? `; ${RO_OUT}` : ""}` },
      ],
    };
  };

  /* ---------- table (once) ---------- */
  if (tableBox && !tableBox.firstChild) {
    const dSel = Math.max(...rows.map((r) => fmt.selicDecimals(r.dS)));
    const table = dataTable({
      bare: true,
      cols: [{ label: J.col_month }, { label: J.col_rate, num: true }, { label: fill(J.col_selic, { lag: LAG }), num: true },
        { label: J.col_in }],
      rows: [...rows].reverse().map((r) => Object.assign(
        [fmt.month(r.i), fmt.signed(r.dR), fmt.signed(r.dS, dSel), r.out ? J.no : J.yes], { muted: r.out })),
    });
    tableBox.replaceChildren(table);
  }

  /* ---------- chart ---------- */
  let ro = null;
  const draw = () => {
    const W = Math.round(box.clientWidth);
    if (!W) return;
    const narrow = W < NARROW;
    const svg = d3.create("svg").attr("class", "k-svg k-time").attr("viewBox", `0 0 ${W} 600`);
    box.replaceChildren(svg.node());                     // attached before measuring text
    const sv = svg.node();
    const tw = (t, cls) => textWidth(t, { svg: sv, cls });
    // Breaks a text into lines that fit maxW; two lines are balanced, so no word is left alone.
    const wrap = (text, cls, maxW) => {
      const words = text.split(" "), lines = [];
      let cur = "";
      for (const w of words) {
        const t = cur ? `${cur} ${w}` : w;
        if (cur && tw(t, cls) > maxW) { lines.push(cur); cur = w; } else cur = t;
      }
      if (cur) lines.push(cur);
      if (lines.length === 2) {
        let best = null;
        for (let j = 1; j < words.length; j++) {
          const ls = [words.slice(0, j).join(" "), words.slice(j).join(" ")];
          const w = Math.max(...ls.map((t) => tw(t, cls)));
          if (w <= maxW && (!best || w < best.w)) best = { ls, w };
        }
        if (best) return best.ls;
      }
      return lines;
    };

    // No gutter: the words "sobe" and "cai" sit inside each strip. The last value of each strip is a
    // two-line label beside its end.
    const endS = { value: fmt.signed(last.dS, fmt.selicDecimals(last.dS)), unit: fmt.points(last.dS, fmt.selicDecimals(last.dS)).split(" ").slice(1).join(" ") };
    const endR = { value: fmt.signed(last.dR), unit: fmt.points(last.dR).split(" ").slice(1).join(" ") };
    const endW = Math.ceil(Math.max(...[endS, endR].map((e) => Math.max(tw(e.value, "k-value"), tw(e.unit, "k-label"))))) + 10;
    const L = 0, R = W - endW;
    const x = d3.scaleLinear().domain([i0 - 0.5, iEnd + 0.5]).range([L, R]);
    const xEnd = x(iEnd);

    // Header of the top strip: name, then where the shift comes from, kept clear of the month label. On one
    // row when both fit (desktop), else the name over the explanation.
    const LH = 18, keyW = 24, nameGap = 12;
    const monthText = fmt.month(iEnd);
    const monthW = tw(monthText, "k-label");
    const headW = W - keyW - monthW - 16;
    const nameText = fill(J.selic_name, { lag: LAG });
    const subText = fill(J.selic_sub, { month: monthText, month_lag: fmt.month(iEnd - LAG) });
    const oneRow = tw(nameText, "k-label-hi") + nameGap + tw(subText, "k-label") <= headW;
    const nameLines = oneRow ? [nameText] : wrap(nameText, "k-label-hi", headW);
    const subLines = oneRow ? [subText] : wrap(subText, "k-label", headW);
    const headRows = oneRow ? 1 : nameLines.length + subLines.length;
    const h1 = 15;
    const SH = narrow ? 84 : 92;                          // height of each strip
    const s1Top = h1 + LH * (headRows - 1) + 16, s1Bot = s1Top + SH;
    const h2 = s1Bot + (narrow ? 30 : 34);

    // Header of the lower strip: name at the left, the label of the months out of the calculation over
    // them (two lines when one does not fit beside the name).
    const rNameW = tw(J.rate_name, "k-label-hi");
    const outFrom = keyW + rNameW + 16;
    const outW = tw(OUT, "k-tick");
    const outLines = xFirst <= iEnd ? (outW <= W - outFrom ? [OUT] : wrap(OUT, "k-tick", W - outFrom)) : [];
    const OLH = 14;
    const s2Top = h2 + 12 + OLH * Math.max(0, outLines.length - 1), s2Bot = s2Top + SH;
    const axisTop = s2Bot + 4;
    const ax = yearAxis(sv, x, { top: axisTop, first: i0, last: iEnd });
    const ruler = periodRuler(sv, x, { top: axisTop + ax.height + 2, periods: per, accountingMonth: xFirst, narrow,
      first: i0, last: iEnd });
    const H = Math.ceil(ruler.bottom + 4);
    svg.attr("viewBox", `0 0 ${W} ${H}`);

    // Each strip has its own symmetric scale around zero.
    const Ms = d3.max(rows, (d) => Math.abs(d.dS)) * 1.08 || 1;
    const Mr = d3.max(rows, (d) => Math.abs(d.dR)) * 1.08 || 1;
    const ys = d3.scaleLinear().domain([-Ms, Ms]).range([s1Bot, s1Top]);
    const yr = d3.scaleLinear().domain([-Mr, Mr]).range([s2Bot, s2Top]);

    // Almost invisible vertical grid at the year ticks, across both strips.
    const grid = svg.insert("g", ":first-child");
    sv.querySelectorAll(".k-years line").forEach((t) => {
      const xx = +t.getAttribute("x1");
      for (const [a, b] of [[s1Top, s1Bot], [s2Top, s2Bot]]) {
        grid.append("line").attr("class", "k-grid").attr("x1", xx).attr("x2", xx).attr("y1", a).attr("y2", b);
      }
    });

    // Zero of each strip.
    const zeros = [ys, yr].map((y) => {
      const z = Math.round(y(0)) + 0.5;
      svg.append("line").attr("class", "k-baseline").attr("x1", L).attr("x2", R).attr("y1", z).attr("y2", z);
      return z;
    });

    // Strip names with their key, drawn in the line's own form: a small step in rust for the Selic (its name
    // in rust too), a solid red stroke for the rate (its name in ink: red text is too light at 14 px).
    svg.append("path").attr("class", `${SEL.line} lag-key`).attr("data-k", "key-selic")
      .attr("d", `M0,${h1 - 2}L8,${h1 - 2}L8,${h1 - 8}L16,${h1 - 8}`);
    if (oneRow) {
      svg.append("text").attr("class", `k-label-hi ${SEL.name}`).attr("data-k", "name-selic").attr("x", keyW).attr("y", h1).text(nameText);
      svg.append("text").attr("class", "k-label").attr("x", keyW + tw(nameText, "k-label-hi") + nameGap).attr("y", h1).text(subText);
    } else {
      nameLines.forEach((t, j) => svg.append("text").attr("class", `k-label-hi ${SEL.name}`).attr("data-k", "name-selic")
        .attr("x", keyW).attr("y", h1 + LH * j).text(t));
      subLines.forEach((t, j) => svg.append("text").attr("class", "k-label").attr("x", keyW)
        .attr("y", h1 + LH * (nameLines.length + j)).text(t));
    }
    svg.append("line").attr("class", `${RATE.line} lag-key`).attr("data-k", "key-rate")
      .attr("x1", 1).attr("x2", 15).attr("y1", h2 - 4.5).attr("y2", h2 - 4.5);
    const rName = svg.append("text").attr("class", `${RATE.name} k-halo`).attr("data-k", "name-rate").attr("x", keyW).attr("y", h2).text(J.rate_name);
    // Label of the months out of the calculation, centred over them, clear of the strip name.
    const outLabel = [];
    if (outLines.length) {
      const bw = Math.max(...outLines.map((t) => tw(t, "k-tick")));
      const mid = (x(xFirst - 0.5) + x(Math.min(xLast, iEnd) + 0.5)) / 2;
      const ox = Math.max(outFrom, Math.min(mid - bw / 2, W - bw));
      outLines.forEach((t, j) => outLabel.push(svg.append("text").attr("class", "k-tick k-halo").attr("data-k", "out")
        .attr("x", ox).attr("y", h2 + OLH * j).text(t)));
    }

    // Lines: the Selic in rust and in steps; delinquency in red, smooth; the changes that cross the rule in
    // grey dashes (class lag-out, styles/screens/juros.css).
    const line = (y, k, curve = d3.curveMonotoneX) => d3.line().curve(curve).x((d) => x(d.i)).y((d) => y(d[k]));
    svg.append("path").attr("class", SEL.line).attr("data-series", "selic")
      .attr("d", line(ys, "dS", SEL.step ? d3.curveStepAfter : d3.curveMonotoneX)(rows));
    const outRows = rows.filter((d) => d.i >= xFirst - 1 && d.i <= xLast + 1);
    if (outRows.length) {
      svg.append("path").attr("class", "lag-out").attr("data-series", "out").attr("d", line(yr, "dR")(outRows));
    }
    svg.append("path").attr("class", RATE.line).attr("data-series", "rate")
      .attr("d", line(yr, "dR").defined((d) => !d.out)(rows));

    // "sobe" just above each zero and "cai" just below it, at the left, with a paper halo. Where the line
    // passes there, the word moves just clear of it (above its highest point, below its lowest), inside the strip.
    const DIR_X = L + 2, CAP = 9, CLEAR = 4;
    [[ys, "dS", s1Top, s1Bot], [yr, "dR", s2Top, s2Bot]].forEach(([y, k, top, bot], j) => {
      const z = zeros[j];
      const span = (word) => {
        const w = tw(word, "k-tick");
        const near = rows.filter((d) => x(d.i) >= DIR_X - 3 && x(d.i) <= DIR_X + w + 3);
        const ys0 = (near.length ? near : rows.slice(0, 1)).map((d) => y(d[k]));
        return [Math.min(...ys0), Math.max(...ys0)];
      };
      const [upTop] = span(J.up), [, downBot] = span(J.down);
      const upY = Math.max(top + CAP, Math.min(z - 5, upTop - CLEAR));
      const downY = Math.min(bot - 1, Math.max(z + 5, downBot + CLEAR) + CAP);
      svg.append("text").attr("class", "k-tick k-halo").attr("data-k", "dir").attr("x", DIR_X).attr("y", upY).text(J.up);
      svg.append("text").attr("class", "k-tick k-halo").attr("data-k", "dir").attr("x", DIR_X).attr("y", downY).text(J.down);
    });

    // The last value of each strip, beside its end, in two short lines, kept inside the strip.
    const endLabel = (y, v, top, bot, e) => {
      const cy = Math.max(top + 12, Math.min(bot - 18, y(v)));
      const t = svg.append("text").attr("data-k", "end").attr("x", xEnd + 9).attr("y", cy + 1);
      t.append("tspan").attr("class", "k-value k-halo").attr("x", xEnd + 9).text(e.value);
      t.append("tspan").attr("class", "k-label k-halo").attr("x", xEnd + 9).attr("dy", 16).text(e.unit);
    };
    endLabel(ys, last.dS, s1Top, s1Bot, endS);
    endLabel(yr, last.dR, s2Top, s2Bot, endR);
    svg.append("circle").attr("class", SEL.mark).attr("cx", xEnd).attr("cy", ys(last.dS)).attr("r", 3);
    svg.append("circle").attr("class", last.out ? "lag-mark-out" : RATE.mark).attr("cx", xEnd).attr("cy", yr(last.dR)).attr("r", 3.5);

    // The latest month: one label at the top right with a faint guide through both ends (only at rest).
    const guide = svg.append("line").attr("stroke", COLORS.context).attr("stroke-width", 1).attr("stroke-dasharray", "2 3")
      .attr("x1", xEnd).attr("x2", xEnd).attr("y1", h1 + 6).attr("y2", s2Bot);
    const monthLabel = svg.append("text").attr("class", "k-label k-halo").attr("x", W).attr("y", h1)
      .attr("text-anchor", "end").text(monthText);
    const dotS = svg.append("circle").attr("class", SEL.mark).attr("r", 4);
    const dotR = svg.append("circle").attr("r", 4.5);

    const state = ro?.state();
    ro?.destroy();
    ro = chartReadout({
      svg: sv, readout, x, points: months,
      plot: { left: L, right: R, top: s1Top, bottom: s2Bot },
      hit: { left: 0, right: W, top: 0, bottom: H },
      label: fill(J.aria, { first: fmt.month(i0), last: monthText, lag: LAG, span: SPAN }),
      render: reading,
      mark: (i, st) => {
        const r = byI.get(i);
        dotS.attr("cx", x(i)).attr("cy", ys(r.dS));
        dotR.attr("cx", x(i)).attr("cy", yr(r.dR)).attr("class", r.out ? "lag-mark-out" : RATE.mark);
        const idle = st === "idle";
        guide.style("display", idle ? null : "none");
        monthLabel.style("display", idle ? null : "none");
      },
      state,
    });
    // The labels of the lower strip stay above the month crosshair (paper halo), so it does not cross them.
    sv.append(rName.node());
    for (const t of outLabel) sv.append(t.node());
    ready(box);
  };
  draw();
  onResize(box, draw);
}
