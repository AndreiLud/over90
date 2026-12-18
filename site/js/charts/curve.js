// Screen 2: monthly rate of individuals (PF) and businesses (PJ) over 36 months, with the
// normal range of the level and the January 2025 accounting change.
import { S, fmt, fill, COLORS, load, tip, table, segmented, onResize, ready } from "../lib.js";

export async function render(el, d3) {
  const data = await load("national.json");
  const cols = data.columns;
  const idx = (c) => cols.indexOf(c);
  let measure = "over90";
  const series = ["PF", "PJ", "Total"].map((g) => ({
    g, rows: data.series[g].map((r) => ({ m: r[0], date: new Date(`${r[0]}-01T12:00:00`), rate: r[idx("rate")],
      lo: r[idx("range_lo")], hi: r[idx("range_hi")], early: r[idx("rate_1590")] })) }));
  const name = (g) => (g === "PF" ? S.common.pf : g === "PJ" ? S.common.pj : S.s8.brasil);
  const caption = document.querySelector('[data-caption="curve"]');
  const startEnd = { start: fmt.monthShort(series[0].rows[0].m), end: fmt.monthShort(series[0].rows.at(-1).m) };

  function draw() {
    tip.hide();
    const W = el.clientWidth;
    const H = W < 560 ? 320 : 380;
    const m = { t: 16, r: W < 560 ? 104 : 136, b: 30, l: 36 };
    const val = (d) => (measure === "over90" ? d.rate : d.early);
    const all = series.flatMap((s) => s.rows.flatMap((d) => measure === "over90" ? [d.rate, d.hi] : [d.early]));
    const x = d3.scaleTime().domain(d3.extent(series[0].rows, (d) => d.date)).range([m.l, W - m.r]);
    const y = d3.scaleLinear().domain([0, d3.max(all) * 1.08]).nice().range([H - m.b, m.t]);
    const svg = d3.create("svg").attr("viewBox", `0 0 ${W} ${H}`).attr("role", "img")
      .attr("aria-label", S.s2.chart_label).attr("tabindex", 0);
    svg.append("g").attr("class", "grid").attr("transform", `translate(${m.l},0)`)
      .call(d3.axisLeft(y).ticks(5).tickSize(-(W - m.l - m.r)).tickFormat(""));
    svg.append("g").attr("class", "axis").attr("transform", `translate(${m.l},0)`)
      .call(d3.axisLeft(y).ticks(5).tickFormat((v) => fmt.num(v, 0) + "%")).call((g) => g.select(".domain").remove());
    const ticks = x.ticks(W < 560 ? 4 : 7);
    svg.append("g").attr("class", "axis").attr("transform", `translate(0,${H - m.b})`)
      .call(d3.axisBottom(x).tickValues(ticks).tickFormat((d) => fmt.monthShort(d3.timeFormat("%Y-%m")(d))));
    // Accounting change.
    const brk = new Date(`${data.break_month}-01T12:00:00`);
    if (brk >= x.domain()[0]) {
      svg.append("line").attr("x1", x(brk)).attr("x2", x(brk)).attr("y1", m.t).attr("y2", H - m.b)
        .attr("stroke", COLORS.muted).attr("stroke-width", 1);
      svg.append("text").attr("class", "lbl-muted").attr("x", x(brk) + 4).attr("y", m.t + 10).text(S.s2.break);
    }
    // Normal range bands (over 90 only).
    if (measure === "over90") {
      for (const s of series.filter((s) => s.g !== "Total")) {
        const rows = s.rows.filter((d) => d.lo != null && d.hi != null);
        svg.append("path").attr("fill", COLORS[s.g]).attr("fill-opacity", 0.13)
          .attr("d", d3.area().x((d) => x(d.date)).y0((d) => y(d.lo)).y1((d) => y(d.hi)).curve(d3.curveMonotoneX)(rows));
      }
    }
    // Lines and end labels.
    const ends = [];
    for (const s of series) {
      svg.append("path").attr("fill", "none").attr("stroke", COLORS[s.g]).attr("stroke-width", s.g === "Total" ? 1.25 : 2.25)
        .attr("stroke-opacity", s.g === "Total" ? 0.7 : 1)
        .attr("d", d3.line().x((d) => x(d.date)).y((d) => y(val(d))).curve(d3.curveMonotoneX)(s.rows));
      const last = s.rows.at(-1);
      ends.push({ g: s.g, y: y(val(last)), name: name(s.g), value: fmt.pct(val(last)) });
      svg.append("circle").attr("cx", x(last.date)).attr("cy", y(val(last))).attr("r", 3.5)
        .attr("fill", COLORS[s.g]).attr("stroke", "#F5F2EB").attr("stroke-width", 2);
    }
    // End labels on two lines (name, value), kept at least 28 px apart.
    ends.sort((a, b) => a.y - b.y);
    for (let i = 1; i < ends.length; i++) ends[i].y = Math.max(ends[i].y, ends[i - 1].y + 28);
    for (const e of ends) {
      const t = svg.append("text").attr("class", e.g === "Total" ? "lbl-muted" : "lbl-strong").attr("x", W - m.r + 8).attr("y", e.y - 2);
      t.append("tspan").text(e.name);
      t.append("tspan").attr("x", W - m.r + 8).attr("dy", 13).text(e.value);
    }
    // Crosshair and tooltip: pointer and arrow keys.
    const months = series[0].rows;
    const cross = svg.append("line").attr("class", "crosshair").attr("y1", m.t).attr("y2", H - m.b).attr("visibility", "hidden");
    let current = months.length - 1;
    const showAt = (i, pt) => {
      current = Math.max(0, Math.min(months.length - 1, i));
      const d = months[current];
      cross.attr("x1", x(d.date)).attr("x2", x(d.date)).attr("visibility", "visible");
      const lines = [{ cls: "tip-name", text: fmt.monthLong(d.m) }];
      for (const s of series) lines.push({ color: COLORS[s.g], text: `${fmt.pct(val(s.rows[current]))}  ${name(s.g)}` });
      const rect = svg.node().getBoundingClientRect();
      tip.show(svg.node(), lines, pt || { x: rect.left + (x(d.date) / W) * rect.width, y: rect.top + 20 });
    };
    svg.append("rect").attr("class", "hit").attr("x", m.l).attr("y", m.t).attr("width", W - m.l - m.r).attr("height", H - m.t - m.b)
      .on("pointermove", (ev) => {
        const [px] = d3.pointer(ev);
        const i = d3.bisectCenter(months.map((d) => +d.date), +x.invert(px));
        showAt(i, { x: ev.clientX, y: ev.clientY });
      })
      .on("pointerleave", () => { cross.attr("visibility", "hidden"); tip.hide(); });
    svg.on("keydown", (ev) => {
      if (ev.key === "ArrowLeft" || ev.key === "ArrowRight") {
        ev.preventDefault();
        showAt(current + (ev.key === "ArrowRight" ? 1 : -1));
      }
    }).on("focus", () => showAt(current)).on("blur", () => { cross.attr("visibility", "hidden"); tip.hide(); });
    el.replaceChildren(svg.node());
    ready(el);
    if (caption) caption.textContent = fill(measure === "over90" ? S.s2.caption : S.s2.caption_early, startEnd);
    table(document.querySelector('[data-table-for="curve"]'), null,
      [S.s2.col_month, name("PF"), name("PJ"), name("Total")],
      months.map((d, i) => [fmt.monthShort(d.m), ...series.map((s) => fmt.pct(val(s.rows[i]), 2))]));
  }

  segmented("curve", "measure", (v) => { measure = v; draw(); });
  draw();
  onResize(el, draw);
}
