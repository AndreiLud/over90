// Screen 8: pick a state and compare it with Brazil: the 36-month curve, the change by modality
// and how many of its segments are on the attention list.
import { S, fmt, fill, classFill, COLORS, load, tip, table, onResize, ready } from "../lib.js";

export async function render(el, d3) {
  const [national, states, labels] = await Promise.all([load("national.json"), load("states.json"), load("labels.json")]);
  const select = document.querySelector("[data-uf-select]");
  const title = document.querySelector("[data-uf-title]");
  const cutsLine = document.querySelector("[data-uf-cuts]");
  const caption = document.querySelector('[data-caption="state"]');
  const full = S.lang === "pt" ? "label_pt" : "label_en";
  const byName = Object.fromEntries(Object.entries(labels.uf).map(([uf, v]) => [v.name, uf]));
  [...select.options].forEach((o) => { o.value = byName[o.textContent]; });
  select.value = "SP";
  const br = national.series.Total.map((r) => ({ m: r[0], date: new Date(`${r[0]}-01T12:00:00`), rate: r[1] }));
  let data = null;

  async function choose(uf) {
    data = await load(`uf/${uf}.json`);
    const s = states.states[uf].Total;
    const dir = s.d > 0.005 ? "up" : s.d < -0.005 ? "down" : "flat";
    title.textContent = fill(S.s8.title[dir], { name: labels.uf[uf].name, change: fmt.pp(Math.abs(s.d)).replace(/^[+−]/, "") });
    const n = data.cuts.length;
    cutsLine.textContent = fill(S.s8.cuts[n === 0 ? "none" : n === 1 ? "one" : "some"], { n: fmt.num(n, 0) });
    draw();
  }

  function draw() {
    if (!data) return;
    tip.hide();
    const W = el.clientWidth;
    const narrow = W < 640;
    const series = data.series.Total.map((r) => ({ m: r[0], date: new Date(`${r[0]}-01T12:00:00`), rate: r[1] }));
    const name = labels.uf[data.uf].name;
    const lineW = narrow ? W : Math.round(W * 0.58);
    const H = 300;
    const m = { t: 16, r: 96, b: 30, l: 36 };
    const x = d3.scaleTime().domain(d3.extent(series, (d) => d.date)).range([m.l, lineW - m.r]);
    const y = d3.scaleLinear().domain([0, d3.max([...series, ...br], (d) => d.rate) * 1.08]).nice().range([H - m.b, m.t]);
    const pick = (cl) => data.modalities.filter((d) => d.big_enough && d.client === cl).sort((a, b) => b.portfolio - a.portfolio).slice(0, 4).sort((a, b) => b.d - a.d);
    const groups = [["PF", pick("PF")], ["PJ", pick("PJ")]].filter(([, list]) => list.length);
    const mods = groups.flatMap(([, list]) => list);
    const barsH = 26 + mods.length * 26 + groups.length * 22;
    const totalH = narrow ? H + 24 + barsH : Math.max(H, barsH);
    const svg = d3.create("svg").attr("viewBox", `0 0 ${W} ${totalH}`).attr("role", "img").attr("aria-label", S.s8.chart_label);
    const g1 = svg.append("g");
    g1.append("g").attr("class", "grid").attr("transform", `translate(${m.l},0)`)
      .call(d3.axisLeft(y).ticks(5).tickSize(-(lineW - m.l - m.r)).tickFormat(""));
    g1.append("g").attr("class", "axis").attr("transform", `translate(${m.l},0)`)
      .call(d3.axisLeft(y).ticks(5).tickFormat((v) => fmt.num(v, 0) + "%")).call((g) => g.select(".domain").remove());
    g1.append("g").attr("class", "axis").attr("transform", `translate(0,${H - m.b})`)
      .call(d3.axisBottom(x).ticks(4).tickFormat((d) => fmt.monthShort(d3.timeFormat("%Y-%m")(d))));
    const line = d3.line().x((d) => x(d.date)).y((d) => y(d.rate)).curve(d3.curveMonotoneX);
    g1.append("path").attr("fill", "none").attr("stroke", "#9B9488").attr("stroke-width", 1.5).attr("d", line(br));
    g1.append("path").attr("fill", "none").attr("stroke", COLORS.trace).attr("stroke-width", 2.5).attr("d", line(series));
    const lastU = series.at(-1), lastB = br.at(-1);
    let yu = y(lastU.rate), yb = y(lastB.rate);
    if (Math.abs(yu - yb) < 14) { if (yu <= yb) yb = yu + 14; else yu = yb + 14; }
    g1.append("text").attr("class", "lbl-strong").attr("x", lineW - m.r + 8).attr("y", yu + 4).text(`${data.uf} ${fmt.pct(lastU.rate)}`);
    g1.append("text").attr("class", "lbl-muted").attr("x", lineW - m.r + 8).attr("y", yb + 4).text(`${S.s8.brasil} ${fmt.pct(lastB.rate)}`);
    // Modality bars.
    const bx0 = narrow ? 0 : lineW + 24;
    const bw = narrow ? W : W - bx0;
    const by0 = narrow ? H + 24 : 0;
    const g2 = svg.append("g").attr("transform", `translate(${bx0},${by0})`);
    g2.append("text").attr("class", "lbl-muted").attr("x", 0).attr("y", 12).text(S.s8.mods);
    const ext = d3.extent([0, ...mods.map((d) => d.d)]);
    const lw = Math.min(150, bw * 0.45);
    const bxs = d3.scaleLinear().domain(ext).nice().range([lw, bw - 56]);
    let yy = 20;
    const place = [];
    for (const [cl, list] of groups) {
      g2.append("text").attr("class", "lbl-strong").attr("x", 0).attr("y", yy + 16).text(cl === "PF" ? S.common.pf : S.common.pj);
      yy += 22;
      for (const d of list) { place.push([d, yy]); yy += 26; }
    }
    place.forEach(([d, yy]) => {
      g2.append("text").attr("class", "lbl").attr("x", lw - 8).attr("y", yy + 13).attr("text-anchor", "end")
        .text(labels.modality[d.modality][S.lang === "pt" ? "short_pt" : "short_en"]);
      const a = bxs(0), b = bxs(d.d);
      g2.append("rect").attr("x", Math.min(a, b)).attr("y", yy + 3).attr("width", Math.max(1, Math.abs(b - a))).attr("height", 14)
        .attr("fill", classFill(d.d))
        .on("pointerenter", (ev) => tip.show(null, [
          { cls: "tip-value", text: `${fmt.pct(d.rate)}  (${fmt.pp(d.d)})` },
          { cls: "tip-name", text: `${name} · ${labels.modality[d.modality][full]} · ${d.client === "PF" ? S.common.pf : S.common.pj}` },
          { text: fill(S.common.range, { lo: fmt.signed(d.band_lo_pp), hi: fmt.signed(d.band_hi_pp) }) },
          { text: fill(S.common.portfolio, { value: fmt.money(d.portfolio) }) },
        ], { x: ev.clientX, y: ev.clientY })).on("pointerleave", () => tip.hide());
      g2.append("text").attr("class", "lbl").attr("x", bw - 50).attr("y", yy + 14).text(fmt.signed(d.d));
    });
    g2.append("line").attr("x1", bxs(0)).attr("x2", bxs(0)).attr("y1", 20).attr("y2", yy).attr("stroke", "#1C1B18");
    el.replaceChildren(svg.node());
    ready(el);
    if (caption) caption.textContent = fill(S.s8.caption, { start: fmt.monthShort(series[0].m), end: fmt.monthShort(lastU.m) });
    table(document.querySelector('[data-table-for="state"]'), null,
      [S.s2.col_month, name, S.s8.brasil],
      series.map((d, i) => [fmt.monthShort(d.m), fmt.pct(d.rate, 2), fmt.pct(br[i] ? br[i].rate : NaN, 2)]));
  }

  select.addEventListener("change", () => choose(select.value));
  await choose(select.value);
  onResize(el, draw);
}
