// Screen 3 (indice): small multiples, one panel per type of credit of the chosen client type. Each line is the
// month's rate divided by the type's own average before the pandemic ("vezes": 1x is that average), on one
// linear axis shared by every panel and by both client types, from 0x to the highest value of either (so the
// businesses' panels keep the individuals' axis and read as low). The type furthest above its level before
// (facts.periods.index_by_group, "top") is the red panel, full width on top, with its final label and the two
// rates; the other types are thin lines in secondary ink (SERIES_STYLE.muted) in smaller panels below, in the
// site's order (labels.json modality_groups, Outras last). The client type as a whole is a thin line in every
// panel in its site-wide colour and form (SERIES_STYLE.pf, blue long dashes, or SERIES_STYLE.pj, ink dots), with
// the same readout key as on every screen. The 1x line is a reference level (SERIES_STYLE.ref: thin, solid,
// lighter than every series), so no dash or dot names anything but a series. In the red panel the 1x line and
// the client type's line carry their own labels at their ends (no key), and the period ruler sits under it with
// the only mark of the new accounting rule. A switch smooths the lines with a 12-month average that never mixes
// the two accounting regimes. The title, the support line, the readout and the table follow the client selector.
// Numbers come from site/data (periods.json group_index and group_rates, facts.json); words from S.indice and
// S.common.
import { S, fmt, fill, el, load, fontsReady, textWidth, mi, yearAxis, periodRuler, periodNameAt,
  chartReadout, dataTable, SERIES_STYLE, NARROW, ready, onResize, segmented } from "../lib.js";

const I = S.indice;
const OTHER = "outras";           // the catch-all group, always last
const LH = 17;                    // line height of the labels in several lines
const ASC = 11, DESC = 4;         // text box above and below the baseline at 14 px
const STEP = 1000;                // reading key: panel * STEP + month offset
// Lines (styles/base.css through SERIES_STYLE): the red type of the title in the subject style (red, solid,
// --w-hi), the client type as a whole in its site-wide style, the types without emphasis muted, the 1x line a
// reference level.
const LEAD = SERIES_STYLE.subject;
const MUTED = SERIES_STYLE.muted;
const REF = SERIES_STYLE.ref;
const clientStyle = (c) => (c === "PF" ? SERIES_STYLE.pf : SERIES_STYLE.pj);

// "vez" below 2 and "vezes" from 2 (pt), on the value as shown with one decimal; screens/indice.py does the same.
const nf1 = new Intl.NumberFormat("en", { minimumFractionDigits: 1, maximumFractionDigits: 1, useGrouping: false });
const timesWord = (v) => (Number(nf1.format(Math.abs(v))) < 2 ? I.times_one : I.times_many);
const xText = (v, d = 1) => fill(I.x, { v: fmt.num(v, d) });
const tickText = (v) => xText(v, Number.isInteger(v) ? 0 : 1);   // screens/indice.py times_x
const clientLc = (c) => (c === "PF" ? S.common.pf : S.common.pj).toLowerCase();

// Labels stacked in a column, each as near its wish as possible: touching labels form a cluster centred on
// their wishes, kept inside [lo, hi] (lo wins when a cluster is taller than the room). items: { want, h }
// (want and the result, top, are the top of the text box).
function dodge(items, lo, hi, gap = 2) {
  const sorted = [...items].sort((a, b) => a.want - b.want);
  const clusters = sorted.map((it) => ({ its: [it] }));
  const place = (c) => {
    let off = 0;
    const wants = c.its.map((it) => { const w = it.want - off; off += it.h + gap; return w; });
    c.h = off - gap;
    c.top = Math.max(lo, Math.min(hi - c.h, wants.reduce((a, b) => a + b, 0) / wants.length));
  };
  clusters.forEach(place);
  for (let k = 1; k < clusters.length;) {
    const a = clusters[k - 1], b = clusters[k];
    if (b.top < a.top + a.h + gap) {
      a.its.push(...b.its); clusters.splice(k, 1); place(a); k = Math.max(1, k - 1);
    } else k++;
  }
  for (const c of clusters) { let t = c.top; for (const it of c.its) { it.top = t; t += it.h + gap; } }
  return items;
}

