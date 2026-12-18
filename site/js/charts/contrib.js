// Chapter 4 (modalidades): how much each type of credit added to the 12-month change of the delinquency
// rate, for individuals or businesses (selector next to the chart). Horizontal bars from zero: the total
// on top in ink, a hairline, then the groups of labels.json modality_groups in their order ("Outras"
// last). The types named in the title are red, the others context grey; a bar that adds less than the
// rounding shows (label "menos de 0,1") is a hairline. A fixed readout under the chart (the total by
// default; a tap or a click on a bar shows its own rate change, its share of the portfolio and what it
// holds), a tip on desktop and the arrow keys. Title, support (with its glossary link), caption and the
// sentence under the chart of both client types come from render (JSON in the template), with numbers from
// facts.json. mix.js (the detail "Ver de onde vem a alta") draws with the same bar layout, exported below.
import { S, LANG, fmt, fill, el, load, fontsReady, textWidth, chartReadout, segmented, onResize, ready, NARROW } from "../lib.js";

const T = S.modalidades;
const LH = 20;              // line box of a 14 px label
const BL = 15;              // baseline of a 14 px label inside its line box
const GAP = 8;              // bar end to its value
const HAIR = 2;             // height of a bar that adds less than the rounding shows

export const isZero = (s) => !/[1-9]/.test(s);

/** What a bar adds, as the labels show it: "+0,6"; a value that rounds to zero is "menos de 0,1" (or "tirou
 *  menos de 0,1" when it pulls the other way); an exact zero is "0,0". Same rule as amount() in modalidades.py. */
export function amount(v) {
  if (isZero(fmt.num(v))) return v === 0 ? fmt.num(0) : fill(T.tiny[v > 0 ? "up" : "down"], { v: fmt.num(0.1) });
  return fmt.signed(v);
}

/** The same amount with its unit, for the readout: "0,4 ponto", "menos de 0,1 ponto" (the verb goes in the label). */
export function amountPoints(v) {
  return isZero(fmt.num(v)) && v !== 0 ? fill(T.tiny.up, { v: fmt.points(0.1) }) : fmt.points(v);
}

/** Bar from xa (its base) to xb, rounded at the xb end only. */
function barPath(xa, xb, y, hgt) {
  const w = Math.abs(xb - xa);
  if (w < 0.5) return null;
  const r = Math.min(2, w / 2, hgt / 2);
  return xb >= xa
    ? `M${xa},${y}h${w - r}a${r},${r} 0 0 1 ${r},${r}v${hgt - 2 * r}a${r},${r} 0 0 1 ${-r},${r}h${-(w - r)}z`
    : `M${xa},${y}h${-(w - r)}a${r},${r} 0 0 0 ${-r},${r}v${hgt - 2 * r}a${r},${r} 0 0 0 ${r},${r}h${w - r}z`;
}

/**
 * Layout of horizontal bars with a name and a value each. rows: [{ key, name, nameCls, a, b, barCls, label,
 * labelCls, sepBefore }]: the bar goes from value a to value b (a = 0 for a plain bar), its value label sits
 * outside the b end (to the left when the bar runs left); a bar shorter than the rounding shows (b − a
 * rounds to 0,0) is drawn as a hairline (r.tiny). Desktop (W >= 600): names in a column on the left.
 * Phone: names on their own line above thinner bars. The scale is the largest that keeps every bar and every
 * label inside the width, with room left of zero for bars and labels that run left; k caps it, so views
 * behind one selector can share the scale of the largest. Mutates the rows.
 */
