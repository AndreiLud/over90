// Screen: share of the eligible segments that were on the watch list, month by month, with the
// periods behind. Only the peak and the last month are annotated.
import { S, fmt, load, tip, table, onResize, ready, hoverable, monthDate, periodBands, periodLabel } from "../lib.js";

export async function render(el, d3) {
  const per = await load("periods.json");
  const rows = per.watch_list.map(([month, eligible, flagged, share, cross]) => ({ month, eligible, flagged, share, cross }));
  const periodOf = (key) => per.periods.find((p) => p.start <= key && key <= p.end);

  function draw() {
    tip.hideWithin(el);
    const W = el.clientWidth;
    const narrow = W < 560;
    const m = { t: 36, r: narrow ? 70 : 100, b: 24, l: 36 };
    const H = 280;
    const x = d3.scaleTime().domain([monthDate(rows[0].month), monthDate(rows.at(-1).month)]).range([m.l, W - m.r]);
    const y = d3.scaleLinear().domain([0, Math.max(0.6, d3.max(rows, (r) => r.share))]).nice(3).range([H - m.b, m.t]);
    const svg = d3.create("svg").attr("viewBox", `0 0 ${W} ${H}`).attr("role", "img").attr("aria-label", S.lista.chart_label);
    periodBands(svg.append("g"), x, m.t - 14, H - m.b, per.periods.filter((p) => p.end >= rows[0].month), { from: per.periods[0].end >= rows[0].month ? 1 : 0 });
    svg.append("text").attr("class", "lbl-muted").attr("x", m.l + 4).attr("y", y(y.domain()[1]) + 12).text(S.lista.axis_unit);
    svg.append("g").attr("class", "axis").attr("transform", `translate(${m.l},0)`)
      .call(d3.axisLeft(y).ticks(3).tickFormat((v) => fmt.frac(v))).call((g) => g.select(".domain").remove());
    svg.append("g").attr("class", "axis").attr("transform", `translate(0,${H - m.b})`)
      .call(d3.axisBottom(x).ticks(d3.timeYear.every(narrow ? 2 : 1)).tickFormat(d3.timeFormat("%Y"))).call((g) => g.select(".domain").remove());
    const line = d3.line().x((r) => x(monthDate(r.month))).y((r) => y(r.share));
    svg.append("path").attr("fill", "none").attr("stroke", "#C75530").attr("stroke-width", 2.25)
      .attr("d", line.defined((r, i) => !r.cross || (rows[i - 1] && !rows[i - 1].cross))(rows));
    svg.append("path").attr("fill", "none").attr("stroke", "#C75530").attr("stroke-width", 2).attr("stroke-dasharray", "4 3")
      .attr("d", d3.line().defined((r, i) => r.cross || (rows[i + 1] && rows[i + 1].cross)).x((r) => x(monthDate(r.month))).y((r) => y(r.share))(rows));
    const peak = rows.filter((r) => !r.cross).reduce((a, b) => (b.share > a.share ? b : a));
    const last = rows.at(-1);
    for (const [r, label, isLast] of [[peak, S.lista.peak, false], [last, S.lista.now, true]]) {
      const px = x(monthDate(r.month)), py = y(r.share);
      svg.append("circle").attr("cx", px).attr("cy", py).attr("r", 4).attr("fill", "#C75530");
      const t = svg.append("text").attr("class", "lbl-strong").attr("x", px + 8).attr("y", isLast ? py - 2 : py + 4);
      t.append("tspan").text(`${label} ${fmt.monthShort(r.month)}`);
      t.append("tspan").attr("x", isLast ? px + 8 : null).attr("dy", isLast ? 13 : null).text(isLast ? fmt.frac(r.share, 1) : ` ${fmt.frac(r.share, 1)}`);
    }
    const hit = svg.append("rect").attr("class", "hit").attr("x", m.l).attr("y", m.t).attr("width", W - m.l - m.r).attr("height", H - m.t - m.b);
    hoverable(hit, (ev) => {
      const [mx] = d3.pointer(ev, svg.node());
      const r = rows[d3.bisector((d) => monthDate(d.month)).center(rows, x.invert(mx))];
      const p = periodOf(r.month);
      tip.show(ev.currentTarget, [{ cls: "tip-value", text: fmt.frac(r.share) },
        { cls: "tip-name", text: `${fmt.monthLong(r.month)}${p ? " · " + periodLabel(p) : ""}` },
        { text: S.lista.tip_count.replace("{flagged}", fmt.num(r.flagged, 0)).replace("{eligible}", fmt.num(r.eligible, 0)) }],
        { x: ev.clientX, y: ev.clientY });
    });
    el.replaceChildren(svg.node());
    ready(el);
    table(document.querySelector('[data-table-for="watchlist"]'), null, [S.common.month, S.lista.col_flagged, S.lista.col_eligible, S.lista.col_share],
      [...rows].reverse().map((r) => [fmt.monthShort(r.month), fmt.num(r.flagged, 0), fmt.num(r.eligible, 0), fmt.frac(r.share, 1)]));
  }

  draw();
  onResize(el, draw);
}
