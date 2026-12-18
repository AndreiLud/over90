// Screen teste (chapter 9): three bars from zero, each with a short dashed mark at its own draw in the same
// months (labelled once), the verdict in words beside each bar (from the 90% interval of the difference to
// that draw, in facts.json), the difference in points only under the verdict of a bar above its draw, values
// outside the bar ends, a plain readout (hits, draw, difference) that follows a tap, the mouse and the
// keyboard, the glossary links of the support, the details written from the data, and the fit rule.
import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { PAGES, watch, openScreen, expectDrawn, openDetail } from "./helpers.mjs";

const CHART = '#teste [data-chart="backtest"]';
const READOUT = '#teste [data-readout-for="backtest"]';
const KEYS = ["leading", "rule", "baseline"];
const FIT = 836;          // kicker to detail buttons in a 900 px window under the 48 px bar
const locale = (lang) => JSON.parse(readFileSync(new URL(`../../site/locales/${lang === "pt" ? "pt-BR" : "en"}/teste.json`, import.meta.url), "utf8"));
const verdictOf = (d) => (d.low > 0 ? "above" : d.high < 0 ? "below" : "tie");
// One decimal, as fmt.num and fmt.signed in lib.js (Intl rounds half away from zero; U+2212 minus).
const abs1 = (lang, v, d = 1) => new Intl.NumberFormat(lang === "pt" ? "pt-BR" : "en", { minimumFractionDigits: d, maximumFractionDigits: d }).format(Math.abs(v));
const signed = (lang, v) => { const s = abs1(lang, v); return /[1-9]/.test(s) ? (v > 0 ? "+" : "−") + s : s; };
// fmt.signedPoints: "ponto" below 2 and "pontos" from 2 in Portuguese; "point" only for exactly 1 in English.
const signedPoints = (lang, v) => {
  const r = Math.round(Math.abs(v) * 10) / 10;
  const word = lang === "pt" ? (r < 2 ? "ponto" : "pontos") : (r === 1 ? "point" : "points");
  return `${signed(lang, v)} ${word}`;
};
const drawOf = (bt, k) => bt[`draw_${k}`];
const byHits = (bt) => [...KEYS].sort((a, b) => bt[b].precision - bt[a].precision);

// Text boxes of the chart that overlap each other, leave the window, or are crossed by a draw mark.
const labelProblems = () => {
  const svg = document.querySelector('#teste [data-chart="backtest"] svg');
  const vw = document.documentElement.clientWidth;
  const boxes = [...svg.querySelectorAll("text")].filter((t) => t.textContent.trim()).map((t) => {
    const r = t.getBoundingClientRect();
    return { t: t.textContent.trim(), x0: r.left, x1: r.right, y0: r.top, y1: r.bottom };
  });
  const lines = [...svg.querySelectorAll(".bt-draw")].map((l) => l.getBoundingClientRect());
  const out = [];
  for (let i = 0; i < boxes.length; i++) {
    const a = boxes[i];
    if (a.x0 < -0.5 || a.x1 > vw + 0.5) out.push(`outside: ${a.t}`);
    for (const l of lines) if (l.left > a.x0 && l.left < a.x1 && l.top < a.y1 - 1 && l.bottom > a.y0 + 1) out.push(`crossed: ${a.t}`);
    for (let j = i + 1; j < boxes.length; j++) {
      const b = boxes[j];
      if (a.x0 < b.x1 - 1.5 && b.x0 < a.x1 - 1.5 && a.y0 < b.y1 - 1.5 && b.y0 < a.y1 - 1.5) out.push(`${a.t} × ${b.t}`);
    }
  }
  return out;
};

// After a jump to the screen: where the title, the chart and the detail buttons are.
const fitBoxes = () => {
  const s = document.getElementById("teste");
  const R = (q) => s.querySelector(q).getBoundingClientRect();
  return { bar: document.querySelector(".k-bar").getBoundingClientRect().bottom, kicker: R(".k-kicker").top, title: R("[data-title]").top,
    chartTop: R('[data-chart="backtest"] svg').top, chartBottom: R('[data-chart="backtest"] svg').bottom, buttons: R(".k-more").bottom, vh: innerHeight };
};
const jump = async (page) => {
  await page.evaluate(() => document.getElementById("teste").scrollIntoView());
  await page.waitForTimeout(300);
};

