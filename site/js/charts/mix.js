// Screen: the 12-month change split into worse rates inside the segments and a different mix of the
// portfolio. Three bars from zero per group (rate effect, mix effect, total), in small multiples on
// one scale: Brazil first, then individuals and businesses. Names sit on the same line as their bar.
import { S, fmt, COLORS, load, tip, table, onResize, ready, hoverable } from "../lib.js";

export async function render(el, d3) {
  const dec = await load("decomposition.json");
  const sum = Object.fromEntries(dec.summary.map((r) => [r.grp, r]));
  const groups = [["Total", S.brasil.series_total], ["PF", S.common.pf], ["PJ", S.common.pj]].filter(([g]) => sum[g]);
  const bars = (g) => [
    { k: S.mistura.rate_effect, v: sum[g].rate_effect, color: "#C75530" },
    { k: S.mistura.mix_effect, v: sum[g].mix_effect, color: "#A39B8C" },
    { k: S.mistura.total, v: sum[g].rate_effect + sum[g].mix_effect, color: COLORS.Total, total: true },
  ];

  function draw() {
    tip.hideWithin(el);
    const W = el.clientWidth;
    const narrow = W < 640;
    const cols = narrow ? 1 : 3;
    const gap = 30, pw = (W - gap * (cols - 1)) / cols;
    const barH = narrow ? 16 : 20, rowGap = narrow ? 22 : 12, head = 26;
    const nameW = narrow ? 0 : Math.max(...bars(groups[0][0]).map((b) => b.k.length)) * 6.8 + 12;
    const ph = head + 3 * (barH + rowGap) + (narrow ? 3 * 14 : 0) + 6;
    const H = Math.ceil(groups.length / cols) * (ph + 26);
    const vals = groups.flatMap(([g]) => bars(g).map((b) => b.v));
    const x0 = nameW + 34, x1 = pw - 64;
    const x = d3.scaleLinear().domain([Math.min(0, d3.min(vals)), Math.max(0, d3.max(vals))]).range([x0, x1]);
    const svg = d3.create("svg").attr("viewBox", `0 0 ${W} ${H}`).attr("role", "img").attr("aria-label", S.mistura.chart_label);
    groups.forEach(([g, name], i) => {
      const gg = svg.append("g").attr("transform", `translate(${(i % cols) * (pw + gap)},${Math.floor(i / cols) * (ph + 26)})`);
      gg.append("text").attr("class", "lbl-strong").attr("x", 0).attr("y", 16).text(name);
      bars(g).forEach((b, j) => {
        const yy = head + j * (barH + rowGap) + (narrow ? (j + 1) * 14 : 0);
        if (b.total) gg.append("line").attr("stroke", "#CFC8BA").attr("x1", 0).attr("x2", x1 + 40).attr("y1", yy - rowGap / 2 - (narrow ? 14 : 0)).attr("y2", yy - rowGap / 2 - (narrow ? 14 : 0));
        gg.append("text").attr("class", b.total ? "lbl-strong" : "lbl").attr("x", narrow ? 0 : nameW - 8)
          .attr("y", narrow ? yy - 4 : yy + barH / 2 + 4).attr("text-anchor", narrow ? "start" : "end").text(b.k);
        gg.append("line").attr("class", "zero-line").attr("x1", x(0)).attr("x2", x(0)).attr("y1", yy - 2).attr("y2", yy + barH + 2);
        const a = x(0), c = x(b.v);
        const rect = gg.append("rect").attr("x", Math.min(a, c)).attr("y", yy).attr("width", Math.max(3, Math.abs(c - a)))
          .attr("height", barH).attr("rx", 2).attr("fill", b.color);
        hoverable(rect, (ev) => tip.show(ev.currentTarget, [{ cls: "tip-value", text: fmt.pp(b.v, 2) }, { cls: "tip-name", text: `${name} · ${b.k}` }],
          { x: ev.clientX, y: ev.clientY }));
        const label = i === 0 && b.total ? fmt.pp(b.v, 2) : fmt.signed(b.v, 2);
        gg.append("text").attr("class", b.total ? "lbl-strong" : "lbl").attr("x", b.v >= 0 ? Math.max(a, c) + 6 : Math.min(a, c) - 6)
          .attr("y", yy + barH / 2 + 4).attr("text-anchor", b.v >= 0 ? "start" : "end").text(label);
      });
    });
    el.replaceChildren(svg.node());
    ready(el);
    table(document.querySelector('[data-table-for="mix"]'), null,
      [S.mistura.col_group, S.mistura.rate_effect, S.mistura.mix_effect, S.mistura.total],
      groups.map(([g, name]) => [name, ...bars(g).map((b) => fmt.pp(b.v, 2))]));
  }

  draw();
  onResize(el, draw);
}
