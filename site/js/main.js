// Entry point: opening-screen interactions, language switch and lazy loading of the charts.
import { S, fmt, fill, classFill, inkOn, groupLabel, load, loadD3, tip, segmented } from "./lib.js";

// Opening map: tooltip on hover and focus, and the Todos / PF / PJ toggle.
const map = document.querySelector("[data-map]");
let mapGroup = "Total";
let statesData = null;
const getStates = async () => (statesData ??= await load("states.json"));

const tileTip = async (t) => {
  const st = await getStates();
  const s = st.states[t.dataset.uf][mapGroup];
  const name = t.getAttribute("aria-label").split(":")[0];
  const lines = [
    { cls: "tip-value", text: `${fmt.pct(s.rate)}  (${fmt.pp(s.d)})` },
    { cls: "tip-name", text: `${name} · ${groupLabel(mapGroup)}` },
    { text: fill(S.common.year_before, { value: fmt.pct(s.prev_rate) }) },
    { text: fill(S.common.range, { lo: fmt.signed(s.band_lo_pp), hi: fmt.signed(s.band_hi_pp) }) },
    { text: `${fill(S.common.portfolio, { value: fmt.money(s.portfolio) })} (${fill(S.common.share, { value: fmt.frac(s.share, 1) })})` },
  ];
  if (s.above_range) lines.push({ cls: "tip-flag", text: S.common.above_mark });
  const r = t.getBoundingClientRect();
  tip.show(t, lines, { x: r.left + r.width / 2, y: r.top });
};

if (map) {
  map.addEventListener("pointerover", (e) => { const t = e.target.closest(".tile"); if (t) tileTip(t); });
  map.addEventListener("pointerleave", (e) => { if (!tip.el.contains(e.relatedTarget)) tip.hide(); });
  map.addEventListener("focusin", (e) => { const t = e.target.closest(".tile"); if (t) tileTip(t); });
  map.addEventListener("focusout", (e) => { if (!map.contains(e.relatedTarget)) tip.hide(); });
  // One tab stop for the whole map; arrow keys move to the nearest state in that direction.
  const tiles = [...map.querySelectorAll(".tile")];
  const pos = (t) => [Number(t.dataset.x), Number(t.dataset.y)];
  const focusTile = (t) => { for (const o of tiles) o.tabIndex = o === t ? 0 : -1; t.focus(); };
  tiles.forEach((t, i) => { t.tabIndex = i === 0 ? 0 : -1; });
  const step = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] };
  map.addEventListener("keydown", (e) => {
    const cur = e.target.closest(".tile");
    if (!cur) return;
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
  map.addEventListener("click", (e) => { const t = e.target.closest(".tile"); if (t) focusTile(t); });
  segmented("map", "group", async (g) => {
    mapGroup = g;
    tip.hide();
    const st = await getStates();
    for (const t of map.querySelectorAll(".tile")) {
      const s = st.states[t.dataset.uf][g];
      const color = classFill(s.d);
      t.style.setProperty("--fill", color);
      t.style.setProperty("--tile-ink", inkOn(color));
      t.querySelector(".tile-val").textContent = fmt.signed(s.d);
      const name = t.getAttribute("aria-label").split(":")[0];
      t.setAttribute("aria-label", fill(S.estados.tile_label, { name, rate: fmt.pct(s.rate), change: fmt.pp(s.d) }));
    }
    // Title and support follow the filter, so they never contradict the map.
    const vals = Object.entries(st.states).map(([uf, v]) => ({ uf, d: v[g].d }));
    const n = vals.length, nUp = vals.filter((v) => v.d > 0.05).length, nDown = vals.filter((v) => v.d < -0.05).length;
    const variant = nUp === n ? "all_up" : nDown === n ? "all_down" : nUp >= nDown ? "most_up" : "most_down";
    const titleEl = document.querySelector("[data-map-title]");
    const tileNames = Object.fromEntries([...map.querySelectorAll(".tile")].map((t) => [t.dataset.uf, t.getAttribute("aria-label").split(":")[0]]));
    if (titleEl) titleEl.textContent = fill(S.estados.retitle[variant], { n, n_up: nUp, n_down: nDown });
    const sorted = [...vals].sort((a, b) => b.d - a.d);
    const up = sorted[0] && sorted[0].d > 0;
    const topUfs = (up ? sorted : [...sorted].reverse()).slice(0, 3).map((v) => v.uf);
    map.querySelectorAll(".tile").forEach((t) => t.classList.toggle("is-top", topUfs.includes(t.dataset.uf)));
    const tops = topUfs.map((uf) => tileNames[uf]);
    const joined = tops.length > 1 ? `${tops.slice(0, -1).join(", ")} ${S.lang === "pt" ? "e" : "and"} ${tops.at(-1)}` : tops.join("");
    const supportEl = document.querySelector("[data-map-support]");
    if (supportEl) supportEl.textContent = fill(S.estados.support[up ? "up" : "down"], { tops: joined });
    const body = document.querySelector('[data-table="states"] tbody');
    if (body) {
      body.replaceChildren();
      const names = Object.fromEntries([...map.querySelectorAll(".tile")].map((t) => [t.dataset.uf, t.getAttribute("aria-label").split(":")[0]]));
      const rows = Object.entries(st.states).map(([uf, v]) => [uf, v[g]]).sort((a, b) => b[1].d - a[1].d);
      for (const [uf, s] of rows) {
        const tr = document.createElement("tr");
        [names[uf], fmt.pct(s.rate), fmt.pct(s.prev_rate), fmt.signed(s.d), `${fmt.signed(s.band_lo_pp)} ${S.lang === "pt" ? "a" : "to"} ${fmt.signed(s.band_hi_pp)}`, fmt.money(s.portfolio)]
          .forEach((v, i) => { const c = document.createElement(i ? "td" : "th"); if (!i) c.scope = "row"; c.textContent = v; tr.append(c); });
        body.append(tr);
      }
      const cap = document.querySelector('[data-table="states"] caption');
      if (cap) cap.textContent = fill(S.estados.table_caption, { group: groupLabel(g).toLowerCase(), month_short: fmt.monthShort(st.month) });
    }
  });
}

// The language button keeps the reader on the same section.
const langLink = document.querySelector("[data-lang-switch]");
if (langLink) {
  const base = langLink.getAttribute("href");
  const sections = [...document.querySelectorAll("main section[id]")];
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) langLink.setAttribute("href", `${base}#${e.target.id}`);
  }, { rootMargin: "-45% 0px -50% 0px" });
  sections.forEach((s) => io.observe(s));
}

// Charts are drawn when they come near the viewport.
const charts = [...document.querySelectorAll("[data-chart]")];
const lazy = new IntersectionObserver((entries) => {
  for (const e of entries) {
    if (!e.isIntersecting) continue;
    lazy.unobserve(e.target);
    const name = e.target.dataset.chart;
    Promise.all([loadD3(), import(`./charts/${name}.js`)])
      .then(([d3, mod]) => mod.render(e.target, d3))
      .catch((err) => { console.error(err); e.target.removeAttribute("aria-busy"); });
  }
}, { rootMargin: "600px 0px" });
charts.forEach((c) => lazy.observe(c));
