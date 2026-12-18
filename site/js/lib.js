// Shared helpers: strings, number formats, colours, tooltip, tables and data loading.

export const S = JSON.parse(document.getElementById("strings").textContent);
export const LANG = S.lang;
const MINUS = "−";
const nfCache = new Map();
const nf = (d) => {
  if (!nfCache.has(d)) nfCache.set(d, new Intl.NumberFormat(S.locale, { minimumFractionDigits: d, maximumFractionDigits: d }));
  return nfCache.get(d);
};

export const fmt = {
  num: (v, d = 1) => nf(d).format(Math.abs(v)),
  signed: (v, d = 1) => (v > 0.5 * 10 ** -d ? "+" : v < -0.5 * 10 ** -d ? MINUS : "") + nf(d).format(Math.abs(v)),
  pct: (v, d = 1) => nf(d).format(v) + "%",
  pp: (v, d = 1) => fmt.signed(v, d) + " " + S.common.pp,
  frac: (v, d = 0) => nf(d).format(100 * v) + "%",
  money: (v) => {
    const units = LANG === "pt" ? [[1e12, "tri"], [1e9, "bi"], [1e6, "mi"]] : [[1e12, "tn"], [1e9, "bn"], [1e6, "mn"]];
    for (const [size, u] of units) {
      if (Math.abs(v) >= size) {
        const x = v / size;
        const d = size === 1e12 ? 2 : x < 10 ? 1 : 0;
        return `R$ ${nf(d).format(x)} ${u}`;
      }
    }
    return `R$ ${nf(0).format(v)}`;
  },
  monthShort: (key) => {
    const [y, m] = key.split("-");
    const name = S.common.months_short[+m - 1];
    return LANG === "pt" ? `${name}/${y}` : `${name} ${y}`;
  },
  monthLong: (key) => {
    const [y, m] = key.split("-");
    const name = S.common.months[+m - 1];
    return LANG === "pt" ? `${name} de ${y}` : `${name} ${y}`;
  },
};

export const fill = (template, values) => template.replace(/\{(\w+)\}/g, (_, k) => (k in values ? values[k] : `{${k}}`));

// Diverging classes (0.5 p.p. per step) and series colours.
export const RISE = ["#E2947C", "#D67556", "#C75530", "#B03B0F", "#912A00"];
export const FALL = ["#8FAED0", "#6B98C6", "#4C81B6", "#2F6BA4", "#1B558A"];
export const FLAT = "#D9D4CA";
export const COLORS = { PF: "#11957C", PJ: "#7F42A6", Total: "#1C1B18", trace: "#C75530", muted: "#57534B", line: "#DDD6C8" };
const BREAKS = [0.5, 1.0, 1.5, 2.0];
export const classFill = (d) => {
  if (d == null || Math.abs(d) < 0.05) return FLAT;
  const step = BREAKS.filter((b) => Math.abs(d) >= b).length;
  return (d > 0 ? RISE : FALL)[step];
};
const lum = (hex) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
export const inkOn = (hex) => { const l = lum(hex); return 1.05 / (l + 0.05) >= (l + 0.05) / 0.05 ? "#FFFFFF" : "#000000"; };

// Inline legend for charts that use the diverging classes: scale, optional dot and hatch keys.
export const scaleLegend = ({ dot, hatch, extra } = {}) => {
  const box = document.createElement("div");
  box.className = "legend-inline";
  box.setAttribute("aria-hidden", "true");
  const bar = document.createElement("div");
  bar.className = "leg-bar";
  const steps = [...FALL].reverse().concat([FLAT], RISE);
  steps.forEach((c, i) => {
    const s = document.createElement("span");
    s.className = "leg-step";
    s.style.background = c;
    const label = i === 0 ? `${MINUS}2` : i === 5 ? "0" : i === 10 ? "+2" : null;
    if (label) { const t = document.createElement("span"); t.className = "leg-label"; t.textContent = label; s.append(t); }
    bar.append(s);
  });
  const scale = document.createElement("div");
  scale.className = "leg-scale";
  const cap = document.createElement("p");
  cap.className = "leg-text";
  cap.textContent = S.s1.legend_scale;
  scale.append(bar, cap);
  box.append(scale);
  const key = (cls, text) => {
    const p = document.createElement("p");
    p.className = "leg-text";
    const m = document.createElement("span");
    m.className = cls;
    p.append(m, text);
    box.append(p);
  };
  if (dot) key("leg-mark", dot);
  if (hatch) key("leg-hatch", hatch);
  if (extra) { const p = document.createElement("p"); p.className = "leg-text"; p.textContent = extra; box.append(p); }
  return box;
};

