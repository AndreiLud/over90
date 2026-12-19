// Screen periodos (chapter 2): the two-column slope chart of the average before the pandemic and now, its
// scale, its readout line (the two columns only), the shared note on the accounting rule, the glossary links
// of the support, Como ler, the table of every period written by the template, and the fit of the screen.
// Colours and forms: the site-wide pair (individuals blue in long dashes, businesses ink in dots), Brasil thin
// and solid in secondary ink, the series the title talks about thicker with a bold name, and nothing red.
import { test, expect } from "@playwright/test";
import { PAGES, watch, openScreen, expectDrawn, openDetail } from "./helpers.mjs";

const CHART = '#periodos [data-chart="periods"]';
const READOUT = '#periodos [data-readout-for="periods"]';
const strings = (page) => page.evaluate(() => JSON.parse(document.getElementById("strings").textContent));
// Series colours as the browser paints them (the same values as in brasil.spec.mjs and styles/base.css).
const RGB = { PF: "rgb(55, 111, 166)", PJ: "rgb(28, 27, 24)", Total: "rgb(87, 83, 75)", red: "rgb(199, 85, 48)" };
// Who the title talks about, by its variant (the chart reads it from data-variant on the title).
const SUBJECT = { pf: ["PF"], pf_only: ["PF"], pj: ["PJ"], pj_only: ["PJ"], both: ["PF", "PJ"], none: ["PF", "PJ"] };

// Title variant, as src/over90/screens/periodos.py picks it (changes as the page shows them, one decimal).
const shown = (v) => Math.round(Math.abs(v) * 10) / 10 * Math.sign(v);
function variant(dPf, dPj) {
  const hi = Math.max(dPf, dPj), lo = Math.min(dPf, dPj);
  if (shown(hi) <= 0) return "none";
  if (shown(lo) > 0 && lo >= hi / 2) return "both";
  const who = dPf >= dPj ? "pf" : "pj";
  return shown(lo) > 0 ? who : `${who}_only`;
}

// Text boxes of the chart that overlap each other or leave the chart or the window (1 px of tolerance),
// and texts of the screen cut by their box.
const labelProblems = () => {
  const sec = document.getElementById("periodos");
  const svg = sec.querySelector('[data-chart="periods"] svg');
  const vw = document.documentElement.clientWidth;
  const sr = svg.getBoundingClientRect();
  const boxes = [...svg.querySelectorAll("text")].filter((t) => t.textContent.trim()).map((t) => {
    const r = t.getBoundingClientRect();
    return { t: t.textContent.trim(), x0: r.left, x1: r.right, y0: r.top, y1: r.bottom };
  });
  const out = [];
  for (let i = 0; i < boxes.length; i++) {
    const a = boxes[i];
    if (a.x0 < Math.max(0, sr.left) - 1 || a.x1 > Math.min(vw, sr.right) + 1 || a.y0 < sr.top - 1 || a.y1 > sr.bottom + 1) out.push(`outside: ${a.t}`);
    for (let j = i + 1; j < boxes.length; j++) {
      const b = boxes[j];
      if (a.x0 < b.x1 - 1 && b.x0 < a.x1 - 1 && a.y0 < b.y1 - 1 && b.y0 < a.y1 - 1) out.push(`${a.t} × ${b.t}`);
    }
  }
  for (const e of sec.querySelectorAll("h2, p, figcaption, .k-btn")) {
    if (e.closest("[hidden]")) continue;
    const r = e.getBoundingClientRect();
    if (r.width && (r.left < -0.5 || r.right > vw + 0.5)) out.push(`off screen: ${e.textContent.slice(0, 40)}`);
  }
  return out;
};
const pageText = () => {
  const sec = document.getElementById("periodos");
  return sec.innerText + [...sec.querySelectorAll("svg text")].map((t) => t.textContent).join(" ");
};

