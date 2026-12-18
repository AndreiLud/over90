// Screen: how much each modality added to the 12-month change of individuals (or businesses).
// Horizontal bars from zero, ordered by value; the two largest in colour, the rest grey.
import { S, fmt, RISE, FALL, load, tip, table, segmented, onResize, ready, hoverable } from "../lib.js";

export async function render(el, d3) {
  const [dec, labels] = await Promise.all([load("decomposition.json"), load("labels.json")]);
  const lab = S.lang === "pt" ? "label_pt" : "label_en";
  let client = "PF";

  function rows() {
    const all = dec.by_modality.filter((r) => r.grp === client).sort((a, b) => b.total_effect - a.total_effect);
    const top = all.filter((r) => Math.abs(r.total_effect) >= 0.005).slice(0, 5);
    const rest = all.filter((r) => !top.includes(r));
    const out = top.map((r) => ({ name: labels.modality[r.modality_id][lab], v: r.total_effect, rate: r.rate_effect, mix: r.mix_effect }));
    if (rest.length) {
      out.push({ name: S.modalidades.other, v: d3.sum(rest, (r) => r.total_effect), rate: d3.sum(rest, (r) => r.rate_effect),
        mix: d3.sum(rest, (r) => r.mix_effect), other: true });
    }
    const change = dec.summary.find((s) => s.grp === client).change_pp;
    const strong = [...out].filter((r) => !r.other).sort((a, b) => Math.sign(change) * (b.v - a.v)).slice(0, 2);
    out.forEach((r) => { r.color = strong.includes(r) ? (r.v >= 0 ? RISE[3] : FALL[3]) : "#CFC8BA"; });
    return out;
  }

  function draw() {
    tip.hideWithin(el);
    const data = rows();
    const W = el.clientWidth;
    const narrow = W < 560;
    const barH = 22, gap = narrow ? 30 : 12;
    const m = { l: narrow ? 8 : 210, r: 80, t: 6 };
    const H = m.t + data.length * (barH + gap) + 10;
    const x = d3.scaleLinear().domain(d3.extent([0, ...data.map((d) => d.v)])).range([m.l + 4, W - m.r]);
    const svg = d3.create("svg").attr("viewBox", `0 0 ${W} ${H}`).attr("role", "img").attr("aria-label", S.modalidades.chart_label);
    data.forEach((d, i) => {
      const yy = m.t + i * (barH + gap) + (narrow ? 16 : 0);
      svg.append("text").attr("class", d.color === "#CFC8BA" ? "lbl" : "lbl-strong")
        .attr("x", narrow ? m.l : m.l - 8).attr("y", narrow ? yy - 5 : yy + barH / 2 + 4).attr("text-anchor", narrow ? "start" : "end").text(d.name);
      svg.append("line").attr("class", "zero-line").attr("x1", x(0)).attr("x2", x(0)).attr("y1", yy - 2).attr("y2", yy + barH + 2);
      const a = x(0), b = x(d.v);
      const rect = svg.append("rect").attr("x", Math.min(a, b)).attr("y", yy).attr("width", Math.max(1.5, Math.abs(b - a)))
        .attr("height", barH).attr("rx", 2).attr("fill", d.color);
      hoverable(rect, (ev) => tip.show(ev.currentTarget, [
        { cls: "tip-value", text: fmt.pp(d.v, 2) },
        { cls: "tip-name", text: d.name },
        { text: `${S.mistura.rate_effect}: ${fmt.pp(d.rate, 2)}` },
        { text: `${S.mistura.mix_effect}: ${fmt.pp(d.mix, 2)}` },
      ], { x: ev.clientX, y: ev.clientY }));
      svg.append("text").attr("class", "lbl").attr("x", d.v >= 0 ? b + 6 : b - 6).attr("y", yy + barH / 2 + 4)
        .attr("text-anchor", d.v >= 0 ? "start" : "end").text(i === 0 ? fmt.pp(d.v, 2) : fmt.signed(d.v, 2));
    });
    el.replaceChildren(svg.node());
    ready(el);
    table(document.querySelector('[data-table-for="contrib"]'), null,
      [S.modalidades.col_modality, S.modalidades.col_total, S.mistura.rate_effect, S.mistura.mix_effect],
      data.map((d) => [d.name, fmt.pp(d.v, 2), fmt.pp(d.rate, 2), fmt.pp(d.mix, 2)]));
  }

  segmented("contrib-client", "client", (v) => { client = v; draw(); });
  draw();
  onResize(el, draw);
}
