// Screen 2: the rate of each period (ratio of sums over its months), as slope lines.
// Three small multiples on one scale: client types, then the modalities of individuals and of
// businesses, where only the one that worsened most and the one that recovered most get colour.
import { S, fmt, COLORS, RISE, FALL, load, tip, table, onResize, ready, hoverable, periodLabel, periodShort } from "../lib.js";

export async function render(el, d3) {
  const [per, labels] = await Promise.all([load("periods.json"), load("labels.json")]);
  const lab = S.lang === "pt" ? "short_pt" : "short_en";
  const ids = per.periods.map((p) => p.id);
  const rateOf = new Map(per.rates.map(([c, g, p, r]) => [`${c}|${g}|${p}`, r]));
  const groupName = (client, g) => (g === "other" ? S.periodos.other : labels.modality[g][lab]);
  const line = (client, g) => ids.map((p) => rateOf.get(`${client}|${g}|${p}`) ?? null);
  const groupsOf = (client) => [...new Set(per.rates.filter((r) => r[0] === client && r[1]).map((r) => r[1]))];

  const movers = (client) => {
    const rows = groupsOf(client).filter((g) => g !== "other").map((g) => {
      const v = line(client, g);
      return { g, change: v.at(-1) - v[0] };
    }).sort((a, b) => b.change - a.change);
    return { worst: rows[0]?.g, best: rows.at(-1)?.change < 0 ? rows.at(-1).g : null };
  };
  const panels = [
    { title: S.periodos.panel_clients, series: [
      { name: S.common.pf, values: line("PF", ""), color: COLORS.PF },
      { name: S.common.pj, values: line("PJ", ""), color: COLORS.PJ },
      { name: S.brasil.series_total, values: line("Total", ""), color: "#9B9488", context: true, labelled: true },
    ] },
    ...["PF", "PJ"].map((client) => {
      const mv = movers(client);
      return { title: client === "PF" ? S.periodos.panel_pf : S.periodos.panel_pj,
        series: groupsOf(client).map((g) => ({
          name: groupName(client, g), values: line(client, g),
          color: g === mv.worst ? RISE[3] : g === mv.best ? FALL[3] : "#CFC8BA", context: g !== mv.worst && g !== mv.best,
        })) };
    }),
  ];

  function draw() {
    tip.hideWithin(el);
    const W = el.clientWidth;
    const narrow = W < 720;
    const cols = narrow ? 1 : 3;
    const gap = 28;
    const pw = (W - gap * (cols - 1)) / cols;
    const ph = 250;
    const m = { t: 26, r: narrow ? 118 : 104, b: 62, l: 34 };
    const rows = Math.ceil(panels.length / cols);
    const H = rows * (ph + 18);
    const all = panels.flatMap((p) => p.series.flatMap((s) => s.values)).filter((v) => v != null);
    const y = d3.scaleLinear().domain([0, d3.max(all) * 1.05]).nice(4).range([ph - m.b, m.t]);
    const x = d3.scalePoint().domain(ids).range([m.l, pw - m.r]).padding(0.1);
    const svg = d3.create("svg").attr("viewBox", `0 0 ${W} ${H}`).attr("role", "img").attr("aria-label", S.periodos.chart_label);
    panels.forEach((panel, pi) => {
      const gx = (pi % cols) * (pw + gap), gy = Math.floor(pi / cols) * (ph + 18);
      const g = svg.append("g").attr("transform", `translate(${gx},${gy})`);
      g.append("text").attr("class", "lbl-strong").attr("x", m.l).attr("y", 12).text(panel.title);
      const ticks = [0, y.domain()[1] / 2, y.domain()[1]];
      g.append("g").attr("class", "grid").attr("transform", `translate(${m.l},0)`)
        .call(d3.axisLeft(y).tickValues(ticks).tickSize(-(pw - m.l - m.r)).tickFormat(""));
      g.append("g").attr("class", "axis").attr("transform", `translate(${m.l},0)`)
        .call(d3.axisLeft(y).tickValues(ticks).tickFormat((v) => fmt.num(v, 0) + "%")).call((a) => a.select(".domain").remove());
      ids.forEach((id, i) => {
        g.append("text").attr("class", "lbl-muted").attr("text-anchor", "end")
          .attr("transform", `translate(${x(id) + 3},${ph - m.b + 14}) rotate(-35)`).text(periodShort(per.periods[i]));
      });
      const ordered = [...panel.series].sort((a, b) => (b.context ? 1 : 0) - (a.context ? 1 : 0));
      for (const s of ordered) {
        const pts = s.values.map((v, i) => ({ v, id: ids[i] })).filter((d) => d.v != null);
        g.append("path").attr("fill", "none").attr("stroke", s.color).attr("stroke-width", s.context ? 1.25 : 2.25)
          .attr("d", d3.line().x((d) => x(d.id)).y((d) => y(d.v))(pts));
        hoverable(g.selectAll(null).data(pts).join("circle").attr("cx", (d) => x(d.id)).attr("cy", (d) => y(d.v))
          .attr("r", s.context ? 2.5 : 4).attr("fill", s.color), (ev, d) => {
          const p = per.periods[ids.indexOf(d.id)];
          tip.show(ev.currentTarget, [{ cls: "tip-value", text: fmt.pct(d.v) }, { cls: "tip-name", text: `${s.name} · ${periodLabel(p)}` },
            { text: `${fmt.monthShort(p.start)} ${S.common.to} ${fmt.monthShort(p.end)}` }], { x: ev.clientX, y: ev.clientY });
        });
      }
      // Labels at the end only for the coloured lines, kept apart.
      const ends = panel.series.filter((s) => !s.context || s.labelled).map((s) => ({ s, yy: y(s.values.at(-1)) })).sort((a, b) => a.yy - b.yy);
      for (let i = 1; i < ends.length; i++) if (ends[i].yy - ends[i - 1].yy < 26) ends[i].yy = ends[i - 1].yy + 26;
      for (const e of ends) {
        const t = g.append("text").attr("class", e.s.context ? "lbl-muted" : "lbl").attr("x", x(ids.at(-1)) + 10).attr("y", e.yy - 1);
        t.append("tspan").text(e.s.name);
        t.append("tspan").attr("x", x(ids.at(-1)) + 10).attr("dy", 12).attr("class", e.s.context ? "lbl-muted" : "lbl-strong").text(fmt.pct(e.s.values.at(-1)));
      }
    });
    el.replaceChildren(svg.node());
    ready(el);
    table(document.querySelector('[data-table-for="periods"]'), null,
      [S.periodos.col_series, ...per.periods.map(periodLabel)],
      panels.flatMap((p) => p.series.map((s) => [`${p.title}: ${s.name}`, ...s.values.map((v) => (v == null ? "" : fmt.pct(v)))])));
  }

  draw();
  onResize(el, draw);
}