for (const p of PAGES) {
  test.describe(`teste ${p.lang}`, () => {
    const X = locale(p.lang);

    test("draws three bars, one draw mark per bar, verdicts from the interval and the difference of a bar above its draw", async ({ page }) => {
      const problems = watch(page);
      await openScreen(page, p, "teste");
      await expectDrawn(page, "backtest");
      const facts = await (await page.request.get("/data/facts.json")).json();
      const bt = facts.backtest.main;
      const M = bt.ci.metrics;
      const svg = page.locator(`${CHART} svg`);
      await expect(svg.locator("path.bt-bar")).toHaveCount(3);
      // One red bar, the top one; the bars are sorted by hit rate.
      await expect(svg.locator("path.bt-bar-hi")).toHaveCount(1);
      const order = await svg.locator("path.bt-bar").evaluateAll((ps) => ps.map((q) => q.dataset.row));
      expect(order).toEqual(byHits(bt));
      expect(await svg.locator("path.bt-bar-hi").getAttribute("data-row")).toBe(order[0]);
      // Each verdict follows the 90% interval of the difference to that criterion's same-month draw.
      for (const k of KEYS) {
        const want = X.verdict[verdictOf(M[`${k}_minus_draw`])];   // one or two text lines
        const got = (await svg.locator(`text[data-k="verdict"][data-row="${k}"]`).allTextContents()).join(" ");
        expect(got).toBe(want);
      }
      // The difference in points only under the verdict of a bar above its draw.
      const above = KEYS.filter((k) => verdictOf(M[`${k}_minus_draw`]) === "above");
      await expect(svg.locator('text[data-k="diff"]')).toHaveCount(above.length);
      for (const k of above) await expect(svg.locator(`text[data-k="diff"][data-row="${k}"]`)).toHaveText(signedPoints(p.lang, 100 * M[`${k}_minus_draw`].estimate));
      const others = await svg.locator('text:not([data-k="diff"])').allTextContents();
      expect(others.join(" ")).not.toMatch(/[+−]\d|pontos|points/);
      // One short dashed mark per bar, at that criterion's draw on the 0 to 100 scale; the label once.
      await expect(svg.locator(".bt-draw")).toHaveCount(3);
      const marks = await svg.evaluate((s) => [...s.querySelectorAll(".bt-draw")].map((l) => {
        const bar = s.querySelector(`path.bt-bar[data-row="${l.dataset.row}"]`).getBBox();
        return { k: l.dataset.row, x: +l.getAttribute("x1"), x0: bar.x, w: bar.width, y0: +l.getAttribute("y1"), y1: +l.getAttribute("y2"), barY: bar.y, barH: bar.height };
      }));
      for (const m of marks) {
        expect(Math.abs(m.x - (m.x0 + (m.w * drawOf(bt, m.k)) / bt[m.k].precision))).toBeLessThan(1.5);
        expect(m.y0).toBeLessThan(m.barY);
        expect(m.y1).toBeGreaterThan(m.barY + m.barH);
        expect(m.y1 - m.y0).toBeLessThan(m.barH + 16);
      }
      await expect(svg.locator('text[data-k="draw"]').first()).toHaveText(X.chart.draw.replace("{value}", abs1(p.lang, 100 * drawOf(bt, order[0]))));
      // Values always outside the bar ends; no text overlaps, is cut or is crossed by a mark.
      const inside = await svg.evaluate((s) => [...s.querySelectorAll('text[data-k="value"]')].filter((t) => {
        const b = s.querySelector(`path[data-row="${t.dataset.row}"]`).getBBox();
        return t.getBBox().x < b.x + b.width;
      }).length);
      expect(inside).toBe(0);
      expect(await page.evaluate(labelProblems)).toEqual([]);
      // The plain default readout: the top bar's hits per 100, its draw and the difference; no resampling.
      const ro = page.locator(READOUT);
      await expect(ro).toContainText(X.names[order[0]]);
      await expect(ro).toContainText(X.reading.per100.replace("{value}", abs1(p.lang, 100 * bt[order[0]].precision)));
      await expect(ro).toContainText(`${X.reading.draw}`);
      await expect(ro).toContainText(abs1(p.lang, 100 * drawOf(bt, order[0])));
      await expect(ro).toContainText(signedPoints(p.lang, 100 * M[`${order[0]}_minus_draw`].estimate));
      const roText = await ro.innerText();
      expect(roText).not.toContain(abs1(p.lang, bt.ci.replications, 0));
      expect(roText).not.toContain(signed(p.lang, 100 * M[`${order[0]}_minus_draw`].low));
      expect(problems).toEqual([]);
    });

    test("the support says the same-month draw and links its terms to the glossary", async ({ page }) => {
      await openScreen(page, p, "teste");
      const facts = await (await page.request.get("/data/facts.json")).json();
      const bt = facts.backtest.main;
      const top = byHits(bt)[0];
      const support = page.locator("#teste [data-support]");
      await expect(support).toContainText(`${abs1(p.lang, 100 * bt[top].precision, 0)} `);
      await expect(support).toContainText(`${abs1(p.lang, 100 * drawOf(bt, top), 0)}.`);
      await expect(support.locator('a.k-term[href="#glossario-sorteio"]')).toHaveCount(1);
      await expect(support.locator('a.k-term[href="#glossario-atraso-15-90"]')).toHaveCount(1);
      for (const id of ["glossario-sorteio", "glossario-atraso-15-90", "glossario-regra-nova"]) {
        await expect(page.locator(`#${id}`)).toHaveCount(1);
      }
      await expect(page.locator('#teste .k-note a.k-term[href="#glossario-regra-nova"]')).toHaveCount(1);
    });

    test("the readout follows a tap, the mouse and the keyboard", async ({ page, isMobile }) => {
      await openScreen(page, p, "teste");
      await expectDrawn(page, "backtest");
      const facts = await (await page.request.get("/data/facts.json")).json();
      const bt = facts.backtest.main;
      const svg = page.locator(`${CHART} svg`);
      const rule = await svg.locator('path.bt-bar[data-row="rule"]').boundingBox();
      if (isMobile) {
        await page.touchscreen.tap(rule.x + rule.width / 2, rule.y + rule.height / 2);
        await expect(page.locator(READOUT)).toContainText(X.names.rule);
        // The tapped bar's numbers stay inside the window (sticky readout).
        const box = await page.locator(READOUT).boundingBox();
        expect(box.y + box.height).toBeLessThanOrEqual(await page.evaluate(() => innerHeight) + 1);
      } else {
        await page.mouse.move(rule.x + rule.width / 2, rule.y + rule.height / 2);
        await expect(page.locator(".k-tip")).toBeVisible();
        await expect(page.locator(".k-tip")).toContainText(X.names.rule);
        await page.mouse.click(rule.x + rule.width / 2, rule.y + rule.height / 2);
        await expect(page.locator(READOUT)).toContainText(X.names.rule);
      }
      await expect(page.locator(READOUT)).toContainText(abs1(p.lang, 100 * drawOf(bt, "rule")));
      await expect(page.locator(READOUT)).toContainText(signedPoints(p.lang, 100 * bt.ci.metrics.rule_minus_draw.estimate));
      await expect(svg.locator(".bt-band.is-on")).toHaveCount(1);
      await svg.focus();
      await page.keyboard.press("End");
      const topKey = byHits(bt)[0];
      await expect(page.locator(READOUT)).toContainText(X.names[topKey]);
      await page.keyboard.press("ArrowDown");
      await expect(page.locator(READOUT)).not.toContainText(X.names[topKey]);
    });

    test("the details hold the draws, the intervals, the periods, the recent years and the return to the average", async ({ page }) => {
      const problems = watch(page);
      await openScreen(page, p, "teste");
      const facts = await (await page.request.get("/data/facts.json")).json();
      const bt = facts.backtest.main;
      const lead = bt.ci.metrics.leading_minus_draw;
      await openDetail(page, "teste", "tabela");
      const rows = page.locator("#teste-tabela tbody tr");
      await expect(rows).toHaveCount(3);
      const first = rows.first();
      await expect(first).toContainText(abs1(p.lang, 100 * drawOf(bt, "leading")));
      await expect(first).toContainText(signed(p.lang, 100 * lead.estimate));
      await expect(first).toContainText(signed(p.lang, 100 * lead.low));
      await expect(first).toContainText(signed(p.lang, 100 * lead.high));
      await openDetail(page, "teste", "periodos");
      const per = facts.periods.backtest_by_period;
      await expect(page.locator("#teste-periodos tbody tr")).toHaveCount(per.length);
      // Each cell against that criterion's own draw: bold when above it.
      const bold = await page.locator("#teste-periodos tbody td.is-up").count();
      const want = per.reduce((n, q) => n + KEYS.filter((k) => q[`precision_${k}`] != null && q[`precision_${k}`] > q[`draw_${k}`]).length, 0);
      expect(bold).toBe(want);
      await expect(page.locator("#teste-periodos tbody tr").first()).toContainText(abs1(p.lang, 100 * per[0].draw_leading));
      await expect(page.locator("#teste-periodos h3")).toHaveCount(3);
      for (const k of KEYS) {
        await expect(page.locator("#teste-periodos .bt-list")).toContainText(signed(p.lang, bt[k].mean_change_after_pp));
      }
      await openDetail(page, "teste", "ler");
      await expect(page.locator("#teste-ler .bt-list li")).toHaveCount(3);
      await expect(page.locator("#teste-ler")).toContainText(abs1(p.lang, bt.ci.replications, 0));
      await expect(page.locator("#teste-ler")).toContainText(signed(p.lang, 100 * lead.low));
      const text = await page.locator("#teste").innerText();
      expect(text).not.toMatch(/[\u2013\u2014]/);
      expect(problems).toEqual([]);
    });

    test("fits the window: desktop kicker to buttons, phone title and chart", async ({ page, isMobile }) => {
      await openScreen(page, p, "teste");
      await expectDrawn(page, "backtest");
      await jump(page);
      const f = await page.evaluate(fitBoxes);
      if (isMobile) {
        expect(f.title).toBeGreaterThanOrEqual(f.bar - 1);
        expect(f.chartBottom).toBeLessThanOrEqual(f.vh + 1);
        expect((f.chartBottom - f.chartTop) / f.vh).toBeLessThanOrEqual(0.6);
      } else {
        expect(f.buttons - f.kicker).toBeLessThanOrEqual(FIT);
      }
    });

    test("fits at 360x740 without overlap, cut or horizontal scroll, with margin on the right", async ({ page }) => {
      await page.setViewportSize({ width: 360, height: 740 });
      await openScreen(page, p, "teste");
      await expectDrawn(page, "backtest");
      expect(await page.evaluate(labelProblems)).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
      const margin = await page.locator(`${CHART} svg`).evaluate((s) => {
        const right = s.getBoundingClientRect().right;
        return Math.min(...[...s.querySelectorAll('text[data-k="verdict"], text[data-k="diff"]')].map((t) => right - t.getBoundingClientRect().right));
      });
      expect(margin).toBeGreaterThanOrEqual(7.5);
      await jump(page);
      const f = await page.evaluate(fitBoxes);
      expect(f.title).toBeGreaterThanOrEqual(f.bar - 1);
      expect(f.chartBottom).toBeLessThanOrEqual(f.vh + 1);
      expect((f.chartBottom - f.chartTop) / f.vh).toBeLessThanOrEqual(0.6);
    });
  });
}
