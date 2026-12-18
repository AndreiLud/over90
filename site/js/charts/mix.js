// Screen 5: the 12-month change split into rate effect (worse rates inside the segments) and
// mix effect (a different portfolio composition), for Brazil, individuals and businesses, plus
// the contribution of each modality to the national change.
import { S, fmt, load, tip, table, onResize, ready, COLORS } from "../lib.js";

export async function render(el, d3) {
  const [dec, labels] = await Promise.all([load("decomposition.json"), load("labels.json")]);
  const full = S.lang === "pt" ? "label_pt" : "label_en";
  const order = ["Total", "PF", "PJ"];
  const name = (g) => (g === "PF" ? S.common.pf : g === "PJ" ? S.common.pj : S.s8.brasil);
  const sum = Object.fromEntries(dec.summary.map((r) => [r.grp, r]));
  const RATE = "#C75530", MIX = "#9B9488";

  function draw() {
    tip.hide();
    const W = el.clientWidth;
    const narrow = W < 560;
    const m = { l: narrow ? 104 : 150, r: 84 };
    const rowH = 34;
    const mods = dec.by_modality.filter((r) => r.grp === "Total").filter((r) => Math.abs(r.total_effect) >= 0.005).sort((a, b) => Math.abs(b.total_effect) - Math.abs(a.total_effect)).slice(0, 6);
    const top = 34, gap = 46;
    const H = top + order.length * rowH + gap + 22 + mods.length * 24 + 10;
    const vals = order.flatMap((g) => [0, sum[g].rate_effect, sum[g].rate_effect + sum[g].mix_effect, sum[g].mix_effect])
      .concat(mods.map((d) => d.total_effect));
    const x = d3.scaleLinear().domain(d3.extent(vals)).nice().range([m.l, W - m.r]);
    const svg = d3.create("svg").attr("viewBox", `0 0 ${W} ${H}`).attr("role", "img").attr("aria-label", S.s5.chart_label);
    svg.append("g").attr("class", "grid").attr("transform", `translate(0,${top - 8})`)
      .call(d3.axisTop(x).ticks(narrow ? 4 : 6).tickSize(-(order.length * rowH + 8)).tickFormat(""));
    svg.append("g").attr("class", "axis").attr("transform", `translate(0,${top - 8})`)
      .call(d3.axisTop(x).ticks(narrow ? 4 : 6).tickFormat((v) => fmt.signed(v, 1))).call((g) => g.select(".domain").remove());
    svg.append("line").attr("x1", x(0)).attr("x2", x(0)).attr("y1", top - 8).attr("y2", top + order.length * rowH).attr("stroke", "#1C1B18");
    order.forEach((g, i) => {
      const s = sum[g];
      const y = top + i * rowH + 6;
      const h = rowH - 14;
      svg.append("text").attr("class", "lbl-strong").attr("x", m.l - 10).attr("y", y + h / 2 + 4).attr("text-anchor", "end").text(name(g));
      const segs = [
        { k: S.s5.rate_effect, v: s.rate_effect, from: 0, color: RATE },
        { k: S.s5.mix_effect, v: s.mix_effect, from: s.rate_effect, color: MIX },
      ];
      for (const seg of segs) {
        const a = x(seg.from), b = x(seg.from + seg.v);
        svg.append("rect").attr("x", Math.min(a, b)).attr("y", seg.color === RATE ? y : y + h / 2).attr("width", Math.max(1, Math.abs(b - a)))
          .attr("height", h / 2).attr("fill", seg.color)
          .on("pointerenter", (ev) => tip.show(null, [{ cls: "tip-value", text: fmt.pp(seg.v, 2) }, { cls: "tip-name", text: `${name(g)} · ${seg.k}` }], { x: ev.clientX, y: ev.clientY }))
          .on("pointerleave", () => tip.hide());
      }
      const total = s.rate_effect + s.mix_effect;
      svg.append("line").attr("x1", x(total)).attr("x2", x(total)).attr("y1", y - 3).attr("y2", y + h + 3).attr("stroke", "#1C1B18").attr("stroke-width", 2);
      svg.append("text").attr("class", "lbl-strong").attr("x", W - m.r + 8).attr("y", y + h / 2 + 4).text(fmt.pp(total, 2));
    });
    // Legend.
    const ly = top + order.length * rowH + 4;
    [[RATE, S.s5.rate_effect], [MIX, S.s5.mix_effect]].forEach(([c, t], i) => {
      const lx = m.l + i * (narrow ? 112 : 140);
      svg.append("rect").attr("x", lx).attr("y", ly).attr("width", 12).attr("height", 8).attr("fill", c);
      svg.append("text").attr("class", "lbl-muted").attr("x", lx + 16).attr("y", ly + 8).text(t);
    });
    // Contribution by modality (national change).
    const my = ly + gap - 14;
    svg.append("text").attr("class", "lbl-muted").attr("x", m.l).attr("y", my).text(S.s5.by_modality);
    mods.forEach((d, i) => {
      const y = my + 10 + i * 24;
      svg.append("text").attr("class", "lbl").attr("x", m.l - 10).attr("y", y + 12).attr("text-anchor", "end")
        .text(labels.modality[d.modality_id][S.lang === "pt" ? "short_pt" : "short_en"]);
      const a = x(0), b = x(d.total_effect);
      svg.append("rect").attr("x", Math.min(a, b)).attr("y", y + 3).attr("width", Math.max(1, Math.abs(b - a))).attr("height", 12)
        .attr("fill", COLORS.Total).attr("fill-opacity", 0.85);
      svg.append("text").attr("class", "lbl").attr("x", W - m.r + 8).attr("y", y + 13).text(fmt.pp(d.total_effect, 2));
    });
    el.replaceChildren(svg.node());
    ready(el);
    table(document.querySelector('[data-table-for="mix"]'), null,
      ["", S.s5.rate_effect, S.s5.mix_effect, S.s5.total],
      order.map((g) => [name(g), fmt.pp(sum[g].rate_effect, 2), fmt.pp(sum[g].mix_effect, 2), fmt.pp(sum[g].change_pp, 2)])
        .concat(mods.map((d) => [labels.modality[d.modality_id][full], fmt.pp(d.rate_effect, 2), fmt.pp(d.mix_effect, 2), fmt.pp(d.total_effect, 2)])));
  }
  draw();
  onResize(el, draw);
}
