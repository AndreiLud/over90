// Screen 7: would the attention rule have worked? Share of flagged segments whose rate was
// higher 12 months later, for the rule, the naive baseline and the 15-to-90-day signal,
// against the share of all eligible segments that worsened (chance). Bars: 90% intervals.
import { S, fmt, load, tip, table, onResize, ready } from "../lib.js";

export async function render(el, d3) {
  const facts = await load("facts.json");
  const bt = facts.backtest.main;
  const ci = bt.ci.metrics;
  const rows = [
    { k: "base", label: S.s7.base, v: ci.base_rate, cov: null, color: "#57534B" },
    { k: "rule", label: S.s7.rule, v: ci.precision_rule, cov: bt.rule.coverage, color: "#C75530" },
    { k: "baseline", label: S.s7.baseline, v: ci.precision_baseline, cov: bt.baseline.coverage, color: "#7F42A6" },
    { k: "leading", label: S.s7.leading, v: ci.precision_leading, cov: bt.leading.coverage, color: "#11957C" },
  ];

  function draw() {
    tip.hide();
    const W = el.clientWidth;
    const narrow = W < 560;
    const m = { t: 30, r: 64, b: 10, l: narrow ? 128 : 220 };
    const rowH = 44;
    const H = m.t + rows.length * rowH + m.b;
    const x = d3.scaleLinear().domain([0, 1]).range([m.l, W - m.r]);
    const svg = d3.create("svg").attr("viewBox", `0 0 ${W} ${H}`).attr("role", "img").attr("aria-label", S.s7.chart_label);
    svg.append("g").attr("class", "grid").attr("transform", `translate(0,${m.t - 8})`)
      .call(d3.axisTop(x).ticks(5).tickSize(-(rows.length * rowH + 8)).tickFormat(""));
    svg.append("g").attr("class", "axis").attr("transform", `translate(0,${m.t - 8})`)
      .call(d3.axisTop(x).ticks(5).tickFormat((v) => fmt.frac(v))).call((g) => g.select(".domain").remove());
    // Chance reference line.
    svg.append("line").attr("x1", x(ci.base_rate.estimate)).attr("x2", x(ci.base_rate.estimate))
      .attr("y1", m.t - 8).attr("y2", H - m.b).attr("stroke", "#57534B").attr("stroke-width", 1);
    rows.forEach((r, i) => {
      const y = m.t + i * rowH + rowH / 2;
      svg.append("text").attr("class", r.k === "base" ? "lbl-muted" : "lbl").attr("x", m.l - 12).attr("y", y + 4)
        .attr("text-anchor", "end").text(r.label);
      if (r.v.low != null) {
        svg.append("line").attr("x1", x(r.v.low)).attr("x2", x(r.v.high)).attr("y1", y).attr("y2", y)
          .attr("stroke", r.color).attr("stroke-width", 3).attr("stroke-opacity", 0.35).attr("stroke-linecap", "round");
      }
      svg.append("circle").attr("cx", x(r.v.estimate)).attr("cy", y).attr("r", 7).attr("fill", r.color)
        .attr("stroke", "#F5F2EB").attr("stroke-width", 2);
      svg.append("text").attr("class", "lbl-strong").attr("x", W - m.r + 10).attr("y", y + 4).text(fmt.frac(r.v.estimate));
      svg.append("rect").attr("class", "hit").attr("x", 0).attr("y", y - rowH / 2).attr("width", W).attr("height", rowH)
        .on("pointerenter", (ev) => {
          const lines = [{ cls: "tip-value", text: `${fmt.frac(r.v.estimate)} ${S.s7.precision}` },
            { cls: "tip-name", text: r.label },
            { text: `90%: ${fmt.frac(r.v.low)} ${S.lang === "pt" ? "a" : "to"} ${fmt.frac(r.v.high)}` }];
          if (r.cov != null) lines.push({ text: S.s7.coverage.replace("{value}", fmt.frac(r.cov)) });
          tip.show(null, lines, { x: ev.clientX, y: ev.clientY });
        }).on("pointerleave", () => tip.hide());
    });
    el.replaceChildren(svg.node());
    ready(el);
    table(document.querySelector('[data-table-for="backtest"]'), null,
      ["", S.s7.precision, "90%", S.s7.coverage.replace(": {value}", "").replace("{value}", "")],
      rows.map((r) => [r.label, fmt.frac(r.v.estimate), `${fmt.frac(r.v.low)} ${S.lang === "pt" ? "a" : "to"} ${fmt.frac(r.v.high)}`,
        r.cov == null ? "" : fmt.frac(r.cov)]));
  }
  draw();
  onResize(el, draw);
}
