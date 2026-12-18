// Screen: pick a state and compare it with Brazil over the whole window, with the periods behind.
// Only the last value of each line is labelled; the 12-month change is written between the two
// last points of the state line.
import { S, fmt, fill, COLORS, load, tip, table, onResize, ready, hoverable, monthDate, movingAverage,
  periodBands, periodLabel } from "../lib.js";

export async function render(el, d3) {
  const [hist, per, states, labels] = await Promise.all([load("history.json"), load("periods.json"), load("states.json"), load("labels.json")]);
  const select = document.querySelector("[data-uf-select]");
  const title = document.querySelector("[data-uf-title]");
  const support = document.querySelector("[data-uf-support]");
  const toggle = document.querySelector('[data-ma="state"]');
  const byName = Object.fromEntries(Object.entries(labels.uf).map(([uf, v]) => [v.name, uf]));
  [...select.options].forEach((o) => { o.value = byName[o.textContent]; });
  select.value = "SP";
  const brAll = new Map(hist.national.Total.map((r) => [r[0], r[1]]));
  const periodOf = (key) => per.periods.find((p) => p.start <= key && key <= p.end);
  let data = null, uf = "SP", smooth = false;

  async function choose(code) {
    uf = code;
    data = await load(`uf/${code}.json`);
    const s = states.states[code].Total;
    const dir = s.d > 0.005 ? "up" : s.d < -0.005 ? "down" : "flat";
    title.textContent = fill(S.estado.title[dir], { name: labels.uf[code].name, change: fmt.pp(Math.abs(s.d)).replace(/^[+−]/, "") });
    const br = states.states;
    if (support) support.textContent = fill(S.estado.support, { rate: fmt.pct(s.rate), br: fmt.pct([...brAll.values()].at(-1)) });
    draw();
  }

  function draw() {
    if (!data) return;
    tip.hideWithin(el);
    const W = el.clientWidth;
    const narrow = W < 560;
    const m = { t: 36, r: narrow ? 112 : 150, b: 24, l: 34 };
    const H = 300;
    const months = data.series.Total.map((r) => r[0]);
    const rawU = data.series.Total.map((r) => r[1]);
    const rawB = months.map((k) => brAll.get(k) ?? null);
    const u = smooth ? movingAverage(rawU, 12) : rawU;
    const b = smooth ? movingAverage(rawB, 12) : rawB;
    const x = d3.scaleTime().domain([monthDate(months[0]), monthDate(months.at(-1))]).range([m.l, W - m.r]);
    const y = d3.scaleLinear().domain([0, d3.max([...u, ...b], (v) => v ?? 0) * 1.1]).nice(4).range([H - m.b, m.t]);
    const svg = d3.create("svg").attr("viewBox", `0 0 ${W} ${H}`).attr("role", "img").attr("aria-label", S.estado.chart_label);
    periodBands(svg.append("g"), x, m.t - 14, H - m.b, per.periods);
    svg.append("g").attr("class", "axis").attr("transform", `translate(${m.l},0)`)
      .call(d3.axisLeft(y).ticks(4).tickFormat((v) => fmt.num(v, 0) + "%")).call((g) => g.select(".domain").remove());
    svg.append("g").attr("class", "axis").attr("transform", `translate(0,${H - m.b})`)
      .call(d3.axisBottom(x).ticks(d3.timeYear.every(narrow ? 2 : 1)).tickFormat(d3.timeFormat("%Y"))).call((g) => g.select(".domain").remove());
    const line = (vals) => d3.line().defined((d, i) => vals[i] != null).x((d, i) => x(monthDate(months[i]))).y((d, i) => y(vals[i]))(months);
    svg.append("path").attr("fill", "none").attr("stroke", "#9A9284").attr("stroke-width", 1.75).attr("d", line(b));
    svg.append("path").attr("fill", "none").attr("stroke", COLORS.trace).attr("stroke-width", 2.5).attr("d", line(u));
    let yu = y(u.at(-1)), yb = y(b.at(-1));
    if (Math.abs(yu - yb) < 26) { if (yu <= yb) yb = yu + 26; else yu = yb + 26; }
    if (Math.abs(yu - yb) < 40) { if (yu <= yb) yb = yu + 40; else yu = yb + 28; }
    const d12 = states.states[uf].Total.d;
    for (const [yy, name, v, cls, extra] of [[yu, uf, u.at(-1), "lbl-strong", fill(S.estado.change_tag, { change: fmt.pp(d12) })],
      [yb, S.estado.brasil, b.at(-1), "lbl-muted", null]]) {
      const t = svg.append("text").attr("class", cls).attr("x", W - m.r + 8).attr("y", yy - 2);
      t.append("tspan").text(`${name} ${fmt.pct(v)}`);
      if (extra && !smooth) t.append("tspan").attr("class", "lbl-muted").attr("x", W - m.r + 8).attr("dy", 13).text(extra);
    }
    const yearAgo = months.length - 13;
    if (yearAgo >= 0 && u[yearAgo] != null) {
      svg.append("circle").attr("cx", x(monthDate(months[yearAgo]))).attr("cy", y(u[yearAgo])).attr("r", 3.5)
        .attr("fill", "#F5F2EB").attr("stroke", COLORS.trace).attr("stroke-width", 1.5);
    }
    const lastX = x(monthDate(months.at(-1)));
    svg.append("circle").attr("cx", lastX).attr("cy", y(u.at(-1))).attr("r", 3.5).attr("fill", COLORS.trace);
    const hit = svg.append("rect").attr("class", "hit").attr("x", m.l).attr("y", m.t).attr("width", W - m.l - m.r).attr("height", H - m.t - m.b);
    hoverable(hit, (ev) => {
      const [mx] = d3.pointer(ev, svg.node());
      const i = d3.bisector((k) => monthDate(k)).center(months, x.invert(mx));
      const p = periodOf(months[i]);
      tip.show(ev.currentTarget, [{ cls: "tip-name", text: `${fmt.monthLong(months[i])}${p ? " · " + periodLabel(p) : ""}` },
        { text: `${labels.uf[uf].name}: ${u[i] == null ? "" : fmt.pct(u[i])}`, color: COLORS.trace },
        { text: `${S.estado.brasil}: ${b[i] == null ? "" : fmt.pct(b[i])}`, color: "#B9B1A2" }], { x: ev.clientX, y: ev.clientY });
    });
    el.replaceChildren(svg.node());
    ready(el);
    table(document.querySelector('[data-table-for="state"]'), null, [S.common.month, labels.uf[uf].name, S.estado.brasil],
      months.map((k, i) => [fmt.monthShort(k), rawU[i] == null ? "" : fmt.pct(rawU[i]), rawB[i] == null ? "" : fmt.pct(rawB[i])]).reverse());
  }

  select.addEventListener("change", () => choose(select.value));
  if (toggle) toggle.addEventListener("change", () => { smooth = toggle.checked; draw(); });
  await choose(select.value);
  onResize(el, draw);
}