export async function render(el0, d3) {
  const [per, labels, facts] = await Promise.all(["periods.json", "labels.json", "facts.json"].map(load));
  await fontsReady();
  const section = el0.closest("section");
  const figure = el0.closest("figure");
  const readout = figure.querySelector('[data-readout-for="index"]');
  const toggle = figure.querySelector('[data-ma="index"]');
  const titleEl = section.querySelector("[data-title]");
  const supportEl = section.querySelector("[data-support]");
  const tableBox = section.querySelector('[data-table-for="index"]');
  const tableCap = section.querySelector('[data-table-cap="index"]');

  /* ---------- data ---------- */
  const raw = new Map();            // "PF|rural" → { idx: [x], rate: [%] } in months order ("PF|" is the client type)
  for (const [c, g, m, idx, rate] of per.group_index) {
    const k = `${c}|${g}`;
    if (!raw.has(k)) raw.set(k, { m: [], idx: [], rate: [] });
    const s = raw.get(k);
    s.m.push(mi(m)); s.idx.push(idx / 100); s.rate.push(rate);
  }
  const months = raw.get("PF|").m;
  const i0 = months[0], i1 = months.at(-1), n = months.length;
  // The base of the index: the period whose id the pipeline gives (as screens/indice.py).
  const base = per.periods.find((p) => p.id === facts.periods.index_by_group.base_period_id);
  const baseRate = new Map(per.group_rates.filter((r) => r[2] === base.id).map((r) => [`${r[0]}|${r[1]}`, r[3]]));
  const brk = mi(facts.accounting_change.month);
  const byClient = facts.periods.index_by_group.by_client;
  const lab = S.lang === "pt" ? "label_pt" : "label_en";
  const short = S.lang === "pt" ? "short_pt" : "short_en";
  // Groups in the site's order, the catch-all one last.
  const groupsOf = (c) => [...labels.modality_groups[c]].sort((a, b) => (a.id === OTHER) - (b.id === OTHER));
  const groupLabel = (c, g) => labels.modality_groups[c].find((x) => x.id === g);

  // One axis for every panel and both client types: 0x to the highest raw value of either, rounded up to a
  // whole "vez" (smoothing keeps it; screens/indice.py axis_top writes the same top in the caption).
  const vmax = Math.max(...[...raw].filter(([k]) => /^P[FJ]\|/.test(k)).map(([, s]) => d3.max(s.idx)));
  const yMax = Math.max(2, Math.ceil(vmax - 1e-9));
  const ticksLead = d3.range(0, yMax + 1e-9, yMax <= 2 ? 0.5 : 1);
  const ticksSmall = [0, 1, yMax];

  // 12-month average inside each accounting regime: a window that crosses the rule month has no value.
  const average = (vals) => vals.map((_, j) => {
    if (j < 11 || (months[j] >= brk && months[j - 11] < brk)) return null;
    const win = vals.slice(j - 11, j + 1);
    return win.some((v) => v == null) ? null : d3.mean(win);
  });
  const smoothCache = new Map();
  const smooth = (k) => { if (!smoothCache.has(k)) smoothCache.set(k, average(raw.get(k).idx)); return smoothCache.get(k); };

  let client = "PF";
  let smoothOn = false;
  const shownOf = (k) => (smoothOn ? smooth(k) : raw.get(k).idx);

  /* ---------- texts that follow the selector (the same strings and facts as screens/indice.py) ---------- */
  const titleText = (c) => {
    const top = byClient[c].top;
    const group = top.group === OTHER ? I.group_other : groupLabel(c, top.group)[lab];
    return fill(I.title, { group, client_lc: clientLc(c), times: fmt.num(top.index / 100), times_word: timesWord(top.index / 100) });
  };
  // Types above their level before, counted as the chart shows them with one decimal (facts n_above_shown).
  const supportText = (c) => {
    const { n_above_shown: a, n_groups: g } = byClient[c];
    const variant = a === 0 ? "none" : a === g ? "all" : a === 1 ? "one" : "some";
    return fill(I.support[variant], { n_above: fmt.num(a, 0), n_groups: fmt.num(g, 0), client_lc: clientLc(c), one: tickText(1) });
  };

  /* ---------- the panels of a client type: the top group first, then the others in order ---------- */
  const panelsOf = (c) => {
    const lead = byClient[c].top.group;
    const list = groupsOf(c).map((g) => {
      const k = `${c}|${g.id}`;
      return { g: g.id, k, lead: g.id === lead, name: g[lab], short: g[short], base: baseRate.get(k), s: raw.get(k) };
    }).filter((p) => p.s);
    return [...list.filter((p) => p.lead), ...list.filter((p) => !p.lead)];
  };

  /* ---------- table: the latest month of every group, in the site's order, then the client type ---------- */
  // Short names when the chart is narrow, so the five columns fit a phone.
  const fillTable = (narrow) => {
    if (!tableBox) return;
    const month = fmt.month(i1);
    const rows = groupsOf(client).map((g) => [`${client}|${g.id}`, narrow ? g[short] : g[lab]]).concat([[`${client}|`, narrow ? I.all_table_short : I.all_short]])
      .filter(([k]) => raw.has(k))
      .map(([k, name]) => {
        const s = raw.get(k), b = baseRate.get(k), r = s.rate.at(-1);
        const row = [name, fmt.num(s.idx.at(-1)), fmt.num(r), fmt.num(b), fmt.signed(r - b)];
        if (k === `${client}|`) row.muted = true;
        return row;
      });
    const table = dataTable({
      bare: true,
      cols: [{ label: I.col_group }, { label: I.col_times, num: true }, { label: fill(I.col_rate, { month }), num: true },
        { label: I.col_base, num: true }, { label: I.col_diff, num: true }],
      rows,
    });
    tableBox.replaceChildren(table);
    if (tableCap) {
      tableCap.textContent = fill(I.table_caption, { client: client === "PF" ? S.common.pf : S.common.pj, month,
        base_start: fmt.month(base.start), base_end: fmt.month(base.end) });
    }
  };

  /* ---------- chart ---------- */
  let ro = null;
  let geo = null;                   // panels as drawn, for the reading and the keyboard
  const draw = () => {
    const W = Math.round(el0.clientWidth);
    if (!W) return;
    const narrow = W < NARROW;
    const svg = d3.create("svg").attr("class", "k-svg k-time").attr("viewBox", `0 0 ${W} 600`);
    el0.replaceChildren(svg.node());
    const sv = svg.node();
    const tw = (t, cls) => textWidth(t, { svg: sv, cls });
    const panels = panelsOf(client);
    const allKey = `${client}|`;
    const all = raw.get(allKey);
    const ST = clientStyle(client);
    const Lm = Math.ceil(Math.max(...ticksLead.map((v) => tw(tickText(v), "k-tick")))) + 8;

    /* -- drawing helpers -- */
    // Grid lines at the ticks (zero is the baseline, 1x the reference level); labels only where asked.
    const grid = (y, left, right, ticks, labelled = ticks) => {
      const g = el("g", { class: "idx-grid" }, sv);
      for (const v of ticks) {
        const yy = Math.round(y(v)) + 0.5;
        el("line", { class: v === 0 ? "k-baseline" : v === 1 ? `idx-ref ${REF.line}` : "k-grid", x1: left, x2: right, y1: yy, y2: yy }, g);
        if (labelled.includes(v)) {
          const t = el("text", { class: v === 1 ? "k-tick idx-tick-ref" : "k-tick", x: left - 6, y: yy + 4, "text-anchor": "end" }, g);
          t.textContent = tickText(v);
        }
      }
    };
    const line = d3.line().defined((d) => d[1] != null).x((d) => d[0]).y((d) => d[1]);
    const path = (x, y, vals, cls, k) => {
      el("path", { class: cls, d: line(months.map((i, j) => [x(i), vals[j] == null ? null : y(vals[j])])), "data-series": k }, sv);
    };
    const lastShown = (vals) => { for (let j = n - 1; j >= 0; j--) if (vals[j] != null) return j; return -1; };
    // The highest point of the given series over the months whose x is inside [a, b].
    const peakIn = (x, list, a, b) => {
      let v = -Infinity;
      months.forEach((i, j) => { if (x(i) >= a - 4 && x(i) <= b + 4) for (const s of list) if (s[j] != null) v = Math.max(v, s[j]); });
      return v;
    };
    const geoList = [];

    /* -- the top panel: full width -- */
    const lead = panels[0];
    const leadVals = shownOf(lead.k), allVals = shownOf(allKey);
    const jl = lastShown(leadVals), ja = lastShown(allVals);
    const endX = xText(leadVals[jl]);
    const endRest = smoothOn ? I.ma_label : fill(I.end_rates, { rate: fmt.pct(lead.s.rate.at(-1)), base: fmt.pct(lead.base) });
    const oneLine = !narrow;
    const endFull = fill(I.end_one, { x: endX, rates: endRest });
    const restOne = endFull.slice(endX.length).trim();
    const wX = tw(endX, "k-value");
    const wOne = wX + 5 + tw(restOne, "k-label");
    const wTwo = Math.max(wX, tw(endRest, "k-label"));
    // The labels of the 1x line and of the client type's line, at their right ends, one line
    // each: the full words on a wide screen, the short ones on a phone ("1x: antes", as the ruler's "Antes",
    // and "total", as the table's last row there).
    const refs = [
      { k: "ref", text: fill(oneLine ? I.ref_label : I.ref_short, { one: tickText(1) }), v: 1 },
      { k: "all", text: oneLine ? I.all_label : I.all_label_short, v: allVals[ja] },
    ];
    const colW = Math.ceil(Math.max(...refs.map((r) => tw(r.text, "k-label"))));
    const RmLead = Math.ceil(oneLine ? Math.max(wOne, colW) : colW) + 12;
    const leadTop = 0;
    const PH = narrow ? 100 : 116;
    const titleLead = el("text", { class: "idx-title idx-title-hi", x: 0, y: leadTop + 14, "data-k": "title-lead" }, sv);
    titleLead.textContent = lead.name;
    const titleW = tw(lead.name, "idx-title");
    const xL = d3.scaleLinear().domain([i0 - 0.5, i1 + 0.5]).range([Lm, W - RmLead]);
    let PT = leadTop + 26;
    let yL = d3.scaleLinear().domain([0, yMax]).range([PT + PH, PT]);
    // Phone: the red label goes in two lines above the end of the line, clear of every line under it; the
    // panel grows downwards when the label needs the room.
    let twoAt = null;
    if (!oneLine) {
      const a = W - 1 - wTwo, b = W - 1;
      const v = peakIn(xL, [leadVals, lead.s.idx, allVals], a, b);
      const minTop = titleW + 12 <= a ? leadTop + 4 : leadTop + 26;
      for (let guard = 0; guard < 4; guard++) {
        const baseline = yL(v) - 8;
        const top = baseline - LH - ASC;
        if (top >= minTop) { twoAt = baseline; break; }
        PT += Math.ceil(minTop - top);
        yL = d3.scaleLinear().domain([0, yMax]).range([PT + PH, PT]);
      }
    }
    const PB = PT + PH;
    const plotR = W - RmLead;
    grid(yL, Lm, plotR, ticksLead);
    path(xL, yL, allVals, `idx-all ${ST.line}`, "all");
    if (smoothOn) path(xL, yL, lead.s.idx, "idx-raw", `${lead.g}-raw`);
    path(xL, yL, leadVals, `idx-line idx-line-hi ${LEAD.line}`, lead.g);
    const ax = yearAxis(sv, xL, { top: PB, first: i0, last: i1 });
    // The ruler's names may use the label column on a phone (the hatch label ends the row there).
    const ruler = periodRuler(sv, xL, { top: PB + ax.height + 2, periods: per, accountingMonth: brk, first: i0, last: i1, narrow,
      bounds: narrow ? [xL(i0 - 0.5), W - 1] : undefined });
    const pxEnd = xL(months[jl]), pyEnd = yL(leadVals[jl]);
    el("circle", { class: LEAD.mark, cx: pxEnd, cy: pyEnd, r: 4.5 }, sv);

    // Labels right of the plot, dodged so they never touch: on a wide screen the red one joins the column; on
    // a phone it stays above the end of its line and the column starts under it.
    const colX = plotR + 10;
    const col = refs.map((r) => ({ ...r, want: yL(r.v) + 4 - ASC, h: ASC + DESC }));
    let lo = PT - 6;
    if (oneLine) col.push({ k: "lead", want: pyEnd + 5 - ASC, h: ASC + DESC });
    else lo = Math.max(lo, twoAt + DESC + 3);
    dodge(col, lo, PB + 20);
    for (const c of col) {
      const t = el("text", { x: colX, y: c.top + ASC, "data-k": c.k === "lead" ? "end-lead" : `label-${c.k}` }, sv);
      if (c.k === "lead") {
        const a = el("tspan", { class: "k-value k-halo" }, t); a.textContent = endX;
        const b = el("tspan", { class: "k-label k-halo", dx: 5 }, t); b.textContent = restOne;
      } else {
        // The client type's name in its colour (k-name-pf blue, k-name-pj ink); the 1x line's in secondary ink.
        t.setAttribute("class", c.k === "all" ? `k-label k-halo ${ST.name}` : "k-label k-halo");
        t.textContent = c.text;
      }
    }
    if (!oneLine) {
      const t = el("text", { x: W - 1, y: twoAt - LH, "text-anchor": "end", "data-k": "end-lead" }, sv);
      const a = el("tspan", { class: "k-value k-halo", x: W - 1 }, t); a.textContent = endX;
      const b = el("tspan", { class: "k-label k-halo", x: W - 1, dy: LH }, t); b.textContent = endRest;
    }
    geoList.push({ p: lead, x: xL, y: yL, box: [0, leadTop, W, PB], vals: leadVals, all: allVals });

    /* -- the other panels: same axis, smaller, two columns on the phone and four on a wide screen -- */
    const rest = panels.slice(1);
    const cols = W >= 720 ? Math.min(4, rest.length) : 2;
    const nRows = Math.ceil(rest.length / cols);
    const gapX = narrow ? 16 : 24;
    const pw = (W - gapX * (cols - 1)) / cols;
    const sPH = narrow ? 42 : 58;
    const LmS = Math.ceil(Math.max(...ticksSmall.map((v) => tw(tickText(v), "k-tick")))) + 6;
    const ends = rest.map((p) => { const v = shownOf(p.k); const j = lastShown(v); return { j, text: xText(v[j]) }; });
    const RmS = Math.ceil(Math.max(...ends.map((e) => tw(e.text, "k-label")))) + 10;
    let rowTop = ruler.bottom + 12;
    let H = rowTop;
    for (let r = 0; r < nRows; r++) {
      const lastRow = r === nRows - 1;
      const sPT = rowTop + 26, sPB = sPT + sPH;
      for (let c = 0; c < cols; c++) {
        const p = rest[r * cols + c];
        if (!p) continue;
        const x0 = c * (pw + gapX);
        const x = d3.scaleLinear().domain([i0 - 0.5, i1 + 0.5]).range([x0 + LmS, x0 + pw - RmS]);
        const y = d3.scaleLinear().domain([0, yMax]).range([sPB, sPT]);
        // The full name where it fits the panel, the short one otherwise (the same on every screen).
        const name = tw(p.name, "idx-title") <= pw ? p.name : p.short;
        const t = el("text", { class: "idx-title", x: x0, y: rowTop + 14, "data-k": "title" }, sv);
        t.textContent = name;
        grid(y, x0 + LmS, x0 + pw - RmS, ticksSmall, ticksSmall.filter((v) => v > 0));
        const vals = shownOf(p.k);
        path(x, y, allVals, `idx-all ${ST.line}`, "all");
        if (smoothOn) path(x, y, p.s.idx, "idx-raw", `${p.g}-raw`);
        path(x, y, vals, `idx-line ${MUTED.line}`, p.g);
        const e = ends[r * cols + c];
        const ex = x(months[e.j]), ey = y(vals[e.j]);
        el("circle", { class: MUTED.mark, cx: ex, cy: ey, r: 3 }, sv);
        const lt = el("text", { class: "k-label k-halo", x: ex + 6, y: Math.max(sPT + ASC - 2, Math.min(sPB + 2, ey + 5)), "data-k": "end" }, sv);
        lt.textContent = e.text;
        // Years under the bottom row only; a label may use the panel's right margin.
        if (lastRow) yearAxis(sv, x, { top: sPB, first: i0, last: i1, minGap: 16, bounds: [x0, x0 + pw] });
        geoList.push({ p, x, y, box: [x0, rowTop, x0 + pw, sPB], vals, all: allVals });
      }
      rowTop = sPB + 12;
      H = sPB + (lastRow ? 22 : 0);
    }
    H = Math.ceil(H);
    svg.attr("viewBox", `0 0 ${W} ${H}`);
    fillTable(narrow);

    /* -- reading: any month of any panel; the default is the latest month of the red panel -- */
    const focusCross = el("line", { class: "idx-cross", style: "display:none" }, sv);
    const focusAll = el("circle", { class: ST.mark, r: 3.25, style: "display:none" }, sv);
    const focus = el("circle", { class: MUTED.mark, r: 4.5, style: "display:none" }, sv);
    geo = geoList;
    const keyOf = (pi, j) => pi * STEP + j;
    const split = (k) => [Math.floor(k / STEP), k % STEP];
    // Reading order: the small panels first, the red panel last, so the default reading (the last key) is its
    // latest month; the arrow keys move inside a panel (keys below).
    const pts = [];
    for (let pi = 1; pi < geo.length; pi++) for (let j = 0; j < n; j++) pts.push(keyOf(pi, j));
    for (let j = 0; j < n; j++) pts.push(keyOf(0, j));
    const dist = (b, px, py) => Math.hypot(Math.max(b[0] - px, 0, px - b[2]), Math.max(b[1] - py, 0, py - b[3]));
    const nearest = (px, py) => {
      let best = 0, bd = Infinity;
      geo.forEach((g, pi) => { const d = dist(g.box, px, py); if (d < bd) { bd = d; best = pi; } });
      const g = geo[best];
      const j = Math.max(0, Math.min(n - 1, Math.round(g.x.invert(px)) - i0));
      return keyOf(best, j);
    };
    const valueAt = (g, j) => g.vals[j] ?? g.p.s.idx[j];
    const reading = (k) => {
      const [pi, j] = split(k);
      const g = geo[pi], p = g.p, i = months[j];
      const v = p.s.idx[j], r = p.s.rate[j];
      const rows = [{
        ...(p.lead ? LEAD.row : MUTED.row), label: p.name,
        value: fill(I.ro_value, { times: fmt.num(v), times_word: timesWord(v) }),
        note: fill(I.ro_note, { rate: fmt.pct(r), base: fmt.pct(p.base), diff: fmt.signedPoints(r - p.base) }),
      }];
      if (smoothOn && g.vals[j] != null) rows[0].note += ` · ${fill(I.ro_ma, { times: fmt.num(g.vals[j]), times_word: timesWord(g.vals[j]) })}`;
      const va = all.idx[j];
      rows.push({ ...ST.row, label: I.all_short, value: fill(I.ro_value, { times: fmt.num(va), times_word: timesWord(va) }) });
      return { head: [fmt.month(i), periodNameAt(per, i)], rows };
    };
    const mark = (k, st) => {
      const show = st === "active";
      for (const m of [focusCross, focus, focusAll]) m.style.display = show ? "" : "none";
      if (!show) return;
      const [pi, j] = split(k);
      const g = geo[pi], i = months[j];
      const xx = g.x(i);
      const plotTop = g.y.range()[1], plotBottom = g.y.range()[0];
      focusCross.setAttribute("x1", xx); focusCross.setAttribute("x2", xx);
      focusCross.setAttribute("y1", plotTop); focusCross.setAttribute("y2", plotBottom);
      focus.setAttribute("cx", xx); focus.setAttribute("cy", g.y(valueAt(g, j)));
      focus.setAttribute("class", g.p.lead ? LEAD.mark : MUTED.mark);
      const va = g.all[j] ?? all.idx[j];
      focusAll.setAttribute("cx", xx); focusAll.setAttribute("cy", g.y(va));
    };
    const state = ro?.state();
    ro?.destroy();
    ro = chartReadout({
      svg: sv, readout, points: pts, nearest, crosshair: false,
      plot: { left: 0, right: W, top: 0, bottom: H },
      label: fill(I.chart_label, { client_lc: clientLc(client), start: fmt.month(i0), end: fmt.month(i1), group: lead.name }),
      keysHelp: I.keys,
      // Left and right move a month inside the panel, up and down change panel at the same month, Home and
      // End go to the panel's first and last month, PageUp and PageDown jump 12 months. Escape (back to the
      // latest month of the red panel) is the readout's own.
      keys: (ev, cur) => {
        const move = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0], PageUp: [0, 12], PageDown: [0, -12] }[ev.key];
        if (!move && ev.key !== "Home" && ev.key !== "End") return null;
        let pi = Math.floor(cur / STEP), j = cur % STEP;
        if (move) { pi = Math.max(0, Math.min(geo.length - 1, pi + move[0])); j = Math.max(0, Math.min(n - 1, j + move[1])); }
        else j = ev.key === "Home" ? 0 : n - 1;
        return pi * STEP + j;
      },
      render: reading, mark,
      state: state && state.current < geo.length * STEP ? state : undefined,
    });
    // Labels and focus marks stay over the lines.
    sv.querySelectorAll("[data-k^='end'], [data-k^='title'], [data-k^='label']").forEach((t) => sv.append(t));
    sv.dataset.client = client;
    sv.dataset.smooth = smoothOn ? "1" : "0";
    // Wide screens: the smoothing switch sits on the readout's first line, so that line keeps its room
    // (styles/screens/indice.css).
    const sw = figure.querySelector(".k-controls-below .check");
    if (sw) figure.style.setProperty("--idx-switch-w", `${Math.ceil(sw.getBoundingClientRect().width)}px`);
  };

  const setClient = (c) => {
    client = c;
    if (titleEl) titleEl.textContent = titleText(c);
    if (supportEl) supportEl.textContent = supportText(c);
    ro?.destroy(); ro = null;
    draw();
  };
  segmented("index-client", "client", setClient);
  if (toggle) toggle.addEventListener("change", () => { smoothOn = toggle.checked; draw(); });
  draw();
  ready(el0);
  onResize(el0, draw);
}
