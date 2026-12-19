// Screen brasil (chapter 1): the opening, the long curve (Brasil, individuals and businesses, each in its own
// colour and form) with its lower panel (Selic and unemployment on one % scale), its readout, the smoothing
// switch, the details, and the fit of the opening in one window.
import { test, expect } from "@playwright/test";
import { PAGES, watch, openScreen, expectDrawn, openDetail } from "./helpers.mjs";

const chart = (page) => page.locator('[data-chart="long"]');
const svg = (page) => page.locator('[data-chart="long"] svg');
const readoutHead = (page) => page.locator('[data-readout-for="long"] .k-ro-when');
// Labelled events: two on desktop, one on a phone (the most important first), the same in both languages.
const LABELLED = { desktop: ["reg_cmn4966_contabil", "auxilio_pagamentos_2020"], phone: ["reg_cmn4966_contabil"] };
// Series colours (styles/base.css: --c-subject, --c-pf, --c-pj, --c-selic, --c-unemp, --c-ref).
const RGB = { Total: "rgb(199, 85, 48)", PF: "rgb(55, 111, 166)", PJ: "rgb(28, 27, 24)", selic: "rgb(138, 44, 7)",
  unemployment: "rgb(32, 82, 130)", ref: "rgb(143, 139, 132)" };

// Text boxes of the chart that overlap, leave the chart, or are crossed by an event leader.
const chartIssues = (s) => {
  const sr = s.getBoundingClientRect();
  const boxes = [...s.querySelectorAll("text")].filter((t) => t.getBBox().width > 0)
    .map((t) => ({ t: t.textContent, k: t.dataset.k, ev: t.dataset.event, r: t.getBoundingClientRect() }));
  const out = [];
  for (const a of boxes) if (a.r.left < sr.left - 1 || a.r.right > sr.right + 1 || a.r.top < sr.top - 1) out.push(`cut ${a.t}`);
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i].r, b = boxes[j].r;
    if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2) out.push(`${boxes[i].t} / ${boxes[j].t}`);
  }
  for (const l of s.querySelectorAll("line.k-leader")) {
    const r = l.getBoundingClientRect();
    for (const a of boxes) {
      if (a.k === "event" && a.ev === l.dataset.event) continue;
      if (r.left > a.r.left - 1 && r.left < a.r.right + 1 && r.bottom > a.r.top + 1 && r.top < a.r.bottom - 1) out.push(`leader ${l.dataset.event} / ${a.t}`);
    }
  }
  return out;
};

