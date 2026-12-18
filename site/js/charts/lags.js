// Screen 4: association between the 12-month change of the rate and the 12-month change of the
// Selic target and of unemployment k months earlier (k from 0 to 18). The dot marks the lag with the
// largest association; the vertical bar is its 90% interval from a block bootstrap.
import { S, fmt, COLORS, load, tip, table, onResize, ready, hoverable } from "../lib.js";

export async function render(el, d3) {
  const data = await load("lags.json");
  const lines = [
    { key: "Total", name: S.brasil.series_total, color: COLORS.Total },
    { key: "PF", name: S.common.pf, color: COLORS.PF },
    { key: "PJ", name: S.common.pj, color: COLORS.PJ },
  ];
  const panels = [
    { key: "selic", name: S.juros.panel_selic },
    { key: "unemployment", name: S.juros.panel_unemployment },
  ].filter((p) => data.groups[p.key]);

  function draw() {
    tip.hideWithin(el);
    const W = el.clientWidth;
    const cols = W < 640 ? 1 : 2;
    const gap = 30, pw = (W - gap * (cols - 1)) / cols, ph = 280;
    const m = { t: 40, r: 70, b: 40, l: 40 };
    const H = Math.ceil(panels.length / cols) * (ph + 16);
    const x = d3.scaleLinear().domain([0, data.max_lag]).range([m.l, pw - m.r]);
    const y = d3.scaleLinear().domain([-1, 1]).range([ph - m.b, m.t]);
    const svg = d3.create("svg").attr("viewBox", `0 0 ${W} ${H}`).attr("role", "img").attr("aria-label", S.juros.chart_label);
    panels.forEach((p, i) => {
      const g = svg.append("g").attr("transform", `translate(${(i % cols) * (pw + gap)},${Math.floor(i / cols) * (ph + 16)})`);
      g.append("text").attr("class", "lbl-strong").attr("x", m.l).attr("y", 14).text(p.name);
      g.append("g").attr("class", "axis").attr("transform", `translate(${m.l},0)`)
        .call(d3.axisLeft(y).tickValues([-1, -0.5, 0, 0.5, 1]).tickFormat((v) => fmt.signed(v, 1)))
        .call((a) => a.select(".domain").remove());
      g.append("line").attr("class", "ref-line").attr("x1", m.l).attr("x2", pw - m.r).attr("y1", y(0)).attr("y2", y(0));
      g.append("g").attr("class", "axis").attr("transform", `translate(0,${ph - m.b})`)
        .call(d3.axisBottom(x).tickValues([0, 6, 12, 18]).tickFormat((v) => fmt.num(v, 0)))
        .call((a) => a.select(".domain").remove());
      g.append("text").attr("class", "lbl-muted").attr("x", (m.l + pw - m.r) / 2).attr("y", ph - 8).attr("text-anchor", "middle")
        .text(S.juros.axis_lag);
      const marks = [];
      const stable = data.groups[p.key].Total && data.groups[p.key].Total.stable;
      g.append("text").attr("class", "lbl-muted").attr("x", m.l - 30).attr("y", m.t - 10).text(S.juros.axis_r);
      for (const s of lines) {
        const a = data.groups[p.key][s.key];
        if (!a) continue;
        const pts = a.profile.filter((d) => d.r != null);
        // Grey when the panel is not stable or this series is not told apart from chance.
        const quiet = !stable || a.strength === "indistinct" || a.strength === "none";
        const color = quiet ? (s.key === "Total" ? "#6F685D" : "#B9B1A2") : s.color;
        g.append("path").attr("fill", "none").attr("stroke", color).attr("stroke-width", s.key === "Total" ? 2.25 : 1.5)
          .attr("d", d3.line().x((d) => x(d.lag)).y((d) => y(d.r))(pts));
        if (quiet) {
          const hitLine = g.append("path").attr("fill", "none").attr("stroke", "transparent").attr("stroke-width", 12)
            .attr("d", d3.line().x((d) => x(d.lag)).y((d) => y(d.r))(pts));
          hoverable(hitLine, (ev) => tip.show(ev.currentTarget, [{ cls: "tip-name", text: `${s.name} · ${p.name}` },
            { text: S.juros.tip_chance_no.replace("{p}", fmt.num(a.p_value ?? 1, 2)) }], { x: ev.clientX, y: ev.clientY }));
          marks.push({ s: { ...s, color }, a, bx: x(a.best_lag ?? 0), by: y(a.r ?? 0), quiet: true });
          continue;
        }
        if (a.best_lag == null) continue;
        const bx = x(a.best_lag);
        if (a.ci && a.ci.low != null) {
          g.append("line").attr("stroke", s.color).attr("stroke-width", 2).attr("x1", bx).attr("x2", bx)
            .attr("y1", y(a.ci.low)).attr("y2", y(a.ci.high));
        }
        const dot = g.append("circle").attr("cx", bx).attr("cy", y(a.r)).attr("r", 4.5).attr("fill", s.color)
          .attr("stroke", "#F5F2EB").attr("stroke-width", 1.5);
        hoverable(dot, (ev) => tip.show(ev.currentTarget, [
          { cls: "tip-value", text: `${fmt.signed(a.r, 2)}` },
          { cls: "tip-name", text: `${s.name} · ${p.name}` },
          { text: S.juros.tip_lag.replace("{lag}", a.best_lag) },
          { text: S.juros.tip_ci.replace("{lo}", fmt.signed(a.ci.low, 2)).replace("{hi}", fmt.signed(a.ci.high, 2)) },
          { text: S.juros.tip_months.replace("{n}", a.n_months) },
          { text: (a.strength === "indistinct" || a.strength === "none" ? S.juros.tip_chance_no : S.juros.tip_chance_yes).replace("{p}", fmt.num(a.p_value ?? 1, 2)) },
          { cls: "tip-flag", text: a.stable === false ? S.juros.unstable : a.stable ? S.juros.stable : "" },
        ].filter((l) => l.text), { x: ev.clientX, y: ev.clientY }));
        marks.push({ s, a, bx, by: y(a.r) });
      }
      // Names at the end of the lines (two lines when they have two words), kept apart.
      const ends = marks.map((mk) => ({ mk, yy: y(mk.a.profile.at(-1).r ?? 0), two: mk.s.name.includes(" ") }))
        .sort((u, v) => u.yy - v.yy);
      for (let k = 1; k < ends.length; k++) {
        const need = ends[k - 1].two ? 25 : 13;
        if (ends[k].yy - ends[k - 1].yy < need) ends[k].yy = ends[k - 1].yy + need;
      }
      for (const e of ends) {
        const words = e.mk.s.name.split(" ");
        const t = g.append("text").attr("class", e.mk.quiet ? "lbl-muted" : "lbl").attr("x", pw - m.r + 6).attr("y", e.yy + 4);
        t.append("tspan").text(words[0]);
        if (words.length > 1) t.append("tspan").attr("x", pw - m.r + 6).attr("dy", 12).text(words.slice(1).join(" "));
      }
      const total = marks.find((mk) => mk.s.key === "Total" && !mk.quiet);
      if (total) {
        g.append("line").attr("class", "ref-line").attr("x1", total.bx).attr("x2", total.bx).attr("y1", y(0)).attr("y2", ph - m.b);
        g.append("text").attr("class", "lbl-strong").attr("x", total.bx + 6).attr("y", y(-0.5))
          .text(`${S.brasil.series_total}: ${S.juros.label_lag.replace("{lag}", total.a.best_lag)}`);
      }
      if (!stable) {
        g.append("text").attr("class", "lbl-strong").attr("x", (m.l + pw - m.r) / 2).attr("y", y(0.6)).attr("text-anchor", "middle")
          .text(S.juros.unstable_panel);
      }
    });
    el.replaceChildren(svg.node());
    ready(el);
    const rows = [];
    for (const p of panels) for (const s of lines) {
      const a = data.groups[p.key][s.key];
      if (a) rows.push([`${p.name}: ${s.name}`, String(a.best_lag), fmt.signed(a.r, 2),
        a.ci ? `${fmt.signed(a.ci.low, 2)} ${S.common.to} ${fmt.signed(a.ci.high, 2)}` : "", String(a.n_months),
        a.stable === false ? S.juros.unstable_short : a.stable ? S.juros.stable_short : ""]);
    }
    table(document.querySelector('[data-table-for="lags"]'), null,
      [S.juros.col_pair, S.juros.col_lag, S.juros.col_r, S.juros.col_ci, S.juros.col_n, S.juros.col_stable], rows);
  }

  draw();
  onResize(el, draw);
}