export const groupLabel = (g) => (g === "PF" ? S.common.pf : g === "PJ" ? S.common.pj : S.common.all);

// Data loading, cached.
const cache = new Map();
export const load = (name) => {
  if (!cache.has(name)) cache.set(name, fetch(`/data/${name}`).then((r) => {
    if (!r.ok) throw new Error(`${name}: ${r.status}`);
    return r.json();
  }));
  return cache.get(name);
};

// D3 is loaded once, when the first chart comes near the viewport.
let d3Promise = null;
export const loadD3 = () => {
  if (window.d3) return Promise.resolve(window.d3);
  if (!d3Promise) d3Promise = new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "/vendor/d3-7.9.2/d3.min.js";
    s.onload = () => resolve(window.d3);
    s.onerror = reject;
    document.head.append(s);
  });
  return d3Promise;
};

// One shared tooltip: shown on hover and focus, hoverable, closed with Escape.
const tipEl = document.getElementById("tip");
let tipOwner = null;
export const tip = {
  show(owner, lines, point) {
    tipEl.replaceChildren();
    for (const line of lines) {
      const el = document.createElement("div");
      el.className = line.cls || "tip-row";
      if (line.color) { const k = document.createElement("span"); k.className = "tip-key"; k.style.background = line.color; el.append(k); }
      el.append(document.createTextNode(line.text));
      tipEl.append(el);
    }
    tipEl.hidden = false;
    const w = tipEl.offsetWidth, h = tipEl.offsetHeight;
    const vw = document.documentElement.clientWidth;
    let x = point.x + scrollX - w / 2;
    let y = point.y + scrollY - h - 12;
    x = Math.max(scrollX + 8, Math.min(x, scrollX + vw - w - 8));
    if (y < scrollY + 8) y = point.y + scrollY + 16;
    tipEl.style.left = `${x}px`;
    tipEl.style.top = `${y}px`;
    if (tipOwner && tipOwner !== owner) tipOwner.removeAttribute("aria-describedby");
    if (owner && owner.setAttribute) owner.setAttribute("aria-describedby", "tip");
    tipOwner = owner;
  },
  hide() {
    tipEl.hidden = true;
    if (tipOwner && tipOwner.removeAttribute) tipOwner.removeAttribute("aria-describedby");
    tipOwner = null;
  },
  get el() { return tipEl; },
};
document.addEventListener("keydown", (e) => { if (e.key === "Escape") tip.hide(); });
tipEl.addEventListener("pointerleave", () => tip.hide());

// Accessible table built from plain values (textContent only).
export const table = (container, caption, headers, rows) => {
  if (!container) return;
  const t = document.createElement("table");
  if (caption) { const c = document.createElement("caption"); c.textContent = caption; t.append(c); }
  const thead = document.createElement("thead");
  const tr = document.createElement("tr");
  for (const h of headers) { const th = document.createElement("th"); th.scope = "col"; th.textContent = h; tr.append(th); }
  thead.append(tr);
  const tbody = document.createElement("tbody");
  for (const r of rows) {
    const row = document.createElement("tr");
    r.forEach((v, i) => {
      const cell = document.createElement(i === 0 ? "th" : "td");
      if (i === 0) cell.scope = "row";
      cell.textContent = v;
      row.append(cell);
    });
    tbody.append(row);
  }
  t.append(thead, tbody);
  container.replaceChildren(t);
};

// Segmented buttons: keeps aria-pressed in sync and calls back with the data attribute value.
export const segmented = (name, attr, onChange) => {
  const group = document.querySelector(`[data-seg="${name}"]`);
  if (!group) return;
  group.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    group.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    onChange(b.dataset[attr]);
  });
};

// Redraw on width change (debounced).
export const onResize = (el, draw) => {
  let w = el.clientWidth, timer = null;
  new ResizeObserver(() => {
    if (Math.abs(el.clientWidth - w) < 8) return;
    w = el.clientWidth;
    clearTimeout(timer);
    timer = setTimeout(draw, 120);
  }).observe(el);
};

export const ready = (el) => { el.removeAttribute("aria-busy"); const l = el.querySelector(".loading"); if (l) l.remove(); };
