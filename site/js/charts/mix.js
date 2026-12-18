// Detail "Ver de onde vem a alta" of chapter 4 (wrapper #mistura): a horizontal waterfall of the 12-month
// change of the rate. It starts at zero, adds the part that comes from the rate within the types of credit,
// adds or takes the part that comes from the make-up of the portfolio, and ends at the total change in red.
// Brazil by default; individuals and businesses through the selector. Values from decomposition.json; the
// title and support of each view come from render (JSON in the template), with numbers from facts.json.
import { S, fmt, fill, el, load, fontsReady, chartReadout, segmented, onResize, ready } from "../lib.js";
import { barLayout, drawBars, nearestRow, amount, amountPoints, isZero } from "./contrib.js";

const X = S.modalidades.mistura;
const R = S.modalidades.ro;

export async function render(box) {
  const dec = await load("decomposition.json");
  await fontsReady();
  const detail = box.closest(".k-detail-screen");
  const fig = box.closest("figure");
  const V = JSON.parse(box.closest("section").querySelector("script[data-mod-variants]").textContent).mix;
  const readout = fig.querySelector('[data-readout-for="mix"]');
  const title = detail.querySelector("[data-mix-title]");
  const support = detail.querySelector("[data-mix-support]");
  const where = { Total: S.common.series_total, PF: S.common.pf, PJ: S.common.pj };
  let view = "Total";
  let ro = null;

  const rowsOf = (g) => {
    const s = dec.summary.find((q) => q.grp === g);
    const r = s.rate_effect, m = s.mix_effect, t = s.change_pp;
    const dir = isZero(fmt.num(t)) ? "flat" : t > 0 ? "up" : "down";
    return [
      { key: "rate", name: r < 0 ? X.steps.rate_down : X.steps.rate_up, nameCls: "mod-name", a: 0, b: r,
        barCls: "mod-bar-lo", label: amount(r), labelCls: "mod-val", v: r, help: X.help_rate },
      { key: "mix", name: X.steps.mix, nameCls: "mod-name", a: r, b: t, barCls: "mod-bar-lo", label: amount(m),
        labelCls: "mod-val", v: m, help: X.help_mix },
      { key: "total", name: X.steps[`total_${dir}`], nameCls: "k-label-hi", a: 0, b: t, barCls: "mod-bar-hi",
        label: fmt.signed(t), labelCls: "k-value", v: t, sepBefore: true, s },
    ];
  };

  const reading = (rows, k) => {
    const r = rows.find((q) => q.key === k) || rows.at(-1);
    if (r.key === "total") {
      return { head: [r.name, where[view]], rows: [{ key: "var(--red)", box: true, value: fmt.signedPoints(r.v) }],
        foot: fill(X.total_foot, { change: fmt.change(r.s.rate_before, r.s.rate_now) }) };
    }
    return { head: [r.name, where[view]],
      rows: [{ key: "var(--context)", box: true, label: r.v < 0 ? R.removed : R.added, value: amountPoints(r.v) }], foot: r.help };
  };

  const setTexts = () => {
    const v = V[view];
    if (!v) return;
    title.textContent = v.title;
    support.textContent = v.support;
  };

  const draw = () => {
    const W = Math.round(box.clientWidth);
    if (!W) return;
    const rows = rowsOf(view);
    const svg = el("svg", { class: "k-svg mod-svg", viewBox: `0 0 ${W} 100` });
    box.replaceChildren(svg);
    // One scale for the three views (the largest that fits each), so a smaller change looks smaller.
    const k = Math.min(...Object.keys(V).filter((g) => g !== view).map((g) => barLayout(svg, W, rowsOf(g)).k));
    const lay = barLayout(svg, W, rows, { k });
    svg.setAttribute("viewBox", `0 0 ${W} ${lay.H}`);
    svg.dataset.mode = lay.wide ? "wide" : "stack";
    svg.dataset.view = view;
    const { bands, gExtra } = drawBars(svg, lay, W);
    // Connectors: from the end of each step to the start of the next one, with gaps where a name crosses.
    const boxes = [...svg.querySelectorAll("text")].map((t) => t.getBBox());
    for (let i = 0; i < rows.length - 1; i++) {
      const a = rows[i], b = rows[i + 1];
      const xv = Math.round(lay.x(a.b)) + 0.5;
      const cuts = boxes.filter((q) => xv > q.x - 4 && xv < q.x + q.width + 4).map((q) => [q.y - 2, q.y + q.height + 2])
        .sort((p, q) => p[0] - q[0]);
      let cur = a.bottom;
      for (const [y1, y2] of [...cuts, [b.barY, b.barY]]) {
        if (y2 <= cur || y1 > b.barY) continue;
        if (y1 - cur >= 3) el("line", { class: "mod-link", x1: xv, x2: xv, y1: cur, y2: Math.min(y1, b.barY) }, gExtra);
        cur = Math.max(cur, y2);
      }
    }
    const state = ro?.state();
    ro?.destroy();
    ro = chartReadout({
      svg, readout,
      points: rows.map((r) => r.key),                // the total, at the bottom, is the default reading
      nearest: (px, py) => nearestRow(lay.rows, py),
      crosshair: false,
      plot: { left: 0, right: W, top: 0, bottom: lay.H },
      label: X.chart_label, keysHelp: X.keys, hints: { fine: X.hint_fine, touch: X.hint_touch },
      render: (k) => reading(rows, k),
      mark: (k, st) => bands.forEach((b, key) => b.classList.toggle("is-on", st === "active" && key === k)),
      state,
    });
  };

  segmented("mix-client", "client", (g) => {
    if (g === view || !V[g]) return;
    view = g;
    setTexts();
    ro?.destroy();
    ro = null;
    draw();
  });
  draw();
  ready(box);
  onResize(box, draw);
}
