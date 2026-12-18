// Chapter 7, juros: two thin strips on one time axis, with no dual axis. On top, in ink, the 12-month change
// of the Selic target shifted forward by the best lag (facts.associations.selic.total.best_lag) and cut at the
// last data month; below, in red, the 12-month change of the national delinquency rate. Each strip has its
// own scale around a marked zero, with the words "sobe" and "cai" inside it, just above and below the zero,
// and the last value as a direct label at the line end. The changes that cross the accounting rule
// (history.json excluded_first to excluded_last) are a grey dashed line, labelled once over the lower strip,
// and stay out of the calculation; the only hatch is the one of the period ruler (the new rule itself).
// Readout: the latest month by default, any month after a click, a tap or the arrows (tip on hover).
// The table under "Ver os dados em tabela" lists both changes month by month.
import { S, fmt, fill, load, fontsReady, textWidth, mi, yearAxis, periodRuler, periodNameAt,
  chartReadout, dataTable, COLORS, NARROW, ready, onResize } from "../lib.js";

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
        { key: COLORS.ink, label: fill(J.ro_selic, { month: fmt.month(r.si) }),
          value: fmt.move(r.dS, { d: fmt.selicDecimals(r.dS) }), note: fromTo(r.s0, r.s1, (v) => fmt.selic(v)) },
        { key: r.out ? COLORS.ink2 : COLORS.red, dash: r.out, label: J.ro_rate,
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
    const svg = d3.create("svg").attr("class", "k-svg").attr("viewBox", `0 0 ${W} 600`);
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

    // Strip names with their key stroke.
    const key = (y, color) => svg.append("line").attr("x1", 0).attr("x2", 16).attr("y1", y - 4.5).attr("y2", y - 4.5)
      .attr("stroke", color).attr("stroke-width", 2.5);
    key(h1, COLORS.ink);
    if (oneRow) {
      svg.append("text").attr("class", "k-label-hi").attr("x", keyW).attr("y", h1).text(nameText);
      svg.append("text").attr("class", "k-label").attr("x", keyW + tw(nameText, "k-label-hi") + nameGap).attr("y", h1).text(subText);
    } else {
      nameLines.forEach((t, j) => svg.append("text").attr("class", "k-label-hi").attr("x", keyW).attr("y", h1 + LH * j).text(t));
      subLines.forEach((t, j) => svg.append("text").attr("class", "k-label").attr("x", keyW)
        .attr("y", h1 + LH * (nameLines.length + j)).text(t));
    }
    key(h2, COLORS.red);
    const rName = svg.append("text").attr("class", "k-label-hi k-halo").attr("x", keyW).attr("y", h2).text(J.rate_name);
    // Label of the months out of the calculation, centred over them, clear of the strip name.
    const outLabel = [];
    if (outLines.length) {
      const bw = Math.max(...outLines.map((t) => tw(t, "k-tick")));
      const mid = (x(xFirst - 0.5) + x(Math.min(xLast, iEnd) + 0.5)) / 2;
      const ox = Math.max(outFrom, Math.min(mid - bw / 2, W - bw));
      outLines.forEach((t, j) => outLabel.push(svg.append("text").attr("class", "k-tick k-halo").attr("data-k", "out")
        .attr("x", ox).attr("y", h2 + OLH * j).text(t)));
    }

    // Lines: Selic in ink; delinquency in red; the changes that cross the rule in grey dashes.
    const line = (y, k) => d3.line().curve(d3.curveMonotoneX).x((d) => x(d.i)).y((d) => y(d[k]));
    svg.append("path").attr("class", "k-line").attr("data-series", "selic").attr("fill", "none").attr("stroke", COLORS.ink)
      .attr("stroke-width", 2).attr("stroke-linejoin", "round").attr("d", line(ys, "dS")(rows));
    const outRows = rows.filter((d) => d.i >= xFirst - 1 && d.i <= xLast + 1);
    if (outRows.length) {
      svg.append("path").attr("class", "k-line").attr("data-series", "out").attr("fill", "none").attr("stroke", COLORS.ink2)
        .attr("stroke-width", 1.75).attr("stroke-dasharray", "4 3").attr("d", line(yr, "dR")(outRows));
    }
    svg.append("path").attr("class", "k-line k-line-hi").attr("data-series", "rate").attr("fill", "none")
      .attr("stroke", COLORS.red).attr("stroke-width", 2.25).attr("stroke-linejoin", "round").attr("stroke-linecap", "round")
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
    svg.append("circle").attr("cx", xEnd).attr("cy", ys(last.dS)).attr("r", 3).attr("fill", COLORS.ink);
    svg.append("circle").attr("cx", xEnd).attr("cy", yr(last.dR)).attr("r", 3.5).attr("fill", last.out ? COLORS.ink2 : COLORS.red);

    // The latest month: one label at the top right with a faint guide through both ends (only at rest).
    const guide = svg.append("line").attr("stroke", COLORS.context).attr("stroke-width", 1).attr("stroke-dasharray", "2 3")
      .attr("x1", xEnd).attr("x2", xEnd).attr("y1", h1 + 6).attr("y2", s2Bot);
    const monthLabel = svg.append("text").attr("class", "k-label k-halo").attr("x", W).attr("y", h1)
      .attr("text-anchor", "end").text(monthText);
    const dotS = svg.append("circle").attr("r", 4).attr("fill", COLORS.ink).attr("stroke", COLORS.paper).attr("stroke-width", 2);
    const dotR = svg.append("circle").attr("r", 4.5).attr("stroke-width", 2);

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
        dotR.attr("cx", x(i)).attr("cy", yr(r.dR))
          .attr("fill", r.out ? COLORS.paper : COLORS.red).attr("stroke", r.out ? COLORS.ink2 : COLORS.paper);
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
