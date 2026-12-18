// Screen: each modality's rate as an index, with the rate before the pandemic = 100.
// Small multiples on one scale, so modalities with very different levels can be compared; only the
// modality with the highest index is in colour, the rest grey, the total in black.
import { S, fmt, fill, COLORS, load, tip, table, segmented, onResize, ready, hoverable, monthDate, movingAverage,
  periodLabel } from "../lib.js";

export async function render(el, d3) {
  const [per, labels, hist] = await Promise.all([load("periods.json"), load("labels.json"), load("history.json")]);
  const breakMonth = hist.break_month;
  const lab = S.lang === "pt" ? "label_pt" : "label_en";
  const toggle = document.querySelector('[data-ma="index"]');
  const support = document.querySelector("#indice .support");
  let client = "PF", smooth = false;
  const series = new Map();
  for (const [c, g, month, idx, rate] of per.index) {
    const k = `${c}|${g}`;
    if (!series.has(k)) series.set(k, []);
    series.get(k).push({ month, idx, rate });
  }
  const groupName = (g) => (g === "" ? S.periodos.all_modalities : g === "other" ? S.periodos.other : labels.modality[g][lab]);
  const periodOf = (key) => per.periods.find((p) => p.start <= key && key <= p.end);
  const base = per.periods[0];

  function draw() {
    tip.hideWithin(el);
    const keys = [...series.keys()].filter((k) => k.startsWith(client + "|"));
    const panels = keys.map((k) => {
      const g = k.split("|")[1];
      const rows = series.get(k);
      const vals = rows.map((r) => r.idx);
      return { g, name: groupName(g), rows, vals: smooth ? movingAverage(vals, 12) : vals };
    }).sort((a, b) => (a.g === "" ? -1 : b.g === "" ? 1 : a.g === "other" ? 1 : b.g === "other" ? -1 : (b.vals.at(-1) ?? 0) - (a.vals.at(-1) ?? 0)));
    const lead = panels.find((p) => p.g && p.g !== "other");
    const W = el.clientWidth;
    const cols = W < 560 ? 1 : W < 900 ? 2 : 3;
    const gap = 22, pw = (W - gap * (cols - 1)) / cols, ph = 160;
    const m = { t: 22, r: 46, b: 22, l: 34 };
    const H = Math.ceil(panels.length / cols) * (ph + 14);
    const allMonths = panels[0].rows.map((r) => r.month);
    const x = d3.scaleTime().domain([monthDate(allMonths[0]), monthDate(allMonths.at(-1))]).range([m.l, pw - m.r]);
    const maxV = d3.max(panels, (p) => d3.max(p.vals, (v) => v ?? 0));
    const top = Math.max(150, Math.ceil((maxV * 1.05) / 50) * 50);
    const y = d3.scaleLinear().domain([0, top]).range([ph - m.b, m.t]);
    const svg = d3.create("svg").attr("viewBox", `0 0 ${W} ${H}`).attr("role", "img").attr("aria-label", S.indice.chart_label);
    const color = client === "PF" ? COLORS.PF : COLORS.PJ;
    const years = [allMonths[0], "2020-01", allMonths.at(-1)];
    panels.forEach((p, i) => {
      const g = svg.append("g").attr("transform", `translate(${(i % cols) * (pw + gap)},${Math.floor(i / cols) * (ph + 14)})`);
      const end = monthDate(base.end);
      g.append("rect").attr("class", "period-band").attr("x", x(monthDate(base.start))).attr("y", m.t)
        .attr("width", x(new Date(end.getFullYear(), end.getMonth() + 1, 1)) - x(monthDate(base.start))).attr("height", ph - m.b - m.t)
        .attr("fill", "#EEE8DC");
      g.append("g").attr("class", "axis").attr("transform", `translate(${m.l},0)`)
        .call(d3.axisLeft(y).tickValues([0, 100, Math.floor(top / 100) * 100]).tickFormat((v) => fmt.num(v, 0)))
        .call((a) => a.select(".domain").remove());
      g.append("g").attr("class", "axis").attr("transform", `translate(0,${ph - m.b})`)
        .call(d3.axisBottom(x).tickValues(years.map(monthDate)).tickFormat((d) => String(d.getFullYear())))
        .call((a) => a.select(".domain").remove());
      g.append("line").attr("class", "ref-line").attr("x1", m.l).attr("x2", pw - m.r).attr("y1", y(100)).attr("y2", y(100));
      const bx = x(monthDate(breakMonth));
      g.append("line").attr("class", "event-line").attr("x1", bx).attr("x2", bx).attr("y1", m.t).attr("y2", ph - m.b);
      if (i === 0) g.append("text").attr("class", "lbl-muted").attr("x", bx - 3).attr("y", m.t + 9).attr("text-anchor", "end").text(S.indice.break);
      if (i === 0) g.append("text").attr("class", "lbl-muted").attr("x", m.l + 4).attr("y", y(100) - 5).text(S.indice.base);
      g.append("text").attr("class", p.g === "" || p === lead ? "lbl-strong" : "lbl").attr("x", m.l).attr("y", 12).text(p.name);
      const pts = p.rows.map((r, j) => ({ month: r.month, v: p.vals[j], rate: r.rate })).filter((d) => d.v != null);
      const stroke = p.g === "" ? "#1C1B18" : p === lead ? color : "#9B9488";
      g.append("path").attr("fill", "none").attr("stroke", stroke).attr("stroke-width", p === lead || p.g === "" ? 2 : 1.5)
        .attr("d", d3.line().x((d) => x(monthDate(d.month))).y((d) => y(d.v))(pts));
      const last = pts.at(-1);
      g.append("circle").attr("cx", x(monthDate(last.month))).attr("cy", y(last.v)).attr("r", 3).attr("fill", stroke);
      g.append("text").attr("class", "lbl-strong").attr("x", x(monthDate(last.month)) + 6).attr("y", y(last.v) + 4).text(fmt.num(last.v, 0));
      const peak = pts.reduce((a, b) => (b.v > a.v ? b : a));
      if (peak !== last && peak.v > 1.15 * last.v) {
        const px = x(monthDate(peak.month));
        const nearLeft = px < m.l + 40;
        g.append("text").attr("class", "lbl-muted").attr("x", nearLeft ? px + 4 : px).attr("y", y(peak.v) - 5)
          .attr("text-anchor", nearLeft ? "start" : "middle").text(`${fmt.num(peak.v, 0)} ${fmt.monthShort(peak.month)}`);
      }
      const hit = g.append("rect").attr("class", "hit").attr("x", m.l).attr("y", m.t).attr("width", pw - m.l - m.r).attr("height", ph - m.t - m.b);
      hoverable(hit, (ev) => {
        const [mx] = d3.pointer(ev, g.node());
        const j = d3.bisector((d) => monthDate(d.month)).center(pts, x.invert(mx));
        const d = pts[j];
        const per0 = periodOf(d.month);
        tip.show(ev.currentTarget, [{ cls: "tip-value", text: `${fmt.num(d.v, 0)} (${fmt.pct(d.rate)})` },
          { cls: "tip-name", text: `${p.name} · ${fmt.monthShort(d.month)}` },
          ...(per0 ? [{ text: periodLabel(per0) }] : [])], { x: ev.clientX, y: ev.clientY });
      });
    });
    el.replaceChildren(svg.node());
    ready(el);
    const named = panels.filter((p) => p.g && p.g !== "other");
    if (support) support.textContent = fill(S.indice.support, { n_above: named.filter((p) => p.rows.at(-1).idx > 100).length,
      n_groups: named.length, client_lc: (client === "PF" ? S.common.pf : S.common.pj).toLowerCase() });
    table(document.querySelector('[data-table-for="index"]'), null,
      [S.indice.col_group, S.indice.col_index, S.indice.col_rate],
      panels.map((p) => [p.name, fmt.num(p.rows.at(-1).idx, 0), fmt.pct(p.rows.at(-1).rate)]));
  }

  segmented("index-client", "client", (v) => { client = v; draw(); });
  if (toggle) toggle.addEventListener("change", () => { smooth = toggle.checked; draw(); });
  draw();
  onResize(el, draw);
}