export function barLayout(svg, W, rows, { maxSpan = 600, k: kMax = Infinity } = {}) {
  const tw = (t, cls) => textWidth(t, { svg, cls });
  const wide = W >= NARROW;
  for (const r of rows) {
    r.lo = Math.min(r.a, r.b, 0); r.hi = Math.max(r.a, r.b, 0);
    r.left = r.b < r.a;
    r.tiny = r.b !== r.a && isZero(fmt.num(r.b - r.a));
    // On the phone a bar that runs left of zero keeps its value on the free side of the zero line (the text
    // says it subtracts), so the zero line does not move right and every bar keeps its length.
    r.flip = !wide && r.left && Math.max(r.a, r.b) <= 0;
    if (r.flip) r.left = false;
    r.labelW = tw(r.label, r.labelCls);
    r.nameW = tw(r.name, r.nameCls);
  }
  const left = wide ? Math.ceil(Math.max(...rows.map((r) => r.nameW))) + 24 : 0;
  // Zero at x0 for k px per point, or null if something would cross the right edge.
  const fit = (k) => {
    let x0 = left;
    for (const r of rows) {
      x0 = Math.max(x0, left - Math.min(r.a, r.b) * k);
      if (r.left) x0 = Math.max(x0, left - r.b * k + GAP + r.labelW);
    }
    let right = x0;
    for (const r of rows) {
      right = Math.max(right, x0 + Math.max(r.a, r.b) * k);
      if (!r.left) right = Math.max(right, x0 + (r.flip ? 0 : r.b * k) + GAP + r.labelW);
    }
    return right <= W - 1 ? x0 : null;
  };
  const range = Math.max(...rows.map((r) => r.hi)) - Math.min(...rows.map((r) => r.lo)) || 1;
  let k = Math.min(kMax, Math.min(maxSpan, W - left) / range), x0 = fit(k);
  while (x0 == null && k > 1e-3) { k *= 0.98; x0 = fit(k); }
  if (x0 == null) x0 = left;
  const x = (v) => x0 + v * k;

  const barH = wide ? 24 : 12, rowGap = 14, sepGap = 12;
  let y = 0;
  rows.forEach((r, i) => {
    if (i) {
      const before = y;
      y += rowGap + (r.sepBefore ? sepGap : 0);
      if (r.sepBefore) r.sepY = Math.round((before + y) / 2) + 0.5;
    }
    r.top = y;
    if (wide) { r.barY = y; r.nameY = y + barH / 2 + 5; r.nameX = 0; }
    else { r.nameY = y + BL; r.nameX = Math.round(x0); r.barY = y + LH + 4; }   // names start at the zero line
    r.bottom = r.barY + barH;
    r.valueY = r.barY + barH / 2 + 5;
    r.valueX = r.flip ? x(0) + GAP : r.left ? x(r.b) - GAP : x(r.b) + GAP;
    y = r.bottom;
  });
  return { wide, left, x0, k, x, barH, H: Math.ceil(y + 6), rows };
}

/** Draws a layout into the svg: row bands (for the hover), hairlines, zero line, bars, names and values.
 *  Returns the bands by key and a group for extra marks under the texts. */
export function drawBars(svg, lay, W) {
  const gBand = el("g", { "aria-hidden": "true" }, svg);
  const gAxis = el("g", { "aria-hidden": "true" }, svg);
  const gBars = el("g", { "aria-hidden": "true" }, svg);
  const gExtra = el("g", { "aria-hidden": "true" }, svg);
  const gText = el("g", { "aria-hidden": "true" }, svg);
  const bands = new Map();
  const { rows, x, barH } = lay;
  rows.forEach((r, i) => {
    const pad = i ? (r.top - rows[i - 1].bottom) / 2 : 6;
    const padB = i < rows.length - 1 ? (rows[i + 1].top - r.bottom) / 2 : 6;
    bands.set(r.key, el("rect", { class: "mod-band", x: 0, width: W, y: r.top - pad, height: r.bottom - r.top + pad + padB }, gBand));
    if (r.sepY) el("line", { class: "mod-rule", x1: 0, x2: W, y1: r.sepY, y2: r.sepY }, gAxis);
    const d = r.tiny ? barPath(x(r.a), x(r.b), r.barY + (barH - HAIR) / 2, HAIR) : barPath(x(r.a), x(r.b), r.barY, barH);
    if (d) el("path", { class: r.barCls, d, "data-tiny": r.tiny ? "1" : null }, gBars);
    const name = el("text", { class: r.nameCls, x: r.nameX, y: r.nameY, "data-k": "name" }, gText);
    name.textContent = r.name;
    const val = el("text", { class: r.labelCls, x: r.valueX, y: r.valueY, "text-anchor": r.left ? "end" : "start", "data-k": "value" }, gText);
    val.textContent = r.label;
  });
  // Zero line: one line along the bars on desktop; on the phone a short mark at each bar, so it never crosses
  // the names above the bars.
  const zx = Math.round(lay.x0) + 0.5;
  if (lay.wide) el("line", { class: "mod-zero", x1: zx, x2: zx, y1: rows[0].barY - 6, y2: rows.at(-1).bottom + 6 }, gAxis);
  else rows.forEach((r) => el("line", { class: "mod-zero", x1: zx, x2: zx, y1: r.barY - 3, y2: r.bottom + 3 }, gAxis));
  return { bands, gExtra };
}

/** The row under a pointer: the one whose band holds y, or the closest. */
export const nearestRow = (rows, py) => {
  let best = rows[0], bd = Infinity;
  for (const r of rows) {
    const d = py < r.top ? r.top - py : py > r.bottom ? py - r.bottom : 0;
    if (d < bd) { bd = d; best = r; }
  }
  return best.key;
};