for (const p of PAGES) {
  test.describe(`periodos ${p.lang}`, () => {
    test("draws the two-column slope chart, the readout, the note, Como ler and the table", async ({ page }) => {
      const problems = watch(page);
      await openScreen(page, p, "periodos");
      await expectDrawn(page, "periods");
      const S = await strings(page);
      const per = await (await page.request.get("/data/periods.json")).json();
      const facts = await (await page.request.get("/data/facts.json")).json();
      const n = per.periods.length;
      // Title: who got worse; the support names the measure and both client types, from and to, and links
      // "inadimplência" and "pontos" to the glossary.
      const list = facts.periods.list;
      const v = variant(list.at(-1).pf - list[0].pf, list.at(-1).pj - list[0].pj);
      await expect(page.locator("#periodos [data-title]")).toHaveText(S.periodos.title[v]);
      const support = page.locator("#periodos [data-support]");
      await expect(support).toContainText(S.common.pf, { ignoreCase: true });
      await expect(support).toContainText(S.common.pj, { ignoreCase: true });
      await expect(support.locator('a.k-term[href="#glossario-ponto"]')).toHaveCount(1);
      await expect(support.locator('a.k-term[href="#glossario-over90"]')).toHaveCount(1);
      // Two column headers, the reading line, the mark of the new rule, both ends of the three lines and
      // nothing in between: no dots or names for the middle periods.
      const svg = page.locator(`${CHART} svg`);
      expect(await svg.getAttribute("aria-label")).toContain(S.periodos.chart_label);
      await expect(svg.locator('[data-k="head"][data-col="0"]').first()).toHaveText(S.common.periods.pre_pandemic.name);
      await expect(svg.locator(`[data-k="head"][data-col="${n - 1}"]`).first()).toHaveText(S.periodos.now);
      await expect(svg.locator('[data-k="reading"]')).toHaveText(S.periodos.reading);
      await expect(svg.locator('[data-k="rule"]')).toHaveText(S.common.accounting_label);
      await expect(svg.locator('[data-k="hatch"]')).toHaveCount(1);
      await expect(svg.locator("[data-end]")).toHaveCount(6);
      await expect(svg.locator("circle")).toHaveCount(6);
      await expect(svg.locator('[data-k="mid"], .pd-mid')).toHaveCount(0);
      // Each line in its colour and form: individuals blue in long dashes, businesses ink in dots, Brasil
      // solid in secondary ink and the thinnest. The series of the title is thicker and its name bold, in its
      // own colour; the others have regular names. Nothing in the chart is red. The grid of a time chart.
      await expect(page.locator("#periodos [data-title]")).toHaveAttribute("data-variant", v);
      const look = await svg.evaluate((sv) => {
        const cs = (e) => getComputedStyle(e);
        const line = (k) => { const l = sv.querySelector(`line[data-series="${k}"]`); return { stroke: cs(l).stroke, dash: cs(l).strokeDasharray, width: parseFloat(cs(l).strokeWidth) }; };
        const name = (k) => {
          const t = [...sv.querySelectorAll(`[data-k="end"][data-side="R"][data-series="${k}"] tspan`)].find((q) => !/\d/.test(q.textContent));
          return { fill: cs(t).fill, weight: +cs(t).fontWeight };
        };
        const dot = (k) => +sv.querySelector(`circle[data-series="${k}"][data-end="R"]`).getAttribute("r");
        const keys = ["PF", "PJ", "Total"];
        return { ...Object.fromEntries(keys.map((k) => [k, { ...line(k), name: name(k), r: dot(k) }])),
          red: [...sv.querySelectorAll("*")].filter((e) => [cs(e).stroke, cs(e).fill].includes("rgb(199, 85, 48)")).length,
          time: sv.classList.contains("k-time"), grid: +cs(sv.querySelector(".k-grid")).strokeOpacity };
      });
      for (const k of ["PF", "PJ", "Total"]) {
        expect(look[k].stroke, k).toBe(RGB[k]);
        expect(look[k].name.fill, `${k} name`).toBe(RGB[k]);
      }
      expect(look.PF.dash).not.toBe("none");
      expect(look.PJ.dash).not.toBe("none");
      expect(look.PF.dash).not.toBe(look.PJ.dash);
      expect(look.Total.dash).toBe("none");
      for (const k of ["PF", "PJ"]) {
        const hi = SUBJECT[v].includes(k);
        expect(look[k].name.weight >= 600, `${k} name bold`).toBe(hi);
        expect(look[k].width, `${k} wider than Brasil`).toBeGreaterThan(look.Total.width);
        if (hi) expect(look[k].r, `${k} end dot`).toBeGreaterThan(look.Total.r);
      }
      expect(look.Total.name.weight).toBeLessThan(600);
      expect(look.red).toBe(0);
      expect(look.time).toBe(true);
      expect(look.grid).toBeLessThanOrEqual(0.4);
      // The scale: the zero line and a faint line every 2 points, each labelled (0%, 2%, 4%...).
      const ticks = await svg.locator('[data-k="tick"]').allTextContents();
      expect(ticks.length).toBeGreaterThanOrEqual(3);
      ticks.forEach((t, i) => expect(t).toBe(`${2 * i}%`));
      await expect(svg.locator('[data-k="grid"]')).toHaveCount(ticks.length);
      expect(await page.evaluate(labelProblems)).toEqual([]);
      // At rest the readout reads the latest period; under the caption the shared note on the rule.
      const lastName = S.common.periods[per.periods.at(-1).id].name;
      await expect(page.locator(READOUT)).toContainText(S.periodos.now);
      await expect(page.locator(READOUT)).toContainText(lastName);
      await expect(page.locator(READOUT)).toContainText(S.periodos.rule_all);
      // The readout keys repeat each line's form; the series of the title comes first.
      const keys = await page.locator(`${READOUT} .k-ro-item`).evaluateAll((items) => items.map((it) => [
        it.querySelector(".k-ro-label").textContent, [...it.querySelector(".k-key").classList].filter((c) => c !== "k-key").join(" ")]));
      const form = { [S.common.pf]: "k-key-longdash", [S.common.pj]: "k-key-dot", [S.common.series_total]: "" };
      expect(keys.map(([label]) => label)).toHaveLength(3);
      for (const [label, cls] of keys) expect(cls, label).toBe(form[label]);
      expect(keys[0][0]).toBe(SUBJECT[v][0] === "PF" ? S.common.pf : S.common.pj);
      await expect(page.locator('#periodos .k-note[data-note="gradual"]')).toHaveText(S.common.note_gradual);
      // Como ler: the periods in between are in the table, the monthly curve in chapter 1, the method.
      await openDetail(page, "periodos", "ler");
      await expect(page.locator("#periodos-ler p").first()).toBeVisible();
      await expect(page.locator('#periodos-ler a[href="#metodo"]')).toBeVisible();
      await expect(page.locator('#periodos-ler a[href="#brasil"]')).toBeVisible();
      await expect(page.locator('#periodos-ler a.k-term[href="#glossario-regra-nova"]')).toHaveCount(1);
      // The table keeps every period, the middle ones included.
      await openDetail(page, "periodos", "tabela");
      await expect(page.locator('#periodos [data-table-for="periods"] tbody tr')).toHaveCount(n);
      for (const q of per.periods) await expect(page.locator('#periodos [data-table-for="periods"] tbody')).toContainText(S.common.periods[q.id].name);
      expect(await page.evaluate(pageText)).not.toMatch(/[\u2013\u2014]/);
      expect(problems).toEqual([]);
    });

    test("the readout reads only the two columns, from the keyboard, the mouse and a tap", async ({ page, isMobile }) => {
      await openScreen(page, p, "periodos");
      await expectDrawn(page, "periods");
      const S = await strings(page);
      const per = await (await page.request.get("/data/periods.json")).json();
      const name = (k) => S.common.periods[per.periods[k].id].name;
      const n = per.periods.length;
      const svg = page.locator(`${CHART} svg`);
      await svg.focus();
      await page.keyboard.press("Home");
      await expect(page.locator(READOUT)).toContainText(name(0));
      await expect(page.locator(READOUT)).toContainText(S.periodos.no_event);
      await page.keyboard.press("End");
      await expect(page.locator(READOUT)).toContainText(S.periodos.now);
      // From the latest column one step left is the first column: the periods in between are not read.
      await page.keyboard.press("ArrowLeft");
      await expect(page.locator(READOUT)).toContainText(name(0));
      for (let k = 1; k < n - 1; k++) await expect(page.locator(READOUT)).not.toContainText(name(k));
      await page.keyboard.press("ArrowRight");
      await expect(page.locator(READOUT)).toContainText(S.periodos.now);
      await page.keyboard.press("Escape");
      // A click or a tap on the left column reads it and marks its header.
      const dot = await svg.locator('circle[data-end="L"][data-series="PF"]').boundingBox();
      const at = { x: dot.x + dot.width / 2, y: dot.y + dot.height / 2 };
      if (isMobile) await page.touchscreen.tap(at.x, at.y);
      else await page.mouse.click(at.x, at.y);
      await expect(page.locator(READOUT)).toContainText(name(0));
      await expect(page.locator(READOUT)).not.toContainText(S.periodos.now);
      await expect(svg.locator('[data-k="head"][data-col="0"]').first()).toHaveClass(/is-on/);
      await expect(svg.locator(".pd-band")).toBeVisible();
      if (isMobile) await expect(page.locator(READOUT)).toHaveClass(/k-ro-sticky/);
    });

    test("labels stay apart at 1440, 1024, 412 and 360 px", async ({ page, isMobile }) => {
      test.skip(isMobile, "the widths are set by hand on the desktop browser");
      for (const width of [1440, 1024, 412, 360]) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto("about:blank");
        await openScreen(page, p, "periodos");
        await expectDrawn(page, "periods");
        await expect(page.locator(`${CHART} svg`)).toHaveAttribute("data-mode", width < 640 ? "narrow" : "wide");
        expect(await page.evaluate(labelProblems), `${width} px`).toEqual([]);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
        await openDetail(page, "periodos", "tabela");
        const box = page.locator('#periodos [data-table-for="periods"]');
        expect(await box.evaluate((b) => b.scrollWidth - b.clientWidth), `table at ${width} px`).toBeLessThanOrEqual(0);
        await page.locator("#periodos-tabela-btn").click();
      }
    });

    test("fits the window: 836 px on desktop, title and chart together on a phone", async ({ page, isMobile }) => {
      const sizes = isMobile ? [null, { width: 360, height: 740 }] : [{ width: 1440, height: 900 }];
      for (const size of sizes) {
        if (size) await page.setViewportSize(size);
        await page.goto("about:blank");
        await openScreen(page, p, "periodos");
        await expectDrawn(page, "periods");
        const m = await page.evaluate(() => {
          const s = document.getElementById("periodos");
          const R = (q) => s.querySelector(q).getBoundingClientRect();
          const bar = document.querySelector(".k-bar").getBoundingClientRect().height;
          const ro = s.querySelector("[data-readout-for]");
          const min = parseFloat(ro.style.minHeight) || 0;
          ro.style.minHeight = "";
          const natural = ro.getBoundingClientRect().height;
          ro.style.minHeight = `${min}px`;
          return { vh: innerHeight, bar, kickerToButtons: R(".k-more").bottom - R(".k-kicker").top,
            titleToChart: R(".k-figure .k-chart").bottom - R("[data-title]").top, chart: R(".k-figure .k-chart").height,
            blank: min - natural };
        });
        const where = size ? `${size.width}x${size.height}` : "Pixel 7";
        if (isMobile) {
          expect(m.titleToChart, `title and chart at ${where}`).toBeLessThanOrEqual(m.vh - m.bar);
          expect(m.chart / m.vh, `chart share at ${where}`).toBeLessThanOrEqual(0.6);
        } else {
          expect(m.kickerToButtons, "kicker to buttons at 1440x900").toBeLessThanOrEqual(836);
        }
        // At rest the line under the chart reserves no blank paper.
        expect(m.blank, `readout at ${where}`).toBeLessThanOrEqual(1);
      }
    });
  });
}
