// Screen metodo (outside the count): the timeline of the periods and the events. The same ruler as every
// time chart (years, the six periods in two alternating tones, the hatch of the new accounting rule from
// lib.js periodRuler), with one dot per event that has a source, stacked where events fall close together.
// The named events are dark; every other event is an open dot. Which events are named depends only on the
// width (desktop: every event drawn on the time charts, marked highlight; phone: the three the opening
// chart names on its line), never on the language: a name that would not fit in one language is left out
// in both, and its dot is open like the others. The mouse, a tap or the arrow keys read any event in the
// fixed line under the chart: month, period, name, what happened and a link to its source. The words come
// from script[data-timeline-strings], written by the template from site/locales/<lang>/metodo.json (the
// metodo part is not in S).
import { LANG, fmt, fill, el, h, load, fontsReady, textWidth, chartReadout, periodNameAt, yearAxis, periodRuler,
  mi, NARROW, ready, onResize } from "../lib.js";

const LABEL_GAP = 12;     // between two names on one row
const LABEL_ROW = 18;     // one row of names (14 px text)
const MAX_ROWS = 5;       // a name that would need more rows is left to the readout
const LANGS = ["pt", "en"];
// Named on a phone (under 600 px): the events the opening chart names on its line (long.js LABELLED),
// in the same order of importance.
const PHONE_NAMED = ["reg_cmn4966_contabil", "auxilio_pagamentos_2020", "novo_desenrola_mp1355"];

const daysIn = (y, m) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();   // m from 0
const host = (url) => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return url; } };