export async function render(box) {
  const [dec, labels] = await Promise.all([load("decomposition.json"), load("labels.json")]);
  await fontsReady();
  const section = box.closest("section");
  const fig = box.closest("figure");
  const V = JSON.parse(section.querySelector("script[data-mod-variants]").textContent);
  const readout = fig.querySelector('[data-readout-for="contrib"]');
  const title = section.querySelector("[data-title]");
  const support = section.querySelector("[data-support]");
  const caption = fig.querySelector(".k-caption");
  const note = fig.querySelector('[data-note="contrib"]');
  const lab = LANG === "pt" ? "label_pt" : "label_en";
  let client = "PF";
  let ro = null;

  const rowsOf = (c) => {
    const v = V[c];
    const sum = dec.summary.find((s) => s.grp === c);
    const total = { key: "total", name: fill(T.total_name, { client: v.client }), nameCls: "k-label-hi", a: 0, b: sum.change_pp,
      barCls: "mod-bar-total", label: fmt.signed(sum.change_pp), labelCls: "k-value", from: sum.rate_before, to: sum.rate_now };
    const groups = (labels.modality_groups[c] || [])
      .map((g) => ({ g, d: dec.by_group.find((b) => b.grp === c && b.group === g.id) }))
      .filter((q) => q.d)
      .map(({ g, d }, i) => {
        const hi = v.lead.includes(g.id);
        return { key: g.id, name: g[lab], nameCls: hi ? "k-label-hi" : "mod-name", a: 0, b: d.total_effect,
          barCls: hi ? "mod-bar-hi" : "mod-bar-lo", label: amount(d.total_effect), labelCls: hi ? "k-value" : "mod-val",
          sepBefore: i === 0, d, help: v.help[g.id] || "" };
      });
    return [total, ...groups];
  };

  const reading = (rows, k) => {
    const r = rows.find((q) => q.key === k) || rows[0];
    const fromTo = (a, b) => fill(T.ro.from_to, { from: fmt.pct(a), to: fmt.pct(b) });
    if (r.key === "total") {
      return { head: [r.name], rows: [{ key: "var(--ink)", box: true, label: T.ro.rate, value: fmt.move(r.b), note: fromTo(r.from, r.to) }],
        foot: T.ro.total_foot };
    }
    const d = r.d;
    return {
      head: [r.name, V[client].client],
      rows: [
        { key: r.barCls === "mod-bar-hi" ? "var(--red)" : "var(--context)", box: true, label: d.total_effect < 0 ? T.ro.removed : T.ro.added,
          value: amountPoints(d.total_effect) },
        { label: T.ro.share, value: fmt.pctOf(d.share) },
        { label: T.ro.rate, value: fmt.move(d.d_rate), note: fromTo(d.prev_rate, d.rate) },
      ],
      foot: r.help,
    };
  };

  const setTexts = () => {
    const v = V[client];
    title.textContent = v.title;
    support.innerHTML = v.support_html;       // written by render: the text with its glossary link
    if (caption) caption.textContent = v.caption;
    if (note) { note.textContent = v.sentence; note.hidden = !v.sentence; }
  };

  const draw = () => {
    const W = Math.round(box.clientWidth);
    if (!W) return;
    const rows = rowsOf(client);
    const svg = el("svg", { class: "k-svg mod-svg", viewBox: `0 0 ${W} 100` });
    box.replaceChildren(svg);                // attached before measuring the texts
    // One scale for both client types (the largest that fits either), so a smaller change looks smaller.
    const k = Math.min(...Object.keys(V).filter((c) => c !== "mix" && c !== client).map((c) => barLayout(svg, W, rowsOf(c)).k));
    const lay = barLayout(svg, W, rows, { k });
    svg.setAttribute("viewBox", `0 0 ${W} ${lay.H}`);
    svg.dataset.mode = lay.wide ? "wide" : "stack";
    svg.dataset.client = client;
    const { bands } = drawBars(svg, lay, W);
    const state = ro?.state();
    ro?.destroy();
    ro = chartReadout({
      svg, readout,
      points: rows.map((r) => r.key).reverse(),     // bottom to top: the up arrow climbs, and the total on top is the default
      nearest: (px, py) => nearestRow(lay.rows, py),
      crosshair: false,
      plot: { left: 0, right: W, top: 0, bottom: lay.H },
      label: T.ro.label, keysHelp: T.ro.keys, hints: { fine: T.ro.hint_fine, touch: T.ro.hint_touch },
      render: (k) => reading(rows, k),
      mark: (k, st) => bands.forEach((b, key) => b.classList.toggle("is-on", st === "active" && key === k)),
      state,
    });
  };

  segmented("contrib-client", "client", (c) => {
    if (c === client || !V[c]) return;
    client = c;
    setTexts();
    ro?.destroy();
    ro = null;
    draw();
  });
  draw();
  ready(box);
  onResize(box, draw);
}
