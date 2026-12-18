// Screen 4: change of the rate over 12 months by state (or size band) and modality, for
// individuals or businesses. Striped cells have loans below the minimum portfolio.
import { S, fmt, fill, classFill, inkOn, scaleLegend, load, tip, table, segmented, onResize, ready } from "../lib.js";

export async function render(el, d3) {
  const [heat, states, labels, dec] = await Promise.all([load("heatmap.json"), load("states.json"),
    load("labels.json"), load("decomposition.json")]);
  const lab = S.lang === "pt" ? "short_pt" : "short_en";
  const full = S.lang === "pt" ? "label_pt" : "label_en";
  let client = "PF", rowsMode = "uf";
  const caption = document.querySelector('[data-caption="heatmap"]');
  const captionUf = caption ? caption.textContent : "";
  const big = (v) => v >= 5e8;

  function cellsFor() {
    const mods = heat.modalities[client].filter((m) => heat.national[`${client}|${m}`][2] >= 0.01);
    if (rowsMode === "uf") {
      const ufs = Object.keys(heat.cells[client]).sort((a, b) => states.states[b][client].d - states.states[a][client].d);
      const rows = [{ key: "BR", name: S.s4.brasil, short: "BR", br: true, cells: mods.map((m) => {
        const n = heat.national[`${client}|${m}`];
        return { m, rate: n[0], d: n[1], big: n[3] };
      }) }];
      for (const uf of ufs) rows.push({ key: uf, name: labels.uf[uf].name, short: uf, cells: mods.map((m) => {
        const c = heat.cells[client][uf][m];
        return c ? { m, rate: c[0], d: c[1], lo: c[2], hi: c[3], portfolio: c[4], big: c[5], above: c[6] } : { m, d: null };
      }) });
      return { mods, rows };
    }
    const sizes = Object.entries(labels.size).filter(([, v]) => v.client === client).sort((a, b) => a[1].sort - b[1].sort);
    const reclass = Object.fromEntries(dec.sizes.filter((s) => s.client === client).map((s) => [s.size_id, s.reclassified]));
    const rows = sizes.map(([id, v]) => ({ key: id, name: v[full], short: v[lab], reclass: reclass[id], cells: mods.map((m) => {
      const c = dec.modality_size.find((x) => x.client === client && x.modality_id === m && x.size_id === id);
      return c ? { m, rate: c.rate, d: c.d_rate, portfolio: c.portfolio, big: c.big_enough, reclass: c.reclassified } : { m, d: null };
    }) }));
    return { mods, rows };
  }

  function draw() {
    tip.hide();
    const { mods, rows } = cellsFor();
    const W = el.clientWidth;
    const narrow = W < 600;
    const labelW = rowsMode === "uf" ? (narrow ? 40 : 150) : (narrow ? 112 : 210);
    const headH = narrow ? 92 : 44;
    const padR = narrow ? 48 : 4;
    const cw = Math.min(110, Math.floor((W - labelW - padR) / mods.length));
    const ch = rowsMode === "uf" ? 22 : 30;
    const H = headH + rows.length * (ch + 2) + 12;
    const svg = d3.create("svg").attr("viewBox", `0 0 ${W} ${H}`).attr("role", "img").attr("aria-label", S.s4.chart_label);
    const defs = svg.append("defs");
    const pat = defs.append("pattern").attr("id", "hatch").attr("width", 6).attr("height", 6)
      .attr("patternUnits", "userSpaceOnUse").attr("patternTransform", "rotate(45)");
    pat.append("rect").attr("width", 6).attr("height", 6).attr("fill", "#ECE7DC");
    pat.append("line").attr("x1", 0).attr("y1", 0).attr("x2", 0).attr("y2", 6).attr("stroke", "#B9B1A2").attr("stroke-width", 1.5);
    // Column heads.
    mods.forEach((m, j) => {
      const cx = labelW + j * cw + cw / 2;
      const t = svg.append("text").attr("class", "lbl").attr("font-size", 11).text(labels.modality[m][lab]);
      if (narrow) t.attr("transform", `translate(${cx - 4},${headH - 6}) rotate(-50)`);
      else t.attr("x", cx).attr("y", headH - 10).attr("text-anchor", "middle");
    });
    rows.forEach((row, i) => {
      const y = headH + i * (ch + 2) + (row.br ? 0 : 6);
      svg.append("text").attr("class", row.br ? "lbl-strong" : "lbl").attr("x", labelW - 8).attr("y", y + ch / 2 + 4)
        .attr("text-anchor", "end").text((narrow && row.short ? row.short : row.name) + (row.reclass ? " ◆" : ""));
      row.cells.forEach((c, j) => {
        const x = labelW + j * cw;
        const show = c.d != null && (c.big || row.br);
        const color = show ? classFill(c.d) : null;
        const rect = svg.append("rect").attr("x", x + 1).attr("y", y).attr("width", cw - 2).attr("height", ch)
          .attr("rx", 1).attr("fill", show ? color : (c.d == null ? "transparent" : "url(#hatch)"));
        if (row.br && show) {
          svg.append("text").attr("x", x + cw / 2).attr("y", y + ch / 2 + 4).attr("text-anchor", "middle")
            .attr("font-size", 11).attr("font-weight", 600).attr("fill", inkOn(color)).text(fmt.signed(c.d));
        }
        if (c.above && show) {
          svg.append("circle").attr("cx", x + cw - 6).attr("cy", y + 5).attr("r", 2.5).attr("fill", inkOn(color));
        }
        if (c.d == null) return;
        rect.on("pointerenter", (ev) => {
          const lines = [
            { cls: "tip-value", text: `${fmt.pct(c.rate)}  (${fmt.pp(c.d)})` },
            { cls: "tip-name", text: `${row.name} · ${labels.modality[c.m][full]}` },
          ];
          if (c.lo != null) lines.push({ text: fill(S.common.range, { lo: fmt.signed(c.lo), hi: fmt.signed(c.hi) }) });
          if (c.portfolio != null) lines.push({ text: fill(S.common.portfolio, { value: fmt.money(c.portfolio) }) });
          if (!c.big && !row.br) lines.push({ text: S.common.small });
          if (c.reclass || row.reclass) lines.push({ cls: "tip-flag", text: S.s4.reclass });
          if (c.above) lines.push({ cls: "tip-flag", text: S.common.above_mark });
          tip.show(null, lines, { x: ev.clientX, y: ev.clientY });
        }).on("pointerleave", () => tip.hide());
      });
    });
    const legend = rowsMode === "uf"
      ? scaleLegend({ dot: S.common.above_mark, hatch: S.common.small_key })
      : scaleLegend({ hatch: S.common.small_key, extra: S.s4.reclass_key });
    el.replaceChildren(legend, svg.node());
    ready(el);
    if (caption) caption.textContent = rowsMode === "uf" ? captionUf
      : fill(S.s4.caption_size, { size_word: client === "PF" ? S.s4.size_word_pf : S.s4.size_word_pj });
    table(document.querySelector('[data-table-for="heatmap"]'), null,
      [rowsMode === "uf" ? S.s1.col_state : S.s4.rows_size, ...mods.map((m) => labels.modality[m][lab])],
      rows.map((r) => [r.name + (r.reclass ? " ◆" : ""), ...r.cells.map((c) => (c.d == null ? "" : fmt.signed(c.d) + (!c.big && !r.br ? "*" : "")))]));
  }

  segmented("heat-client", "client", (v) => { client = v; draw(); });
  segmented("heat-rows", "rows", (v) => { rowsMode = v; draw(); });
  draw();
  onResize(el, draw);
}
