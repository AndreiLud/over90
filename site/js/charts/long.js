// Screen 1: the whole history of the rate (country, individuals, businesses) with the periods,
// up to five events and a thin strip with the Selic target and unemployment on the same time axis.
import { S, fmt, COLORS, load, tip, table, onResize, ready, hoverable, monthDate, monthKey, movingAverage,
  periodBands, eventMarks, eventsIn, periodLabel, eventLabel } from "../lib.js";

export async function render(el, d3) {
  const [hist, per, facts] = await Promise.all([load("history.json"), load("periods.json"), load("facts.json")]);
  const record = facts.national.total.record && facts.national.total.record.is_series_high;
  const toggle = document.querySelector('[data-ma="long"]');
  let smooth = false;
  const groups = [
    { key: "Total", name: S.brasil.series_total, color: COLORS.Total, width: 2.5 },
    { key: "PF", name: S.common.pf, color: COLORS.PF, width: 1.75 },
    { key: "PJ", name: S.common.pj, color: COLORS.PJ, width: 1.75 },
  ];
  const months = hist.national.Total.map((r) => r[0]);
  const rateOf = (key) => {
    const raw = hist.national[key].map((r) => r[1]);
    return smooth ? movingAverage(raw, 12) : raw;
  };
  const macro = {
    selic: new Map(hist.macro.selic.map(([m, v]) => [m, v])),
    unemployment: new Map(hist.macro.unemployment.map(([m, v]) => [m, v])),
  };
  const periodOf = (key) => per.periods.find((p) => p.start <= key && key <= p.end);

  function draw() {
    tip.hideWithin(el);
    const W = el.clientWidth;
    const narrow = W < 560;
    const m = { t: 8, r: narrow ? 120 : 128, b: 22, l: 34 };
    const H = narrow ? 300 : 360;
    const SH = 74;
    const totalH = H + 18 + SH + 24;
    const x = d3.scaleTime().domain([monthDate(months[0]), monthDate(months.at(-1))]).range([m.l, W - m.r]);
    const series = groups.map((g) => ({ ...g, values: rateOf(g.key) }));
    const maxV = d3.max(series, (s) => d3.max(s.values, (v) => v ?? 0));
    const y = d3.scaleLinear().domain([0, maxV * 1.08]).nice(4).range([H - m.b, m.t + 72]);
    const svg = d3.create("svg").attr("viewBox", `0 0 ${W} ${totalH}`).attr("role", "img").attr("aria-label", S.brasil.chart_label);
    const back = svg.append("g");
    periodBands(back, x, m.t, H - m.b, per.periods);
    periodBands(back, x, H + 18, H + 18 + SH, per.periods, { labels: false });
    svg.append("g").attr("class", "grid").attr("transform", `translate(${m.l},0)`)
      .call(d3.axisLeft(y).ticks(4).tickSize(-(W - m.l - m.r)).tickFormat(""));
    svg.append("g").attr("class", "axis").attr("transform", `translate(${m.l},0)`)
      .call(d3.axisLeft(y).ticks(4).tickFormat((v) => fmt.num(v, 0) + "%")).call((g) => g.select(".domain").remove());
    const shown = eventMarks(svg.append("g"), x, m.t + 10, H - m.b, per.events, { narrow });
    const line = (vals) => d3.line().defined((d, i) => vals[i] != null).x((d, i) => x(monthDate(months[i]))).y((d, i) => y(vals[i]))(months);
    for (const s of series) {
      svg.append("path").attr("class", "series").attr("fill", "none").attr("stroke", s.color).attr("stroke-width", s.width).attr("d", line(s.values));
    }
    // Direct labels at the end, kept apart.
    const ends = series.map((s) => ({ s, v: s.values.at(-1), yy: y(s.values.at(-1)) })).sort((a, b) => a.yy - b.yy);
    for (let i = 1; i < ends.length; i++) {
      const gap = ends[i - 1].s.key === "Total" && record ? 40 : 28;
      if (ends[i].yy - ends[i - 1].yy < gap) ends[i].yy = ends[i - 1].yy + gap;
    }
    for (const e of ends) {
      svg.append("circle").attr("cx", x(monthDate(months.at(-1)))).attr("cy", y(e.v)).attr("r", 3.5).attr("fill", e.s.color);
      const t = svg.append("text").attr("class", e.s.key === "Total" ? "lbl-strong" : "lbl").attr("x", W - m.r + 8).attr("y", e.yy - 2);
      t.append("tspan").text(e.s.name);
      t.append("tspan").attr("x", W - m.r + 8).attr("dy", 13).text(fmt.pct(e.v));
      if (e.s.key === "Total" && record && !smooth) t.append("tspan").attr("class", "lbl-muted").attr("x", W - m.r + 8).attr("dy", 13).text(S.brasil.record_tag);
    }
    // Peak of the country line, if it is not the last month.
    const tot = series[0].values;
    const peakI = d3.maxIndex(tot);
    if (peakI < tot.length - 1) {
      const px = x(monthDate(months[peakI])), py = y(tot[peakI]);
      svg.append("circle").attr("cx", px).attr("cy", py).attr("r", 3).attr("fill", COLORS.Total);
      svg.append("text").attr("class", "lbl-muted").attr("x", px).attr("y", py - 8).attr("text-anchor", "middle")
        .text(`${S.common.peak} ${fmt.pct(tot[peakI])}`);
    }
    // Macro strip: Selic target and unemployment, same time axis, one % scale.
    const ys = d3.scaleLinear().domain([0, d3.max([...macro.selic.values(), ...macro.unemployment.values()]) * 1.1])
      .range([H + 18 + SH, H + 18 + 6]);
    svg.append("text").attr("class", "lbl-muted").attr("x", m.l).attr("y", H + 14).text(S.brasil.macro_title);
    svg.append("g").attr("class", "axis").attr("transform", `translate(${m.l},0)`)
      .call(d3.axisLeft(ys).tickValues([0, Math.floor(ys.domain()[1] / 5) * 5]).tickFormat((v) => fmt.num(v, 0) + "%"))
      .call((g) => g.select(".domain").remove());
    const mline = (map) => d3.line().defined((k) => map.has(k)).x((k) => x(monthDate(k))).y((k) => ys(map.get(k)))(months);
    const macroSeries = [["selic", S.brasil.selic, "#57534B", null], ["unemployment", S.brasil.unemployment, "#9B9488", "4 3"]];
    for (const [key, name, color, dash] of macroSeries) {
      svg.append("path").attr("fill", "none").attr("stroke", color).attr("stroke-width", 1.5)
        .attr("stroke-dasharray", dash).attr("d", mline(macro[key]));
    }
    const macroEnds = macroSeries.map(([key, name]) => ({ name, v: macro[key].get(months.at(-1)), yy: ys(macro[key].get(months.at(-1)) ?? 0) }))
      .sort((a, b) => a.yy - b.yy);
    for (let i = 1; i < macroEnds.length; i++) if (macroEnds[i].yy - macroEnds[i - 1].yy < 12) macroEnds[i].yy = macroEnds[i - 1].yy + 12;
    for (const e of macroEnds) {
      if (e.v == null) continue;
      svg.append("text").attr("class", "lbl-muted").attr("x", W - m.r + 8).attr("y", e.yy + 4).text(`${e.name} ${fmt.pct(e.v, e.name === S.brasil.selic ? 2 : 1)}`);
    }
    svg.append("g").attr("class", "axis").attr("transform", `translate(0,${H + 18 + SH})`)
      .call(d3.axisBottom(x).ticks(d3.timeYear.every(narrow ? 2 : 1)).tickFormat(d3.timeFormat("%Y")))
      .call((g) => g.select(".domain").remove());
    // Crosshair and tooltip.
    const cross = svg.append("line").attr("class", "crosshair").attr("y1", m.t).attr("y2", H + 18 + SH).attr("visibility", "hidden");
    const hit = svg.append("rect").attr("class", "hit").attr("x", m.l).attr("y", m.t).attr("width", W - m.l - m.r)
      .attr("height", H + 18 + SH - m.t).attr("tabindex", 0).attr("aria-label", S.brasil.cross_hint)
      .attr("role", "slider").attr("aria-valuemin", 0).attr("aria-valuemax", months.length - 1)
      .attr("aria-valuenow", months.length - 1).attr("aria-valuetext", fmt.monthLong(months.at(-1)));
    let idx = months.length - 1;
    const show = (i, point) => {
      idx = Math.max(0, Math.min(months.length - 1, i));
      const key = months[idx];
      hit.attr("aria-valuenow", idx).attr("aria-valuetext", fmt.monthLong(key));
      const cx = x(monthDate(key));
      cross.attr("x1", cx).attr("x2", cx).attr("visibility", "visible");
      const p = periodOf(key);
      const lines = [{ cls: "tip-name", text: `${fmt.monthLong(key)}${p ? " · " + periodLabel(p) : ""}` }];
      for (const s of series) if (s.values[idx] != null) lines.push({ text: `${s.name}: ${fmt.pct(s.values[idx])}`, color: s.key === "Total" ? "#F5F2EB" : s.color });
      if (macro.selic.has(key)) lines.push({ text: `${S.brasil.selic}: ${fmt.pct(macro.selic.get(key), 2)}` });
      if (macro.unemployment.has(key)) lines.push({ text: `${S.brasil.unemployment}: ${fmt.pct(macro.unemployment.get(key))}` });
      for (const e of eventsIn(per.events, key)) lines.push({ cls: "tip-flag", text: eventLabel(e) });
      tip.show(hit.node(), lines, point || { x: hit.node().getBoundingClientRect().left + cx - m.l, y: hit.node().getBoundingClientRect().top + 40 });
    };
    const fromEvent = (ev) => {
      const [mx] = d3.pointer(ev, svg.node());
      const date = x.invert(mx);
      return d3.bisector((k) => monthDate(k)).center(months, date);
    };
    hoverable(hit, (ev) => show(fromEvent(ev), { x: ev.clientX, y: ev.clientY }));
    hit.on("pointerleave.cross", () => cross.attr("visibility", "hidden"));
    hit.on("keydown", (ev) => {
      if (ev.key === "ArrowLeft" || ev.key === "ArrowRight") { ev.preventDefault(); show(idx + (ev.key === "ArrowLeft" ? -1 : 1)); }
    });
    hit.on("focus", () => show(idx)).on("blur", () => { tip.hide(); cross.attr("visibility", "hidden"); });
    el.replaceChildren(svg.node());
    if (narrow && shown.length) {
      const ol = document.createElement("ol");
      ol.className = "event-key";
      for (const e of shown) { const li = document.createElement("li"); li.textContent = `${fmt.monthShort(e.start_date.slice(0, 7))}: ${eventLabel(e)}`; ol.append(li); }
      el.append(ol);
    }
    ready(el);
    table(document.querySelector('[data-table-for="long"]'), null,
      [S.common.month, S.brasil.series_total, S.common.pf, S.common.pj, S.brasil.selic, S.brasil.unemployment],
      months.map((k, i) => [fmt.monthShort(k), ...series.map((s) => (s.values[i] == null ? "" : fmt.pct(s.values[i]))),
        macro.selic.has(k) ? fmt.pct(macro.selic.get(k), 2) : "", macro.unemployment.has(k) ? fmt.pct(macro.unemployment.get(k)) : ""]).reverse());
  }

  if (toggle) toggle.addEventListener("change", () => { smooth = toggle.checked; draw(); });
  draw();
  onResize(el, draw);
}
