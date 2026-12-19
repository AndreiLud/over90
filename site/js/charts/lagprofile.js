// Chapter 7, juros, detail "Como medimos": the correlation between the 12-month change of the delinquency rate
// and the 12-month change of the Selic k months before, for each k from 0 to the maximum lag (lags.json, Brazil
// total). Bars from zero on a 0 to 1 scale (−1 to 1 if a correlation is negative), with ticks on the left
// (0, 0,5 and 1, as the other charts), the best lag in red, the others in a context tone, the likely range of
// the lag (facts.associations.selic.total lag_low to lag_high) tinted behind them in the darker ruler tone.
// Drawn when the panel opens, at the panel's real width.
import { S, fmt, fill, el, load, fontsReady, textWidth, pointLabel, mi, COLORS, TONES, ready, onResize } from "../lib.js";

export async function render(box, d3) {
  const [facts, lags, history] = await Promise.all(["facts.json", "lags.json", "history.json"].map(load));
  await fontsReady();
  const J = S.juros.chart;
  const A = facts.associations.selic.total;
  const profile = (lags.groups.selic.Total.profile || []).filter((p) => p.r != null);
  const LAG = A.best_lag;
  const SPAN = mi(history.excluded_last) - mi(history.excluded_first) + 1;
  const best = profile.find((p) => p.lag === LAG);
  const lo = d3.min(profile, (p) => p.r) < 0 ? -1 : 0;
  const hi = d3.max(profile, (p) => p.r) > 0 ? 1 : 0;

  const draw = () => {
    const W = Math.round(box.clientWidth);
    if (!W || !profile.length) return;
    const svg = el("svg", { class: "k-svg", role: "img", "aria-label": fill(J.profile_aria, {
      span: SPAN, max_lag: profile.at(-1).lag, lag: LAG, r: best ? fmt.num(best.r, 2) : "" }) });
    box.replaceChildren(svg);
    const top = 48, bh = W < 480 ? 110 : 128, bottom = top + bh;
    const y = d3.scaleLinear().domain([lo, hi]).range([bottom, top]);
    const zeroY = Math.round(y(0)) + 0.5;
    const H = Math.ceil(Math.max(bottom, zeroY) + 46);
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    // Ticks on the left: zero, a half and one (and their negatives when a correlation is below zero).
    const ticks = [0, ...[0.5, 1].flatMap((a) => [a * hi, a * lo])].filter((v, j, all) => all.indexOf(v) === j)
      .filter((v, j) => j === 0 || v !== 0);
    const tickText = (v) => fmt.num(v, Math.abs(v) === 1 || v === 0 ? 0 : 1);
    const gut = Math.ceil(Math.max(...ticks.map((v) => textWidth(tickText(v), { svg, cls: "k-tick" })))) + 8;
    const n = profile.length, band = (W - gut) / n;
    const bx = (lag) => gut + (lag - profile[0].lag) * band;
    const gap = Math.max(2, Math.round(band * 0.18));

    // Likely range of the lag, tinted behind the bars, with its label above. It takes the darker ruler tone:
    // the lighter one (TONES[0]) is too close to the paper (delta E 1.8) for a range that the label names.
    if (A.lag_low != null && A.lag_high != null) {
      el("rect", { x: bx(A.lag_low), y: 22, width: bx(A.lag_high + 1) - bx(A.lag_low), height: bottom - 22, fill: TONES[1],
        "data-k": "range" }, svg);
      const text = fill(J.profile_band, { lag_low: fmt.int(A.lag_low), lag_high: fmt.int(A.lag_high) });
      const w = textWidth(text, { svg, cls: "k-label" });
      const t = el("text", { class: "k-label", x: Math.max(gut, Math.min(bx(A.lag_low), W - w)), y: 14 }, svg);
      t.textContent = text;
    }
    // Faint grid at a half and one; every tick labelled at the left, centred on its line.
    for (const v of ticks) {
      const yy = Math.round(y(v)) + 0.5;
      if (v !== 0) el("line", { class: "k-grid", x1: gut, x2: W, y1: yy, y2: yy }, svg);
      const t = el("text", { class: "k-tick", x: gut - 8, y: yy + 4, "text-anchor": "end", "data-k": "tick-y" }, svg);
      t.textContent = tickText(v);
    }
    for (const p of profile) {
      const y0 = y(Math.max(0, p.r)), y1 = y(Math.min(0, p.r));
      el("rect", { x: bx(p.lag) + gap / 2, y: y0, width: band - gap, height: Math.max(0, y1 - y0),
        fill: p.lag === LAG ? COLORS.red : COLORS.context, "data-lag": p.lag }, svg);
    }
    el("line", { class: "k-baseline", x1: gut, x2: W, y1: zeroY, y2: zeroY }, svg);
    if (best) {
      const up = best.r >= 0;
      pointLabel(svg, { x: bx(LAG) + band / 2, y: up ? y(best.r) - 8 : y(best.r) + 30, anchor: "middle",
        lines: [{ text: fill(J.profile_best, { lag: LAG }), cls: "k-label-hi" }, { text: fmt.num(best.r, 2), cls: "k-value" }] });
    }
    // Lags under the bars, every 6 months (or 5), and what the axis counts.
    const step = profile.at(-1).lag % 6 === 0 ? 6 : 5;
    const axisY = Math.max(bottom, zeroY);
    for (const p of profile) {
      if (p.lag % step) continue;
      const t = el("text", { class: "k-tick", x: bx(p.lag) + band / 2, y: axisY + 17, "text-anchor": "middle" }, svg);
      t.textContent = fmt.int(p.lag);
    }
    const t = el("text", { class: "k-label", x: gut, y: axisY + 40 }, svg);
    t.textContent = J.profile_axis;
    ready(box);
  };
  draw();
  onResize(box, draw);
}
