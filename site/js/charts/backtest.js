// Screen: did the rule work on the past? Each signal's hit rate minus the chance rate (the share of
// all eligible segments whose rate was higher 12 months later), in percentage points, with the 90%
// interval of the difference. Below, in grey, the same difference inside each period.
import { S, fmt, COLORS, load, tip, table, onResize, ready, hoverable, periodLabel } from "../lib.js";

export async function render(el, d3) {
  const [facts, per] = await Promise.all([load("facts.json"), load("periods.json")]);
  const ci = facts.backtest.main.ci.metrics;
  const rows = [
    { label: S.teste.leading, d: ci.leading_minus_base, prec: ci.precision_leading, color: COLORS.PF },
    { label: S.teste.rule, d: ci.rule_minus_base, prec: ci.precision_rule, color: "#C75530" },
    { label: S.teste.baseline, d: ci.baseline_minus_base, prec: ci.precision_baseline, color: "#9B9488" },
  ];
  const byPeriod = per.backtest.filter((b) => b.months >= 6).map((b) => ({ ...b, p: per.periods.find((p) => p.id === b.period) }));

  function draw() {
    tip.hideWithin(el);
    const W = el.clientWidth;
    const narrow = W < 600;
    const m = { t: 28, r: 70, l: narrow ? 8 : 230 };
    const rowH = narrow ? 50 : 38, subH = narrow ? 40 : 26;
    const H = m.t + rows.length * rowH + 30 + byPeriod.length * subH + 16;
    const all = rows.flatMap((r) => [r.d.low, r.d.high, r.d.estimate]).concat(byPeriod.flatMap((b) => [b.rule_minus_base, b.leading_minus_base]), [0]);
    const [lo, hi] = d3.extent(all).map((v) => v * 100);
    const x = d3.scaleLinear().domain([Math.floor(lo / 5) * 5, Math.ceil(hi / 5) * 5]).range([narrow ? 24 : m.l, W - m.r]);
    const svg = d3.create("svg").attr("viewBox", `0 0 ${W} ${H}`).attr("role", "img").attr("aria-label", S.teste.chart_label);
    svg.append("g").attr("class", "axis").attr("transform", `translate(0,${m.t - 8})`)
      .call(d3.axisTop(x).tickValues([-20, 0, 20].filter((v) => v >= x.domain()[0] && v <= x.domain()[1]))
        .tickFormat((v) => (v === 0 ? S.teste.chance : fmt.signed(v, 0)))).call((g) => g.select(".domain").remove());
    svg.append("line").attr("class", "zero-line").attr("x1", x(0)).attr("x2", x(0)).attr("y1", m.t - 6).attr("y2", H - 6);
    rows.forEach((r, i) => {
      const yy = m.t + i * rowH + (narrow ? 26 : rowH / 2);
      svg.append("text").attr("class", i < 2 ? "lbl-strong" : "lbl").attr("x", narrow ? 0 : m.l - 12).attr("y", narrow ? yy - 14 : yy + 4)
        .attr("text-anchor", narrow ? "start" : "end").text(r.label);
      svg.append("line").attr("stroke", r.color).attr("stroke-width", 3).attr("stroke-linecap", "round").attr("opacity", 0.55)
        .attr("x1", x(100 * r.d.low)).attr("x2", x(100 * r.d.high)).attr("y1", yy).attr("y2", yy);
      const dot = svg.append("circle").attr("cx", x(100 * r.d.estimate)).attr("cy", yy).attr("r", 6).attr("fill", r.color)
        .attr("stroke", "#F5F2EB").attr("stroke-width", 2);
      hoverable(dot, (ev) => tip.show(ev.currentTarget, [
        { cls: "tip-value", text: fmt.pp(100 * r.d.estimate, 1) },
        { cls: "tip-name", text: r.label },
        { text: S.teste.tip_ci.replace("{lo}", fmt.signed(100 * r.d.low, 1)).replace("{hi}", fmt.signed(100 * r.d.high, 1)) },
        { text: S.teste.tip_hits.replace("{prec}", fmt.frac(r.prec.estimate)).replace("{base}", fmt.frac(ci.base_rate.estimate)) },
      ], { x: ev.clientX, y: ev.clientY }));
      svg.append("text").attr("class", "lbl").attr("x", x(100 * r.d.high) + 8).attr("y", yy + 4)
        .text(i === 0 ? fmt.pp(100 * r.d.estimate, 1) : fmt.signed(100 * r.d.estimate, 1));
    });
    const y0 = m.t + rows.length * rowH + 22;
    svg.append("text").attr("class", "lbl-muted").attr("x", narrow ? 0 : m.l - 12).attr("y", y0).attr("text-anchor", narrow ? "start" : "end")
      .text(S.teste.by_period);
    byPeriod.forEach((b, i) => {
      const yy = y0 + 8 + i * subH + subH / 2;
      svg.append("text").attr("class", "lbl-muted").attr("x", narrow ? 0 : m.l - 12).attr("y", narrow ? yy - 9 : yy + 4)
        .attr("text-anchor", narrow ? "start" : "end").text(`${periodLabel(b.p)} (${b.months} ${S.teste.months})`);
      for (const [v, color, key] of [[b.rule_minus_base, "#C75530", S.teste.rule_short], [b.leading_minus_base, COLORS.PF, S.teste.leading_short]]) {
        const dot = svg.append("circle").attr("cx", x(100 * v)).attr("cy", yy + (narrow ? 4 : 0)).attr("r", 4).attr("fill", color).attr("opacity", 0.7);
        if (i === 0) svg.append("text").attr("class", "lbl-muted").attr("x", x(100 * v)).attr("y", yy + (narrow ? 4 : 0) - 8)
          .attr("text-anchor", "middle").text(key);
        if (color !== COLORS.PF && (b === byPeriod.reduce((a, c) => (c.rule_minus_base < a.rule_minus_base ? c : a)) || b === byPeriod.reduce((a, c) => (c.rule_minus_base > a.rule_minus_base ? c : a)))) {
          svg.append("text").attr("class", "lbl").attr("x", x(100 * v) + (v < 0 ? -8 : 8)).attr("y", yy + (narrow ? 4 : 0) + 4)
            .attr("text-anchor", v < 0 ? "end" : "start").text(fmt.signed(100 * v, 1));
        }
        hoverable(dot, (ev) => tip.show(ev.currentTarget, [{ cls: "tip-value", text: fmt.pp(100 * v, 1) },
          { cls: "tip-name", text: `${color === COLORS.PF ? S.teste.leading : S.teste.rule} · ${periodLabel(b.p)}` },
          { text: S.teste.tip_period.replace("{n}", b.months) }], { x: ev.clientX, y: ev.clientY }));
      }
    });
    el.replaceChildren(svg.node());
    ready(el);
    table(document.querySelector('[data-table-for="backtest"]'), null, [S.teste.col_signal, S.teste.col_diff, S.teste.col_ci, S.teste.col_prec],
      [...rows.map((r) => [r.label, fmt.pp(100 * r.d.estimate, 1), `${fmt.signed(100 * r.d.low, 1)} ${S.common.to} ${fmt.signed(100 * r.d.high, 1)}`, fmt.frac(r.prec.estimate, 1)]),
        ...byPeriod.flatMap((b) => [[`${S.teste.rule} · ${periodLabel(b.p)}`, fmt.pp(100 * b.rule_minus_base, 1), "", fmt.frac(b.precision_rule, 1)],
          [`${S.teste.leading} · ${periodLabel(b.p)}`, fmt.pp(100 * b.leading_minus_base, 1), "", fmt.frac(b.precision_leading, 1)]])]);
  }

  draw();
  onResize(el, draw);
}
