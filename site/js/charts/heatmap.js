// Screen: 12-month change of the rate by state and modality, for individuals or businesses.
// Rows (states) and columns (the four largest modalities, then "other") are ordered by value; the
// diverging scale is centred on zero. Hatched cells have too small a portfolio to compare.
import { S, fmt, classFill, inkOn, scaleLegend, load, tip, table, segmented, onResize, ready, hoverable } from "../lib.js";

export async function render(el, d3) {
  const [heat, states, labels, facts] = await Promise.all([load("heatmap.json"), load("states.json"), load("labels.json"), load("facts.json")]);
  const support = document.querySelector("#calor .support");
  const lab = S.lang === "pt" ? "short_pt" : "short_en";
  const full = S.lang === "pt" ? "label_pt" : "label_en";
  let client = "PF";

  function model() {
    const nat = (m) => heat.national[`${client}|${m}`];
    // The modality of the title goes first and orders the states; the others follow by national change.
    const lead = (facts.heatmap[client.toLowerCase()] || {}).modality || heat.top[client][0];
    const mods = [lead, ...[...heat.top[client]].filter((m) => m !== lead).sort((a, b) => (nat(b)?.[1] ?? 0) - (nat(a)?.[1] ?? 0))];
    const cols = [...mods.map((m) => ({ id: m, name: m === "outros" ? labels.modality[m][full] : labels.modality[m][lab], full: labels.modality[m][full], lead: m === lead })),
      { id: "other", name: S.calor.other, full: S.calor.other }];
    const cell = (uf, col) => {
      if (uf === "BR" && col.id !== "other") {
        const n = nat(col.id);
        return n ? { rate: n[0], d: n[1], big: true } : { d: null };
      }
      const c = col.id === "other" ? heat.other[client]?.[uf] : heat.cells[client]?.[uf]?.[col.id];
      return c ? { rate: c[0], d: c[1], lo: c[2], hi: c[3], portfolio: c[4], big: c[5] } : { d: null };
    };
    const leadD = (uf) => heat.cells[client]?.[uf]?.[lead]?.[1] ?? -Infinity;
    const ufs = Object.keys(states.states).sort((a, b) => leadD(b) - leadD(a));
    const rows = [{ uf: "BR", name: S.calor.brasil, short: "BR", br: true }, ...ufs.map((uf) => ({ uf, name: labels.uf[uf].name, short: uf }))]
      .map((r) => ({ ...r, cells: cols.map((c) => cell(r.uf, c)) }));
    return { cols, rows, lead };
  }

  function draw() {
    tip.hideWithin(el);
    const { cols, rows, lead } = model();
    const W = el.clientWidth;
    const narrow = W < 600;
    const labelW = narrow ? 34 : 150;
    const headH = narrow ? 40 : 40;
    const cw = Math.min(118, Math.floor((W - labelW - 4) / cols.length));
    const ch = 20;
    const H = headH + rows.length * (ch + 2) + 12;
    const svg = d3.create("svg").attr("viewBox", `0 0 ${W} ${H}`).attr("role", "img").attr("aria-label", S.calor.chart_label);
    const pat = svg.append("defs").append("pattern").attr("id", "hatch").attr("width", 6).attr("height", 6)
      .attr("patternUnits", "userSpaceOnUse").attr("patternTransform", "rotate(45)");
    pat.append("rect").attr("width", 6).attr("height", 6).attr("fill", "#ECE7DC");
    pat.append("line").attr("x1", 0).attr("y1", 0).attr("x2", 0).attr("y2", 6).attr("stroke", "#B9B1A2").attr("stroke-width", 1.5);
    cols.forEach((c, j) => {
      const cx = labelW + j * cw + cw / 2;
      const words = narrow ? c.name.split(" ") : [c.name];
      const t = svg.append("text").attr("class", c.lead ? "lbl-strong" : "lbl").attr("x", cx).attr("y", headH - 10 - (words.length - 1) * 12)
        .attr("text-anchor", "middle").attr("font-size", narrow ? 10 : null);
      words.forEach((w, k) => t.append("tspan").attr("x", cx).attr("dy", k ? 12 : 0).text(w));
    });
    rows.forEach((row, i) => {
      const y = headH + i * (ch + 2) + (row.br ? 0 : 6);
      svg.append("text").attr("class", row.br ? "lbl-strong" : "lbl").attr("x", labelW - 8).attr("y", y + ch / 2 + 4)
        .attr("text-anchor", "end").text(narrow ? row.short : row.name);
      row.cells.forEach((c, j) => {
        const x = labelW + j * cw;
        const show = c.d != null && c.big;
        const color = show ? classFill(c.d) : null;
        const rect = svg.append("rect").attr("x", x + 1).attr("y", y).attr("width", cw - 2).attr("height", ch).attr("rx", 1)
          .attr("fill", show ? color : (c.d == null ? "transparent" : "url(#hatch)")).attr("opacity", cols[j].lead || row.br ? 1 : 0.72);
        if ((row.br || cols[j].lead) && show) {
          svg.append("text").attr("x", x + cw / 2).attr("y", y + ch / 2 + 4).attr("text-anchor", "middle")
            .attr("font-size", 11).attr("font-weight", 600).attr("fill", inkOn(color)).text(fmt.signed(c.d));
        }
        if (c.d == null) return;
        hoverable(rect, (ev) => {
          const lines = [{ cls: "tip-value", text: `${fmt.pct(c.rate)}  (${fmt.pp(c.d)})` },
            { cls: "tip-name", text: `${row.name} · ${cols[j].full}` }];
          if (c.lo != null) lines.push({ text: S.common.range.replace("{lo}", fmt.signed(c.lo)).replace("{hi}", fmt.signed(c.hi)) });
          if (c.portfolio != null) lines.push({ text: S.common.portfolio.replace("{value}", fmt.money(c.portfolio)) });
          if (!c.big) lines.push({ text: S.common.small });
          tip.show(ev.currentTarget, lines, { x: ev.clientX, y: ev.clientY });
        });
      });
    });
    el.replaceChildren(scaleLegend({ hatch: S.common.small_key }), svg.node());
    if (support) support.textContent = S.calor.support.replace("{mod_lc}", (labels.modality[lead][full] || "").toLowerCase());
    ready(el);
    table(document.querySelector('[data-table-for="heatmap"]'), null, [S.common.state, ...cols.map((c) => c.full)],
      rows.map((r) => [r.name, ...r.cells.map((c) => (c.d == null ? "" : fmt.signed(c.d) + (!c.big ? "*" : "")))]));
  }

  segmented("heat-client", "client", (v) => { client = v; draw(); });
  draw();
  onResize(el, draw);
}