export async function render(root, d3) {
  const [per, facts] = await Promise.all(["periods.json", "facts.json"].map(load));
  await fontsReady();
  const T = JSON.parse(root.closest("section").querySelector("script[data-timeline-strings]").textContent);
  const readout = root.closest("figure").querySelector('[data-readout-for="timeline"]');
  const first = mi(facts.meta.first_month), last = mi(facts.meta.last_month);
  const acc = facts.accounting_change?.month ?? null;
  const word = (e, f = "label", lang = LANG) => (lang === "pt" ? e[`${f}_pt`] : e[`${f}_en`]);

  // Events inside the data window, placed on their day within the month, in date order.
  const events = (per.events || []).map((e) => {
    const y = +e.start_date.slice(0, 4), m = +e.start_date.slice(5, 7) - 1, d = +e.start_date.slice(8, 10) || 15;
    const i = y * 12 + m;
    return { ...e, i, t: i - 0.5 + (d - 0.5) / daysIn(y, m) };
  }).filter((e) => e.i >= first && e.i <= last).sort((a, b) => a.t - b.t);
  const keys = events.map((_, k) => k);

  const reading = (k) => {
    const e = events[k];
    return {
      head: [fmt.month(e.i), periodNameAt(per, e.i)],
      rows: [{ value: word(e), note: e.highlight ? T.on_charts : null }],
      foot: h("span", { class: "mt-ro-foot" }, word(e, "detail").replace(/R\$ (?=\d)/g, "R$\u00a0"), " ",
        h("a", { class: "mt-ro-src", href: e.source_url }, fill(T.source, { host: host(e.source_url) }))),
    };
  };

  let ro = null;
  const draw = () => {
    const W = Math.round(root.clientWidth);
    if (!W) return;
    const narrow = W < NARROW;
    const svg = el("svg", { class: "k-svg mt-svg", viewBox: `0 0 ${W} 300` });
    root.replaceChildren(svg);                        // attached before measuring text
    const r = narrow ? 4 : 4.5;                        // dot radius
    const stepX = 2 * r + 2, stepY = 2 * r + 3;
    const x = d3.scaleLinear().domain([first - 0.5, last + 0.5]).range([r + 1, W - r - 1]);
    for (const e of events) e.x = x(e.t);

    // Names of the events to name at this width, on rows above the dots. Each name ends at its dot (it
    // starts there only when there is no room on the left), on the lowest row where it touches no other
    // name, its line crosses no lower name and no line from a higher name crosses it. In date order this
    // makes a staircase, the latest on top, so every name fits even where the events crowd together. The
    // layout depends only on the dots' x, so it is worked out in both languages first and a name dropped in
    // either one is dropped in both.
    const wanted = events.filter((e) => e.highlight && (!narrow || PHONE_NAMED.includes(e.event_id)));
    const layout = (list, lang) => {
      const out = [];
      const clear = (rw, a, b, lx) => out.every((n) => {
        if (n.rw === rw) return b + LABEL_GAP <= n.a || a >= n.a + n.w + LABEL_GAP;
        if (n.rw < rw) return lx < n.a - 4 || lx > n.a + n.w + 4;
        return n.e.x < a - 4 || n.e.x > b + 4;
      });
      for (const e of list) {
        const text = word(e, "label", lang);
        const w = textWidth(text, { svg, cls: "mt-name" });
        const a = e.x - w + 3 >= 0 ? e.x - w + 3 : Math.max(0, Math.min(e.x - 3, W - w));
        let rw = 0;
        while (rw < MAX_ROWS && !clear(rw, a, a + w, e.x)) rw++;
        if (rw < MAX_ROWS) out.push({ e, text, a, w, rw });
      }
      return out;
    };
    const kept = new Set(wanted.map((e) => e.event_id));
    for (const lang of LANGS) {
      const ids = new Set(layout(wanted, lang).map((n) => n.e.event_id));
      for (const id of [...kept]) if (!ids.has(id)) kept.delete(id);
    }
    const names = layout(wanted.filter((e) => kept.has(e.event_id)), LANG);
    for (const e of events) e.named = kept.has(e.event_id);

    // Dots: open ones first, then the named ones on top of their local stack, so a name's line never
    // crosses a dot.
    const placed = [];
    const near = (e, p) => Math.abs(p.x - e.x) < stepX;
    for (const e of [...events.filter((d) => !d.named), ...events.filter((d) => d.named)]) {
      let row = 0;
      if (e.named) row = Math.max(-1, ...placed.filter((p) => near(e, p)).map((p) => p.row)) + 1;
      else while (placed.some((p) => p.row === row && near(e, p))) row++;
      e.row = row;
      placed.push(e);
    }
    const dotRows = events.length ? Math.max(...events.map((e) => e.row)) + 1 : 1;

    const nameRows = names.length ? Math.max(...names.map((n) => n.rw)) + 1 : 0;
    const top = 2;
    const dotsTop = top + nameRows * LABEL_ROW + (nameRows ? 10 : 0);
    const baseY = dotsTop + dotRows * stepY + 4;
    for (const e of events) e.cy = baseY - 4 - r - e.row * stepY;

    const gLead = el("g", { class: "mt-leads" }, svg);
    const gNames = el("g", { class: "mt-names" }, svg);
    const gDots = el("g", { class: "mt-dots" }, svg);
    for (const n of names) {
      const yText = top + (nameRows - n.rw) * LABEL_ROW - 4;
      el("line", { class: "mt-lead", x1: n.e.x, x2: n.e.x, y1: yText + 5, y2: n.e.cy - r - 2 }, gLead);
      const t = el("text", { class: "mt-name k-halo", x: n.a, y: yText, "data-event": n.e.event_id }, gNames);
      t.textContent = n.text;
      n.node = t;
    }
    for (const e of events) {
      e.node = el("circle", { class: e.named ? "mt-dot mt-dot-hi" : "mt-dot", cx: e.x, cy: e.cy, r, "data-event": e.event_id }, gDots);
    }
    const ring = el("circle", { class: "mt-ring", r: r + 3.5, cx: -99, cy: -99 }, svg);
    el("line", { class: "k-baseline", x1: x(first - 0.5), x2: x(last + 0.5), y1: baseY + 0.5, y2: baseY + 0.5 }, svg);
    const ax = yearAxis(svg, x, { top: baseY + 1, first, last });
    const rl = periodRuler(svg, x, { top: baseY + 1 + ax.height + 4, periods: per, accountingMonth: acc, first, last, narrow });
    const H = Math.ceil(rl.bottom + 4);
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);

    // Reading: the nearest dot, or the event whose name the pointer is on.
    const nearest = (px, py) => {
      const onName = names.find((n) => px >= n.a - 4 && px <= n.a + n.w + 4 && py >= top + (nameRows - n.rw - 1) * LABEL_ROW && py <= top + (nameRows - n.rw) * LABEL_ROW);
      if (onName) return events.indexOf(onName.e);
      let best = 0, bd = Infinity;
      events.forEach((e, k) => { const d = (e.x - px) ** 2 + (e.cy - py) ** 2; if (d < bd) { bd = d; best = k; } });
      return best;
    };
    const mark = (k) => {
      const e = events[k];
      ring.setAttribute("cx", e.x); ring.setAttribute("cy", e.cy);
      for (const n of names) n.node.classList.toggle("mt-name-on", n.e === e);
    };
    const state = ro?.state(); ro?.destroy();
    if (!events.length) { ready(root); return; }
    ro = chartReadout({
      svg, readout, points: keys, x: (k) => events[k].x, nearest, crosshair: false,
      plot: { left: 0, right: W, top: 0, bottom: baseY }, hit: { left: 0, right: W, top: 0, bottom: baseY + 4 },
      render: reading, mark, anchor: (k) => ({ x: events[k].x, y: events[k].cy - r }),
      label: T.label, hints: { fine: T.hint_fine, touch: T.hint_touch }, keysHelp: T.keys, state,
    });
    // Each event has its own text (one to six lines), so no reading is a fair height to reserve: the line
    // takes the height of the event read. The chart sits above it, so nothing under the pointer moves.
    readout.style.minHeight = "";
  };
  draw(); ready(root); onResize(root, draw);
}
