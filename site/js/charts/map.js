// Map of the states in squares (screen estados). The squares, the sentences and the colours of the three
// client types are written by src/over90/screens/estados.py (the JSON in [data-estados-data]); this
// module swaps them when the Total / PF / PJ buttons change, keeps the table in step, writes the state
// under the mouse or the keyboard in the fixed readout beside the map (from 600 px; Brasil by default), sizes
// the squares to the window, and takes a click or a tap to the next chapter with the state picked.
//
// Hook with the screen "estado" (chapter 6): a click on a state sets location.hash to "#estado?uf=XX"
// (read it on load and on hashchange) and dispatches a CustomEvent "over90:state" on document with
// detail { uf: "XX", from: "estados" }; then it scrolls to #estado.
import { S, fmt, fill, h, load, ready, renderReading, segmented, showTip as kitTip, hideTip as kitHide } from "../lib.js";

const E = S.estados;
let data = null;
/** The texts, tiles and palette written by render (one JSON per page). */
export function estadosData() {
  if (!data) data = JSON.parse(document.querySelector("[data-estados-data]").textContent);
  return data;
}

/* ------------------------------------------------------------------ floating tip (calor, desktop) */

let scrollHides = false, tipY = 0;
/** The page's tip (lib.js showTip) owned by this screen (data-tip-for="estados"), placed next to a point in
 * viewport coordinates. It closes when the page moves under it (a late scroll event of a move that ended
 * before the tip showed does not count); hideTip closes it only if this screen showed it. Only the small
 * maps of the detail (heatmap.js) use it: the main map writes into its fixed readout instead. */
export function showTip(content, cx, cy) {
  if (!scrollHides) {
    scrollHides = true;
    addEventListener("scroll", () => { if (Math.abs(scrollY - tipY) > 2) hideTip(); }, { passive: true });
  }
  tipY = scrollY;
  kitTip(content, cx, cy, { owner: "estados" });
}
export const hideTip = () => kitHide("estados");
export const usual = (s) => (s.above_range ? E.usual.above : s.d < s.band_lo_pp ? E.usual.below : E.usual.within);

/* ------------------------------------------------------------------ the map */

