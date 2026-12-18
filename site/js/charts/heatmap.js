// Detail "Ver por tipo de crédito" of the screen estados: one small map per credit group (labels.json
// modality_groups, in that order, "Outras" last), on the same diverging scale as the main map and with
// no numbers in the squares; "X de N em alta" under each (N: states large enough to compare; the hatched
// ones counted apart). Pointing at a state (mouse, tap or arrow keys) outlines it in every map with its code
// and writes its five changes in the fixed line under the maps; on desktop a
// tip gives the square under the mouse. Title, support and table follow the PF / PJ buttons. The full
// grid of numbers stays as a table below. Hatched: too small a portfolio to compare.
import { S, fmt, fill, h, load, onResize, ready, renderReading, segmented } from "../lib.js";
import { estadosData, showTip, hideTip, usual } from "./map.js";

const E = S.estados;
const C = E.calor;
const COLS = ["rate", "d", "band_lo_pp", "band_hi_pp", "portfolio", "big_enough", "above_range"];

export async function render(el) {
  const [heat, labels] = await Promise.all([load("heatmap.json"), load("labels.json")]);
  const D = estadosData();
  const P = D.palette;
  const box = el.closest("#calor");
  const title = box.querySelector("[data-calor-title]");
  const support = box.querySelector("[data-calor-support]");
  const readout = box.querySelector('[data-readout-for="heatmap"]');
  const tableBox = box.querySelector('[data-table-for="heatmap"]');
  const tableCap = box.querySelector("[data-calor-table-cap]");
  const fine = matchMedia("(hover: hover) and (pointer: fine)");
  const ufs = Object.keys(labels.uf);
  const grid = Object.fromEntries(ufs.map((uf) => [uf, [labels.uf[uf].grid_x, labels.uf[uf].grid_y]]));
  const name = (uf) => labels.uf[uf].name;
  const colour = (d) => {
    if (d == null || fmt.signed(d) === fmt.signed(0)) return P.flat;
    const k = P.breaks.filter((b) => Math.abs(d) >= b).length;
    return (d > 0 ? P.rise : P.fall)[k];
  };
  let client = "PF";
  let current = null;           // selected state (null: Brasil)
  let touched = false;

  const cellOf = (uf, g) => {
    const c = heat.group_cells[client]?.[uf]?.[g];
    return c ? Object.fromEntries(COLS.map((k, i) => [k, c[i]])) : null;
  };
  const groups = () => D.calor[client].groups;

  const reading = (uf) => {
    const head = [uf ? name(uf) : S.common.series_total, E.groups[client]];
    const rows = groups().map((g) => {
      if (!uf) {
        const n = heat.group_national[`${client}|${g.id}`];
        return { label: g.short, value: n ? fmt.signedPoints(n[1]) : "" };
      }
      const c = cellOf(uf, g.id);
      if (!c || c.d == null) return { label: g.short, value: "" };
      return { label: g.short, value: c.big_enough ? fmt.signedPoints(c.d) : C.small };
    });
    return { head, rows };
  };
  const hint = () => (touched ? null : fine.matches ? C.hint_fine : C.hint_touch);
  const write = () => renderReading(readout, reading(current), { hint: hint() });

  let maps = null;
  // The pointed state is outlined in every map and shows its code, in ink or paper, whichever reads better.
  const lum = (hex) => {
    const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const inkOn = (hex) => {
    if (!hex) return P.ink;
    const l = lum(hex);
    return (l + 0.05) / (lum(P.ink) + 0.05) >= (lum(P.paper) + 0.05) / (l + 0.05) ? P.ink : P.paper;
  };
  const mark = () => {
    for (const t of maps.querySelectorAll(".gm-t.is-on")) { t.classList.remove("is-on"); t.textContent = ""; }
    if (current) {
      for (const t of maps.querySelectorAll(`.gm-t[data-uf="${current}"]`)) {
        t.classList.add("is-on");
        t.textContent = current;
        t.style.setProperty("--gm-ink", inkOn(t.style.getPropertyValue("--c").trim()));
      }
    }
  };
  const select = (uf) => { current = uf; touched = uf != null; write(); mark(); };

  function draw() {
    hideTip();
    const v = D.calor[client];
    if (title) title.textContent = v.title;
    if (support) support.textContent = v.support;
    maps = h("div", { class: "gm", role: "group", tabindex: "0", "aria-label": `${C.chart_label} ${C.keys}`,
      "aria-describedby": readout.id || (readout.id = "calor-readout") });
    for (const g of v.groups) {
      const tiles = ufs.map((uf) => {
        const c = cellOf(uf, g.id);
        const [x, y] = grid[uf];
        const cls = !c || c.d == null ? "gm-t is-none" : c.big_enough ? "gm-t" : "gm-t is-small";
        const style = `grid-area:${y + 1}/${x + 1}` + (c && c.d != null && c.big_enough ? `;--c:${colour(c.d)}` : "");
        return h("span", { class: cls, style, "data-uf": uf, "data-group": g.id });
      });
      maps.append(h("figure", { class: "gm-map", "data-group": g.id },
        h("figcaption", { class: "gm-title" }, g.short),
        h("div", { class: "gm-grid", "aria-hidden": "true" }, tiles),
        h("p", { class: "gm-count" }, g.count)));
    }
    el.replaceChildren(maps);
    wire();
    write(); mark();
    measure();
    table();
    ready(el);
  }

  // The fixed line keeps the height of its tallest reading, so the page does not jump on a tap.
  function measure() {
    readout.style.minHeight = "";
    const probe = h("div", { class: "k-readout", "aria-hidden": "true", style: `position:absolute;visibility:hidden;pointer-events:none;left:0;top:0;width:${readout.clientWidth}px` });
    readout.after(probe);   // inside the screen, so its readout rules apply
    let max = 0;
    for (const uf of [null, ufs[0]]) { renderReading(probe, reading(uf), { hint: uf ? null : hint() }); max = Math.max(max, probe.offsetHeight); }
    probe.remove();
    readout.style.minHeight = `${Math.ceil(max)}px`;
  }

  function cellTip(uf, g) {
    const c = cellOf(uf, g.id);
    const head = [name(uf), g.label];
    if (!c || c.d == null) return { head, rows: [] };
    if (!c.big_enough) return { head, rows: [{ label: fill(C.tip_small, { value: fmt.money(c.portfolio) }) }] };
    return { head, rows: [
      { value: fmt.move(c.d, { span: E.in_12 }), note: fill(E.from_to, { from: fmt.pct(c.rate - c.d), to: fmt.pct(c.rate) }) },
      { label: usual(c) },
      { label: fill(C.tip_portfolio, { value: fmt.money(c.portfolio) }) },
    ], foot: client === "PJ" ? E.tip_pj : null };
  }

  function wire() {
    const tileAt = (e) => e.target.closest?.(".gm-t");
    maps.addEventListener("pointermove", (e) => {
      if (e.pointerType !== "mouse") return;
      const t = tileAt(e);
      if (!t) { hideTip(); if (!touched) { current = null; mark(); write(); } return; }
      const g = groups().find((x) => x.id === t.dataset.group);
      if (current !== t.dataset.uf) { current = t.dataset.uf; mark(); renderReading(readout, reading(current)); }
      showTip(cellTip(t.dataset.uf, g), e.clientX, e.clientY);
    });
    maps.addEventListener("pointerleave", (e) => {
      if (e.pointerType !== "mouse") return;
      hideTip();
      if (!touched) { current = null; write(); mark(); } else { write(); mark(); }
    });
    // A tap on a phone: the line under the maps sticks to the bottom of the window while they are in view
    // (styles/base.css .k-ro-sticky, as chartReadout does), so the numbers show next to the tapped state.
    maps.addEventListener("click", (e) => {
      const t = tileAt(e);
      if (!t) return;
      select(t.dataset.uf);
      if (!fine.matches) readout.classList.add("k-ro-sticky");
    });
    const step = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] };
    maps.addEventListener("keydown", (e) => {
      if (e.key === "Escape") { e.preventDefault(); hideTip(); select(null); readout.classList.remove("k-ro-sticky"); return; }
      if (e.key === "Home" || e.key === "End") { e.preventDefault(); select(e.key === "Home" ? ufs[0] : ufs.at(-1)); return; }
      const dir = step[e.key];
      if (!dir) return;
      e.preventDefault();
      if (!current) { select(ufs[0]); return; }
      const [cx, cy] = grid[current];
      let best = null, bestScore = Infinity;
      for (const uf of ufs) {
        if (uf === current) continue;
        const [x, y] = grid[uf];
        const along = (x - cx) * dir[0] + (y - cy) * dir[1];
        if (along <= 0) continue;
        const score = along + 2 * (Math.abs((x - cx) * dir[1]) + Math.abs((y - cy) * dir[0]));
        if (score < bestScore) { bestScore = score; best = uf; }
      }
      if (best) select(best);
    });
  }

  // Full grid of numbers: Brasil, then the states in alphabetical order.
  function table() {
    const v = D.calor[client];
    if (tableCap) tableCap.textContent = v.table_caption;
    const cols = [C.col_state, ...v.groups.map((g) => g.label)];
    const nat = (g) => heat.group_national[`${client}|${g}`];
    const rows = [[S.common.series_total, ...v.groups.map((g) => (nat(g.id) ? fmt.signed(nat(g.id)[1]) : ""))],
      ...[...ufs].sort((a, b) => name(a).localeCompare(name(b), S.locale)).map((uf) => [name(uf), ...v.groups.map((g) => {
        const c = cellOf(uf, g.id);
        return !c || c.d == null ? "" : fmt.signed(c.d) + (c.big_enough ? "" : "*");
      })])];
    const t = h("table", { class: "k-table" },
      h("thead", {}, h("tr", {}, cols.map((c, j) => h("th", { scope: "col", class: j ? "k-n" : null }, c)))),
      h("tbody", {}, rows.map((r) => h("tr", {}, r.map((c, j) => (j ? h("td", { class: "k-n" }, c) : h("th", { scope: "row" }, c)))))));
    tableBox.replaceChildren(t);
  }

  const pick = (c) => {
    if (c === client) return;
    client = c;
    for (const b of box.querySelectorAll('[data-seg="heat-client"] button')) b.setAttribute("aria-pressed", String(b.dataset.client === c));
    draw();
  };
  segmented("heat-client", "client", (c) => { client = c; draw(); });
  // Opening the detail with individuals or businesses picked on the map starts on the same client type.
  const fromMap = () => document.querySelector('[data-seg="map"] [aria-pressed="true"]')?.dataset.group;
  box.closest(".k-panel")?.addEventListener("k-open", () => { const g = fromMap(); if (g === "PF" || g === "PJ") pick(g); });
  const g0 = fromMap();
  if (g0 === "PF" || g0 === "PJ") {
    client = g0;
    for (const b of box.querySelectorAll('[data-seg="heat-client"] button')) b.setAttribute("aria-pressed", String(b.dataset.client === g0));
  }
  draw();
  onResize(el, measure);
}
