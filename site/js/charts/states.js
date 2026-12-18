// Screen 3: each state's rate 12 months ago and now, sorted by the change. Dot area shows the
// loan book; a dot ring marks rises above the state's own normal range.
import { S, fmt, fill, classFill, groupLabel, load, tip, table, segmented, onResize, ready } from "../lib.js";

export async function render(el, d3) {
  const [st, labels] = await Promise.all([load("states.json"), load("labels.json")]);
  let group = "Total";

  function draw() {
    tip.hide();
    const rows = Object.entries(st.states).map(([uf, v]) => ({ uf, name: labels.uf[uf].name, ...v[group] }))
      .sort((a, b) => b.d - a.d);
    const W = el.clientWidth;
    const narrow = W < 560;
    const rowH = 24;
    const m = { t: 28, r: narrow ? 52 : 70, b: narrow ? 46 : 28, l: narrow ? 44 : 150 };
    const H = m.t + m.b + rows.length * rowH;
    const x = d3.scaleLinear().domain([0, d3.max(rows, (d) => Math.max(d.rate, d.prev_rate)) * 1.06]).nice().range([m.l, W - m.r]);
    const r = d3.scaleSqrt().domain([0, d3.max(Object.values(st.states), (v) => v.Total.share)]).range([2.5, narrow ? 10 : 13]);
    const svg = d3.create("svg").attr("viewBox", `0 0 ${W} ${H}`).attr("role", "img").attr("aria-label", S.s3.chart_label);
    svg.append("g").attr("class", "grid").attr("transform", `translate(0,${m.t - 6})`)
      .call(d3.axisTop(x).ticks(narrow ? 4 : 6).tickSize(-(H - m.t - m.b + 6)).tickFormat(""));
    svg.append("g").attr("class", "axis").attr("transform", `translate(0,${m.t - 6})`)
      .call(d3.axisTop(x).ticks(narrow ? 4 : 6).tickFormat((v) => fmt.num(v, 0) + "%")).call((g) => g.select(".domain").remove());
    svg.append("text").attr("class", "lbl-muted").attr("x", W - m.r + 8).attr("y", m.t - 12).text("p.p.".replace("p.p.", S.common.pp));
    const g = svg.selectAll("g.row").data(rows).join("g").attr("class", "row")
      .attr("transform", (d, i) => `translate(0,${m.t + i * rowH + rowH / 2})`);
    g.append("text").attr("class", "lbl").attr("x", m.l - 10).attr("y", 4).attr("text-anchor", "end").text((d) => (narrow ? d.uf : d.name));
    g.append("line").attr("x1", (d) => x(d.prev_rate)).attr("x2", (d) => x(d.rate)).attr("stroke", "#B9B1A2").attr("stroke-width", 2);
    g.append("circle").attr("cx", (d) => x(d.prev_rate)).attr("r", 3.5).attr("fill", "#F5F2EB").attr("stroke", "#57534B").attr("stroke-width", 1.5);
    g.append("circle").attr("cx", (d) => x(d.rate)).attr("r", (d) => r(d.share)).attr("fill", (d) => classFill(d.d))
      .attr("stroke", (d) => (d.above_range ? "#1C1B18" : "#F5F2EB")).attr("stroke-width", (d) => (d.above_range ? 2 : 1.5));
    g.append("text").attr("class", "lbl-strong").attr("x", W - m.r + 8).attr("y", 4).text((d) => fmt.signed(d.d));
    // Legend under the chart; items wrap to a second line when the screen is narrow.
    const lg = svg.append("g").attr("transform", `translate(${narrow ? 6 : m.l},${H - (narrow ? 30 : 8)})`);
    const items = [
      [{ r: 3.5, fill: "#F5F2EB", stroke: "#57534B", sw: 1.5 }, S.s3.before],
      [{ r: 5, fill: "#C75530", stroke: "none", sw: 0 }, S.s3.now],
      [{ r: 5, fill: "#C75530", stroke: "#1C1B18", sw: 2 }, S.common.above_mark],
    ];
    let lx = 0, ly = 0;
    const maxW = W - (narrow ? 12 : m.l);
    for (const [c, text] of items) {
      const w = 12 + text.length * 6.7 + 18;
      if (lx > 0 && lx + w > maxW) { lx = 0; ly += 18; }
      lg.append("circle").attr("cx", lx).attr("cy", ly).attr("r", c.r).attr("fill", c.fill).attr("stroke", c.stroke).attr("stroke-width", c.sw);
      lg.append("text").attr("class", "lbl-muted").attr("x", lx + 9).attr("y", ly + 4).text(text);
      lx += w;
    }
    // Row hit areas.
    g.append("rect").attr("class", "hit").attr("x", 0).attr("y", -rowH / 2).attr("width", W).attr("height", rowH)
      .on("pointerenter", (ev, d) => {
        tip.show(null, [
          { cls: "tip-value", text: `${fmt.pct(d.rate)}  (${fmt.pp(d.d)})` },
          { cls: "tip-name", text: `${d.name} · ${groupLabel(group)}` },
          { text: fill(S.common.year_before, { value: fmt.pct(d.prev_rate) }) },
          { text: fill(S.common.range, { lo: fmt.signed(d.band_lo_pp), hi: fmt.signed(d.band_hi_pp) }) },
          { text: `${fill(S.common.portfolio, { value: fmt.money(d.portfolio) })} (${fill(S.common.share, { value: fmt.frac(d.share, 1) })})` },
          ...(d.above_range ? [{ cls: "tip-flag", text: S.common.above_mark }] : []),
        ], { x: ev.clientX, y: ev.clientY });
      })
      .on("pointerleave", () => tip.hide());
    el.replaceChildren(svg.node());
    ready(el);
    table(document.querySelector('[data-table-for="states"]'), null,
      [S.s1.col_state, S.s1.col_prev, S.s1.col_rate, S.s1.col_change, S.s1.col_portfolio],
      rows.map((d) => [d.name, fmt.pct(d.prev_rate), fmt.pct(d.rate), fmt.signed(d.d), fmt.money(d.portfolio)]));
  }

  segmented("states", "group", (v) => { group = v; draw(); });
  draw();
  onResize(el, draw);
}