for (const p of PAGES) {
  test.describe(`brasil ${p.lang}`, () => {
    test("draws the opening, the long curve and its table", async ({ page }) => {
      const problems = watch(page);
      await openScreen(page, p, "brasil");
      await expect(page.locator("#brasil h1")).toHaveCount(1);
      await expect(page.locator("#brasil .k-hero-num")).toHaveText(/^\d+[.,]\d%$/);
      // Reais in every R$ 1.000: a whole number, never cents (one decimal is the rule, ESPEC).
      await expect(page.locator("#brasil .k-hero-label")).toContainText(/R\$\s1[.,]000\b.+R\$\s\d+\s/);
      await expect(page.locator("#brasil .k-hero-label")).not.toContainText(/\d[.,]\d\d(?!\d)/);
      // One line under the number: the 12-month change with both months; no separate date line.
      await expect(page.locator("#brasil .k-hero-delta")).toHaveText(/\d+[.,]\d%.+\d{4}.+\d+[.,]\d%.+\d{4}\.$/);
      await expect(page.locator("#brasil .k-hero-date")).toHaveCount(0);
      await expectDrawn(page, "long");
      // Each series in its own colour and form: Brasil red and solid, individuals blue in long dashes,
      // businesses ink in dots; the Selic and unemployment in the lower panel; the average thin, solid, lighter.
      for (const s of ["Total", "PF", "PJ", "selic", "unemployment"]) await expect(svg(page).locator(`path[data-series="${s}"]`)).toHaveCount(1);
      const look = await svg(page).evaluate((sv) => {
        const cs = (e) => getComputedStyle(e);
        const of = (e) => ({ stroke: cs(e).stroke, dash: cs(e).strokeDasharray, width: parseFloat(cs(e).strokeWidth) });
        const out = Object.fromEntries(["Total", "PF", "PJ", "selic", "unemployment"].map((k) => [k, of(sv.querySelector(`path[data-series="${k}"]`))]));
        out.ref = of(sv.querySelector('[data-k="ref-line"]'));
        return out;
      });
      for (const [k, rgb] of Object.entries(RGB)) expect(look[k].stroke, k).toBe(rgb);
      expect(look.Total.dash).toBe("none");
      expect(look.PF.dash).not.toBe("none");
      expect(look.PJ.dash).not.toBe("none");
      expect(look.PF.dash).not.toBe(look.PJ.dash);
      expect(look.ref.dash).toBe("none");
      expect(look.ref.width).toBeLessThan(Math.min(look.Total.width, look.PF.width, look.PJ.width));
      // Two labelled events at most, the period ruler with the accounting hatch, the pre-pandemic average.
      const events = await svg(page).locator('[data-k="event"]').count();
      expect(events).toBeGreaterThan(0);
      expect(events).toBeLessThanOrEqual(2);
      await expect(svg(page).locator('[data-k="hatch-label"]')).toHaveCount(1);
      await expect(svg(page).locator('[data-k="ref"]')).toHaveCount(1);
      await openDetail(page, "brasil", "tabela");
      const table = page.locator('#brasil [data-table-for="long"] table');
      await expect(table).toBeVisible();
      expect(await table.locator("tbody tr").count()).toBeGreaterThan(100);
      // Headers without soft hyphens (a wide table scrolls with the shared cue instead).
      expect(await table.locator("thead").textContent()).not.toMatch(/\u00ad/);
      expect(problems).toEqual([]);
    });

    test("the lower panel: its heading, one % scale for both, the Selic in steps, unemployment continuous, names apart in their own form", async ({ page, isMobile }) => {
      await openScreen(page, p, "brasil");
      await expectDrawn(page, "long");
      const widths = isMobile ? [{ width: 412, height: 839 }, { width: 360, height: 740 }] : [{ width: 1440, height: 900 }, { width: 1024, height: 768 }];
      for (const size of widths) {
        await page.setViewportSize(size);
        await expect.poll(() => svg(page).evaluate((s) => Math.round(s.viewBox.baseVal.width))).toBe(await chart(page).evaluate((e) => Math.round(e.clientWidth)));
        const r = await svg(page).evaluate((s) => {
          const box = (e) => e.getBoundingClientRect();
          const base0 = box(s.querySelector(".k-ygrid .k-baseline"));
          const strip = ["selic", "unemployment"].map((k) => s.querySelector(`path[data-series="${k}"]`));
          const main = ["Total", "PF", "PJ"].map((k) => s.querySelector(`path[data-series="${k}"]`));
          const title = s.querySelector('[data-k="strip-title"]');
          const ends = ["selic", "unemployment"].map((k) => s.querySelector(`[data-k="end-${k}"]`));
          const mainLabels = ["PF", "Total", "PJ"].map((k) => s.querySelector(`[data-k="end-${k}"]`));
          const mainEnds = mainLabels.map(box);
          const grid = s.querySelector('.k-ygrid[data-panel="macro"]');
          const gridYs = [...grid.querySelectorAll("line")].map((l) => box(l).top);
          // Segments of a path ("M x,y L x,y ..."): a line in steps only runs flat or straight up and down.
          const segs = (e) => {
            const pts = (e.getAttribute("d").match(/-?\d+(\.\d+)?(e-?\d+)?/g) || []).map(Number);
            const out = [];
            for (let k = 2; k + 1 < pts.length; k += 2) out.push([pts[k] - pts[k - 2], pts[k + 1] - pts[k - 1]]);
            return out;
          };
          const diagonal = (e) => segs(e).filter(([dx, dy]) => Math.abs(dx) > 0.01 && Math.abs(dy) > 0.01).length;
          const width = (e) => parseFloat(getComputedStyle(e).strokeWidth);
          return {
            dash: strip.map((e) => getComputedStyle(e).strokeDasharray),
            stroke: strip.map((e) => getComputedStyle(e).stroke),
            diagonal: strip.map(diagonal),
            stripWidth: strip.map(width), mainWidth: main.map(width),
            title: title?.textContent, lead: title?.querySelector(".k-chart-head-lead")?.textContent,
            titleTop: title && box(title).top, mainBottom: base0.bottom,
            stripTop: Math.min(...strip.map((e) => box(e).top)), stripBottom: Math.max(...strip.map((e) => box(e).bottom)),
            gridLabels: [...grid.querySelectorAll("text")].map((t) => t.textContent),
            gridTop: Math.min(...gridYs), gridBottom: Math.max(...gridYs),
            endFill: ends.map((e) => getComputedStyle(e.querySelector("tspan")).fill),
            endSize: ends.map((e) => getComputedStyle(e.querySelector("tspan")).fontSize),
            endLines: ends.map((e) => e.querySelectorAll("tspan").length),
            endText: ends.map((e) => e.textContent),
            mainLines: mainLabels.map((e) => e.querySelectorAll("tspan").length),
            marks: ["selic", "unemployment"].map((k) => s.querySelector(`[data-k="mark-${k}"]`)?.tagName),
            endBoxes: ends.map((e) => { const b = box(e); return [b.top, b.bottom]; }),
            endTops: ends.map((e) => box(e).top), mainEndBottom: Math.max(...mainEnds.map((b) => b.bottom)),
          };
        });
        const at = `${size.width}`;
        expect(r.dash, at).toEqual(["none", "none"]);
        expect(r.stroke, at).toEqual([RGB.selic, RGB.unemployment]);
        // The Selic in steps (no diagonal segment), unemployment a continuous line (diagonal segments).
        expect(r.diagonal[0], at).toBe(0);
        expect(r.diagonal[1], at).toBeGreaterThan(10);
        // The panel to compare with is lighter: its lines are thinner than every line of the main panel.
        for (const w of r.stripWidth) expect(w, at).toBeLessThan(Math.min(...r.mainWidth));
        // "Para comparar: ..., em %": the lead in its own tone, the unit at the end.
        expect(r.title, at).toMatch(/%$/);
        expect(r.title.startsWith(r.lead), at).toBe(true);
        // One scale for both: zero and a top value labelled, and both lines inside it.
        expect(r.gridLabels.length, at).toBe(2);
        expect(r.gridLabels[0], at).toMatch(/^0\s?%$/);
        expect(r.gridLabels[1], at).toMatch(/^\d+\s?%$/);
        expect(r.stripTop, at).toBeGreaterThanOrEqual(r.gridTop - 2);
        expect(r.stripBottom, at).toBeLessThanOrEqual(r.gridBottom + 1);
        // Heading under the main panel, lines under the heading, end labels never level with the main ones.
        expect(r.titleTop, at).toBeGreaterThan(r.mainBottom + 8);
        expect(r.stripTop, at).toBeGreaterThan(r.titleTop);
        // The names in their colour, in one line and without a value: a form no main label has (name and
        // value), so no figure there reads as one of the main panel's.
        expect(r.endFill, at).toEqual([RGB.selic, RGB.unemployment]);
        expect(r.endSize, at).toEqual(["14px", "14px"]);
        expect(r.endLines, at).toEqual([1, 1]);
        for (const t of r.endText) expect(t, at).not.toMatch(/\d/);
        for (const n of r.mainLines) expect(n, at).toBeGreaterThanOrEqual(2);
        // A second cue besides colour: a square at the end of the Selic, a dot at the end of unemployment.
        expect(r.marks, at).toEqual(["rect", "circle"]);
        for (const t of r.endTops) expect(t, at).toBeGreaterThan(r.mainEndBottom);
        // The two names never touch: at least 4 px between their boxes.
        const [a, b] = [...r.endBoxes].sort((u, v) => u[0] - v[0]);
        expect(b[0] - a[1], at).toBeGreaterThanOrEqual(4);
        expect(await svg(page).evaluate(chartIssues), at).toEqual([]);
      }
    });

    test("two events on desktop and one on a phone, the same in both languages, and no leader crosses a label", async ({ page, isMobile }) => {
      await openScreen(page, p, "brasil");
      await expectDrawn(page, "long");
      const widths = isMobile ? [{ width: 360, height: 740 }, { width: 412, height: 839 }] : [{ width: 1024, height: 768 }, { width: 1440, height: 900 }];
      for (const size of widths) {
        await page.setViewportSize(size);
        await expect.poll(() => svg(page).evaluate((s) => Math.round(s.viewBox.baseVal.width))).toBe(await chart(page).evaluate((e) => Math.round(e.clientWidth)));
        const ids = await svg(page).locator('[data-k="event"]').evaluateAll((ts) => ts.map((t) => t.dataset.event));
        expect(ids.sort(), `${size.width}`).toEqual([...LABELLED[isMobile ? "phone" : "desktop"]].sort());
        expect(await svg(page).evaluate(chartIssues), `${size.width}`).toEqual([]);
      }
    });

    test("moving average is off at first, redraws the lines and leaves a gap at the accounting rule", async ({ page }) => {
      await openScreen(page, p, "brasil");
      await expectDrawn(page, "long");
      const box = page.locator('[data-ma="long"]');
      await expect(box).not.toBeChecked();
      const line = () => svg(page).locator('path[data-series="Total"]').getAttribute("d");
      const before = await line();
      expect((before.match(/M/g) || []).length).toBe(1);
      await box.check();
      await expect.poll(line).not.toBe(before);
      // Two pieces: the average never takes months from both sides of the rule.
      expect(((await line()).match(/M/g) || []).length).toBe(2);
      await expect(svg(page).locator('[data-k="ma-note"]')).toHaveCount(1);
      await box.uncheck();
      await expect.poll(line).toBe(before);
    });

    test("the readout shows the latest month, follows the keyboard and marks the changes across the rule", async ({ page }) => {
      await openScreen(page, p, "brasil");
      await expectDrawn(page, "long");
      // Each key repeats its line: Brasil solid and thicker (the red series of the title), individuals long
      // dashes, businesses dots, the Selic a step, unemployment solid.
      const keys = await page.locator('[data-readout-for="long"] .k-ro-item .k-key').evaluateAll((ks) => ks.map((k) => [...k.classList].filter((c) => c !== "k-key").join(" ")));
      expect(keys).toEqual(["k-key-hi", "k-key-longdash", "k-key-dot", "k-key-step", ""]);
      const note = page.locator('[data-readout-for="long"] .k-ro-item').first().locator(".k-ro-note");
      const across = /\((compara regra antiga e nova|compares old and new rule)\)$/;
      const last = await readoutHead(page).textContent();
      await expect(note).not.toHaveText(across);
      await svg(page).focus();
      await page.keyboard.press("Home");
      await expect(readoutHead(page)).not.toHaveText(last);
      const first = await readoutHead(page).textContent();
      await page.keyboard.press("ArrowRight");
      await expect(readoutHead(page)).not.toHaveText(first);
      await page.keyboard.press("End");
      await expect(readoutHead(page)).toHaveText(last);
      // Ten months back from out/2026 is dez/2025: its 12-month change compares the old rule with the new one.
      for (let k = 0; k < 10; k++) await page.keyboard.press("ArrowLeft");
      await expect(readoutHead(page)).toHaveText(/2025/);
      await expect(note).toHaveText(across);
      await page.keyboard.press("PageDown");
      await expect(readoutHead(page)).toHaveText(/2024/);
      await expect(note).not.toHaveText(across);
    });

    test("a tap near an event dot reads that month and names the event", async ({ page, isMobile }) => {
      test.skip(!isMobile, "touch only");
      await openScreen(page, p, "brasil");
      await expectDrawn(page, "long");
      const dot = svg(page).locator("circle.k-event-dot").first();
      await dot.scrollIntoViewIfNeeded();
      const b = await dot.boundingBox();
      await page.touchscreen.tap(b.x + b.width / 2 + 3, b.y + b.height / 2 + 4);
      await expect(page.locator('[data-readout-for="long"] .k-ro-foot')).toBeVisible();
      await expect(page.locator(".k-tip")).toBeHidden();
      // Two columns under Brasil: individuals beside businesses, the Selic beside unemployment.
      const tops = await page.locator('[data-readout-for="long"] .k-ro-item').evaluateAll((items) => items.map((i) => Math.round(i.getBoundingClientRect().top)));
      expect(tops.length).toBe(5);
      expect(tops[1]).toBe(tops[2]);
      expect(tops[3]).toBe(tops[4]);
    });

    test("glossary links: ponto in the line under the number, the rule in the support, 15 to 90 days in the note", async ({ page }) => {
      await openScreen(page, p, "brasil");
      await expect(page.locator('#brasil .k-hero-delta a.k-term[href="#glossario-ponto"]')).toHaveCount(1);
      await expect(page.locator('#brasil .k-support a.k-term[href="#glossario-regra-nova"]')).toHaveCount(1);
      await expect(page.locator('#brasil [data-note="1590"] a.k-term[href="#glossario-atraso-15-90"]')).toHaveCount(1);
      // The note under the chart is one sentence.
      expect(((await page.locator('#brasil [data-note="1590"]').textContent()).match(/[.!?](\s|$)/g) || []).length).toBe(1);
    });

    test("the detail holds the amounts, the two estimates of the rule, the turn of the year, the 15 to 90 days and its sources", async ({ page }) => {
      await openScreen(page, p, "brasil");
      await openDetail(page, "brasil", "regra");
      const panel = page.locator("#brasil-regra");
      await expect(panel.locator("p")).toHaveCount(7);
      await expect(panel).toContainText(/R\$\s\d+\s(bi|bn)/);
      await expect(panel).toContainText(/(dez\/|Dec )2025.+(jan\/|Jan )2026/);
      await expect(panel).toContainText(/15 (a|to) 90/);
      await expect(panel.locator('a[href^="https://www.bcb.gov.br/"]')).toHaveCount(2);
    });

    test("no chart text overlaps another or leaves the chart", async ({ page }) => {
      await openScreen(page, p, "brasil");
      await expectDrawn(page, "long");
      for (const smooth of [false, true]) {
        if (smooth) await page.locator('[data-ma="long"]').check();
        expect(await svg(page).evaluate(chartIssues), smooth ? "smoothed" : "monthly").toEqual([]);
      }
    });

    test("on desktop the title, the number and the curve share the first window", async ({ page, isMobile }) => {
      test.skip(isMobile, "desktop only");
      await page.goto(p.path, { waitUntil: "networkidle" });
      await expect(chart(page)).not.toHaveAttribute("aria-busy", "true", { timeout: 15_000 });
      const vh = page.viewportSize().height;
      for (const sel of ["#brasil h1", "#brasil .k-hero-num", '[data-chart="long"] path[data-series="Total"]']) {
        const b = await page.locator(sel).boundingBox();
        expect(b.y + b.height, sel).toBeLessThanOrEqual(vh);
      }
    });

    test("fits: kicker to the detail buttons in a 900 px window; on a phone the title and the main panel together", async ({ page, isMobile }) => {
      const sizes = isMobile ? [{ width: 412, height: 839 }, { width: 360, height: 740 }] : [{ width: 1440, height: 900 }];
      await openScreen(page, p, "brasil");
      await expectDrawn(page, "long");
      for (const size of sizes) {
        await page.setViewportSize(size);
        await page.waitForTimeout(300);
        const m = await page.evaluate(() => {
          const s = document.getElementById("brasil");
          const bar = document.querySelector(".k-bar").getBoundingClientRect().height;
          const R = (sel) => s.querySelector(sel).getBoundingClientRect();
          const svgEl = s.querySelector('[data-chart="long"] svg');
          const sv = svgEl.getBoundingClientRect();
          return { bar, vh: innerHeight, kicker: R(".k-kicker").top, title: R("[data-title]").top, more: R(".k-more").bottom,
            chartH: sv.height, mainBottom: sv.top + +svgEl.dataset.mainBottom };
        });
        if (!isMobile) {
          // The kicker 16 px under the bar, the detail buttons inside the window.
          expect(m.more - m.kicker, `${size.width}`).toBeLessThanOrEqual(m.vh - m.bar - 16);
        } else {
          expect(m.mainBottom - m.title, `${size.width}`).toBeLessThanOrEqual(m.vh - m.bar);
          expect(m.chartH / m.vh, `${size.width}`).toBeLessThanOrEqual(0.6);
        }
      }
    });
  });
}