export async function render(body) {
  const map = body.querySelector("[data-map]");
  if (!map) return;
  const screen = body.closest("section");
  const fig = body.closest("figure");
  const D = estadosData();
  const [states, facts] = await Promise.all([load("states.json"), load("facts.json")]);
  const tiles = [...map.querySelectorAll(".tile")];
  const byUf = Object.fromEntries(tiles.map((t) => [t.dataset.uf, t]));
  const title = screen.querySelector("[data-map-title]");
  const support = screen.querySelector("[data-map-support]");
  const key = screen.querySelector("[data-map-key]");
  const legend = key?.querySelector("[data-map-legend]");
  const brLabel = key?.querySelector("[data-map-br]");
  const topTitle = screen.querySelector("[data-map-top-title]");
  const topList = screen.querySelector("[data-map-top-list]");
  const readout = body.querySelector('[data-readout-for="map"]');
  const more = screen.querySelector(".k-more");
  const fine = matchMedia("(hover: hover) and (pointer: fine)");
  const wide = matchMedia("(min-width: 600px)");        // readout beside or under the map
  const two = matchMedia("(min-width: 760px)");         // map and readout in two columns
  let group = "Total";
  let shown = null;                                       // state in the readout (null: Brasil)

  /* ---------- readout ---------- */
  const nameOf = (uf) => byUf[uf].getAttribute("aria-label").split(":")[0];
  const names = Object.fromEntries(tiles.map((t) => [t.dataset.uf, nameOf(t.dataset.uf)]));
  const national = (g) => {
    const n = facts.national[g.toLowerCase()];
    return { d: n.change_pp, rate: n.rate, prev_rate: n.prev_rate, band_lo_pp: n.band_lo_pp, above_range: n.above_range,
      portfolio: n.portfolio };
  };
  const reading = (uf, g = group) => {
    const s = uf ? states.states[uf][g] : national(g);
    const rows = [
      { value: fmt.moveYear(states.month, s.d, { span: E.in_12 }), note: fill(E.from_to, { from: fmt.pct(s.prev_rate), to: fmt.pct(s.rate) }) },
      { label: usual(s) },
      { label: uf ? fill(E.tip_portfolio, { value: fmt.money(s.portfolio), share: fmt.pctOf(s.share, 1) })
        : fill(E.portfolio, { value: fmt.money(s.portfolio) }) },
    ];
    const go = uf ? (fine.matches ? E.tip_go : null) : (fine.matches ? E.hint.point : E.hint.touch);
    const foot = [g === "PJ" ? E.tip_pj : null, go].filter(Boolean).join(" ");
    return { head: [uf ? names[uf] : S.common.series_total, E.groups[g]], rows, foot: foot || null };
  };
  const show = (uf) => {
    shown = uf;
    if (readout && wide.matches) renderReading(readout, reading(uf));
  };
  // The readout keeps the height of its longest reading, so the column does not jump under the mouse.
  const reserveReadout = () => {
    if (!readout) return;
    readout.style.minHeight = "";
    if (!wide.matches) return;
    const probe = h("div", { class: "k-readout map-readout", style: `display:block;position:absolute;visibility:hidden;left:-9999px;top:0;width:${readout.clientWidth}px` });
    body.append(probe);
    let max = 0;
    for (const g of Object.keys(D.variants)) {
      for (const uf of [null, ...Object.keys(byUf)]) { renderReading(probe, reading(uf, g)); max = Math.max(max, probe.offsetHeight); }
    }
    probe.remove();
    readout.style.minHeight = `${Math.ceil(max)}px`;
  };

  // Mouse: the state under it; keyboard: the focused state. Leaving the map brings Brasil back.
  map.addEventListener("pointermove", (e) => {
    if (e.pointerType !== "mouse") return;
    const t = e.target.closest(".tile");
    const uf = t ? t.dataset.uf : (map.contains(document.activeElement) && document.activeElement.matches(":focus-visible") ? document.activeElement.dataset.uf : null);
    if (uf !== shown) show(uf);
  });
  map.addEventListener("pointerleave", (e) => {
    if (e.pointerType !== "mouse") return;
    const f = map.contains(document.activeElement) && document.activeElement.matches(":focus-visible") ? document.activeElement.dataset.uf : null;
    show(f);
  });
  map.addEventListener("focusin", (e) => { const t = e.target.closest(".tile"); if (t && t.matches(":focus-visible")) show(t.dataset.uf); });
  map.addEventListener("focusout", (e) => { if (!map.contains(e.relatedTarget)) show(null); });

  /* ---------- size of the squares ---------- */
  // The squares take what is left of the window. From 760 px: kicker to detail buttons fit the window under
  // the bar, sized for the longest title and support, so the screen does not change size with the client type;
  // when the versions differ by one line at most (from 600 px), that line stays reserved under the support and
  // the map does not move on a toggle (a larger difference would leave a visible gap, so there the map moves).
  // Narrower: with the kicker under the bar, title and map show together (on a phone the map at most 60% of
  // the window, sized for the first view, Total; the other client types keep that size).
  let room = 0, first = 0;
  const reserve = () => {
    room = 0; first = 0;
    if (!title || !support) return;
    support.style.minHeight = "";
    const keep = [title.textContent, support.textContent];
    for (const [g, v] of Object.entries(D.variants)) {
      title.textContent = v.title; support.textContent = v.support;
      const hh = title.offsetHeight + support.offsetHeight;
      room = Math.max(room, hh);
      if (g === "Total") first = hh;
    }
    [title.textContent, support.textContent] = keep;
  };
  const line = () => parseFloat(getComputedStyle(title).lineHeight) || 45;
  const hold = () => {
    if (!room || !support) return;
    support.style.minHeight = "";
    if (!wide.matches) return;
    const now = title.offsetHeight + support.offsetHeight;
    if (room - now > 0 && room - now <= line() + 1) support.style.minHeight = `${room - title.offsetHeight}px`;
  };
  const fit = () => {
    fig.style.removeProperty("--tile");
    const cs = getComputedStyle(screen);
    const px = (name) => parseFloat(cs.getPropertyValue(name)) || 0;
    const barH = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--bar-h")) || 48;
    const gap = px("--tile-gap");
    const lo = wide.matches ? px("--tile-min") : px("--tile-min-phone");
    const side = two.matches ? px("--side-min") + px("--side-gap") : 0;
    let tile = Math.floor(Math.min(px("--tile-max"), (body.clientWidth - side - 5 * gap) / 6));
    if (!wide.matches) tile = Math.min(tile, Math.floor((0.6 * innerHeight - 7 * gap) / 8));
    tile = Math.max(lo, tile);
    const kicker = screen.querySelector(".k-kicker");
    for (let i = 0; i < 6; i++) {
      fig.style.setProperty("--tile", `${tile}px`);
      const now = title.offsetHeight + support.offsetHeight;
      const m = map.getBoundingClientRect();
      const top = kicker.getBoundingClientRect().top;
      let over;
      if (two.matches && more) {
        over = more.getBoundingClientRect().bottom - top + Math.max(0, room - now) - (innerHeight - barH - 16);
        // The right column is taller than the map: smaller squares would not shorten the screen.
        if (over > 0 && body.getBoundingClientRect().height > m.height + 1) break;
      } else {
        // From 600 px hold() keeps the longest version's room under the support; on a phone the first view counts.
        over = m.bottom - top + ((wide.matches ? room : first) - now) - (innerHeight - barH - 16 - 8);
      }
      if (over <= 0) break;
      const next = Math.max(lo, tile - Math.ceil(over / 8));
      if (next === tile) break;
      tile = next;
    }
  };

  /* ---------- keyboard ---------- */
  // One tab stop for the whole map; arrow keys move to the nearest state in that direction.
  const pos = (t) => [Number(t.dataset.x), Number(t.dataset.y)];
  const focusTile = (t) => { for (const o of tiles) o.tabIndex = o === t ? 0 : -1; t.focus(); };
  tiles.forEach((t, i) => { t.tabIndex = i === 0 ? 0 : -1; });
  const step = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] };
  map.addEventListener("keydown", (e) => {
    const cur = e.target.closest(".tile");
    if (!cur) return;
    if (e.key === "Escape") { show(null); return; }
    if (e.key === "Home" || e.key === "End") { e.preventDefault(); focusTile(e.key === "Home" ? tiles[0] : tiles.at(-1)); return; }
    const dir = step[e.key];
    if (!dir) return;
    e.preventDefault();
    const [cx, cy] = pos(cur);
    let best = null, bestScore = Infinity;
    for (const t of tiles) {
      if (t === cur) continue;
      const [x, y] = pos(t);
      const along = (x - cx) * dir[0] + (y - cy) * dir[1];
      if (along <= 0) continue;
      const across = Math.abs((x - cx) * dir[1]) + Math.abs((y - cy) * dir[0]);
      const score = along + across * 2;
      if (score < bestScore) { bestScore = score; best = t; }
    }
    if (best) focusTile(best);
  });

  // A click, a tap or Enter on a state opens it in the next chapter (see the hook at the top).
  map.addEventListener("click", (e) => {
    const t = e.target.closest(".tile");
    if (!t) return;
    for (const o of tiles) o.tabIndex = o === t ? 0 : -1;
    const uf = t.dataset.uf;
    const next = `#estado?uf=${uf}`;
    if (location.hash !== next) location.hash = next.slice(1);
    document.dispatchEvent(new CustomEvent("over90:state", { detail: { uf, from: "estados" } }));
    const target = document.getElementById("estado");
    if (target) {
      const smooth = !matchMedia("(prefers-reduced-motion: reduce)").matches;
      requestAnimationFrame(() => target.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: "start" }));
    }
  });

  /* ---------- client type ---------- */
  const brText = (v) => [v.br_parts[0], v.br_parts[1] ? h("a", { class: "k-term", href: "#glossario-ponto" }, v.br_parts[1]) : null, v.br_parts[2]];
  const apply = (g) => {
    group = g;
    const v = D.variants[g];
    for (const t of tiles) {
      const [color, ink, value, label, top] = v.tiles[t.dataset.uf];
      t.style.setProperty("--fill", color);
      t.style.setProperty("--tile-ink", ink);
      t.querySelector(".tile-val").textContent = value;
      t.setAttribute("aria-label", label);
      t.classList.toggle("is-top", top);
    }
    if (title) title.textContent = v.title;
    if (support) support.textContent = v.support;
    hold();
    if (key) {
      key.classList.toggle("is-none-down", v.none_down);
      key.querySelector(".map-ramp").style.setProperty("--br", `${v.br_at}%`);
      if (legend) legend.textContent = v.legend;
      if (brLabel) { brLabel.querySelector("span").replaceChildren(...brText(v)); brLabel.classList.toggle("is-end", v.br_at >= 50); }
    }
    if (topTitle) topTitle.textContent = v.key_title;
    if (topList) {
      topList.replaceChildren(...v.key.map((k) => h("li", {},
        h("span", { class: "map-top-chip", style: `background:${k.fill};color:${k.ink}`, "aria-hidden": "true" }, k.uf),
        h("span", { class: "map-top-name" }, k.name), h("span", { class: "map-top-val" }, k.value))));
    }
    for (const n of screen.querySelectorAll("[data-table=\"states\"] tbody[data-group], [data-table-caption]")) {
      n.hidden = (n.dataset.group || n.dataset.tableCaption) !== g;
    }
    show(shown);
  };
  segmented("map", "group", apply);

  // The readout's reserved height can make the right column the taller one: fit once more after it.
  const layout = () => { reserve(); hold(); fit(); reserveReadout(); fit(); show(shown); };
  layout();
  document.fonts?.ready.then(layout);
  let lastW = innerWidth, lastH = innerHeight;
  addEventListener("resize", () => {
    if (innerWidth === lastW && innerHeight === lastH) return;
    lastW = innerWidth; lastH = innerHeight;
    layout();
  });
  body.dataset.ready = "1";
  ready(body);
}
