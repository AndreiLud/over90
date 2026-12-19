// Screen juros (chapter 7): two strips on one time axis (Selic of some months before, delinquency), the readout
// that follows a click, a tap or the keyboard, the table, and the correlation by lag inside "Como medimos".
// Round 4: one hatch only (the ruler's), the words "sobe" and "cai" inside the strips, the months out of the
// calculation in grey dashes with one label, the unemployment sentence as a note after the caption, the unit
// linked to the glossary, and the fit (kicker to buttons within 836 px at 1440x900; title and chart together
// on the phone, the chart at most 60% of the window).
// Adjustment 3: the Selic in its site-wide colour and form (rust, in steps), the rate as the red line of the
// subject, thinner; the months out of the calculation in grey dashes; a time chart (lighter grid, zero lines
// in the context tone); keys that repeat each line.
import { test, expect } from "@playwright/test";
import { PAGES, watch, openScreen, expectDrawn, openDetail } from "./helpers.mjs";

// The same values as tests/site/brasil.spec.mjs (styles/base.css --c-selic, --c-subject; --ink, --ink-2, --context).
const RGB = { selic: "rgb(138, 44, 7)", rate: "rgb(199, 85, 48)", ink: "rgb(28, 27, 24)", ink2: "rgb(87, 83, 75)",
  context: "rgb(207, 200, 186)" };
// Segments of a path ("M x,y L x,y ..."); a line in steps only runs flat or straight up and down.
const diagonals = (sv, sel) => sv.evaluate((s, q) => {
  const pts = (s.querySelector(q).getAttribute("d").match(/-?\d+(\.\d+)?(e-?\d+)?/g) || []).map(Number);
  let n = 0;
  for (let k = 2; k + 1 < pts.length; k += 2) if (Math.abs(pts[k] - pts[k - 2]) > 0.01 && Math.abs(pts[k + 1] - pts[k - 1]) > 0.01) n++;
  return n;
}, sel);

const strings = (page) => page.evaluate(() => JSON.parse(document.getElementById("strings").textContent));
const monthText = (S, key) => S.common.fmt.month_short
  .replace("{m}", S.common.months_short[+key.slice(5, 7) - 1]).replace("{y}", key.slice(0, 4));
const index = (key) => +key.slice(0, 4) * 12 + +key.slice(5, 7) - 1;
const keyOf = (i) => `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`;

for (const p of PAGES) {
  test.describe(`juros ${p.lang}`, () => {
    test("draws both strips, the months out of the calculation and the table", async ({ page }) => {
      const problems = watch(page);
      await openScreen(page, p, "juros");
      await expectDrawn(page, "lags");
      const facts = await (await page.request.get("/data/facts.json")).json();
      const history = await (await page.request.get("/data/history.json")).json();
      const A = facts.associations.selic.total;
      const svg = page.locator('#juros [data-chart="lags"] svg');
      for (const s of ["selic", "rate", "out"]) await expect(svg.locator(`path[data-series="${s}"]`)).toHaveCount(1);
      const S = await strings(page);
      await expect(svg.locator("text", { hasText: S.juros.chart.rate_name }).first()).toBeVisible();
      // One label for the months out of the calculation (one or two lines), with the shared words.
      const out = S.juros.chart.out_label.replace("{rule}", S.common.across_rule);
      expect((await svg.locator('text[data-k="out"]').allTextContents()).join(" ")).toBe(out);
      // One hatch only: the ruler's (the new rule itself); no hatch over the plot.
      await expect(svg.locator(".k-hatch")).toHaveCount(1);
      await expect(svg.locator('rect[fill^="url("]:not(.k-hatch)')).toHaveCount(await svg.locator('.k-ruler [data-k="hatch"] rect[fill^="url("]').count());
      // No dual axis and no gutter: the words "sobe" and "cai" inside each strip, the zero lines from the left edge.
      await expect(svg.locator('text[data-k="dir"]')).toHaveText([S.juros.chart.up, S.juros.chart.down, S.juros.chart.up, S.juros.chart.down]);
      const zeros = await svg.locator("line.k-baseline").evaluateAll((ls) => ls.map((l) => +l.getAttribute("x1")));
      expect(zeros).toEqual([0, 0]);
      const dir = await svg.evaluate((s) => [...s.querySelectorAll('text[data-k="dir"]')].map((t) => {
        const b = t.getBBox(); return { x: b.x, y0: b.y, y1: b.y + b.height, fs: parseFloat(getComputedStyle(t).fontSize) };
      }));
      const zy = await svg.locator("line.k-baseline").evaluateAll((ls) => ls.map((l) => +l.getAttribute("y1")));
      for (const [j, d] of dir.entries()) {
        expect(d.fs).toBe(12);
        const z = zy[Math.floor(j / 2)];
        if (j % 2 === 0) expect(d.y1).toBeLessThanOrEqual(z); else expect(d.y0).toBeGreaterThanOrEqual(z);
      }
      // Readout: the latest month by default, both series.
      const ro = page.locator('#juros [data-readout-for="lags"]');
      await expect(ro.locator(".k-ro-when")).toHaveText(monthText(S, A.last_month));
      await expect(ro.locator(".k-ro-item")).toHaveCount(2);
      // Caption with the unit linked to the glossary; the unemployment sentence right after it, at note size.
      await expect(page.locator('#juros figcaption.k-caption a.k-term[href="#glossario-ponto"]')).toHaveCount(1);
      const note = page.locator("#juros figcaption.k-caption + p.k-note[data-unemployment]");
      await expect(note).toHaveCount(1);
      expect(await note.evaluate((e) => parseFloat(getComputedStyle(e).fontSize))).toBe(14);
      // Table: one row per month of the window, the changes that cross the rule muted.
      await openDetail(page, "juros", "tabela");
      const table = page.locator('#juros [data-table-for="lags"] table');
      await expect(table).toBeVisible();
      const n = index(A.last_month) - index(A.first_month) + 1;
      await expect(table.locator("tbody tr")).toHaveCount(n);
      const outN = index(history.excluded_last) - index(history.excluded_first) + 1;
      await expect(table.locator("tbody tr.k-muted")).toHaveCount(outN);
      expect(n - outN).toBe(A.n_months);
      expect(problems).toEqual([]);
    });

    test("each line in its own colour and form, on a light time chart", async ({ page }) => {
      await openScreen(page, p, "juros");
      await expectDrawn(page, "lags");
      const svg = page.locator('#juros [data-chart="lags"] svg');
      await expect(svg).toHaveClass(/\bk-time\b/);
      const look = await svg.evaluate((sv) => {
        const cs = (e) => getComputedStyle(e);
        const of = (e) => ({ stroke: cs(e).stroke, dash: cs(e).strokeDasharray, width: parseFloat(cs(e).strokeWidth),
          opacity: parseFloat(cs(e).strokeOpacity), fill: cs(e).fill });
        const one = (q) => of(sv.querySelector(q));
        return { selic: one('path[data-series="selic"]'), rate: one('path[data-series="rate"]'), out: one('path[data-series="out"]'),
          grid: one(".k-grid"), zeros: [...sv.querySelectorAll(".k-baseline")].map(of),
          keySelic: one('[data-k="key-selic"]'), keyRate: one('[data-k="key-rate"]'),
          nameSelic: one('[data-k="name-selic"]'), nameRate: one('[data-k="name-rate"]'),
          marks: [...sv.querySelectorAll("circle")].map((c) => c.getAttribute("class")) };
      });
      // The Selic in rust, solid and in steps; the rate red, solid and smooth, the thicker of the two.
      expect(look.selic.stroke).toBe(RGB.selic);
      expect(look.selic.dash).toBe("none");
      expect(await diagonals(svg, 'path[data-series="selic"]')).toBe(0);
      expect(look.rate.stroke).toBe(RGB.rate);
      expect(look.rate.dash).toBe("none");
      expect(look.rate.width).toBe(2);
      expect(look.selic.width).toBeLessThan(look.rate.width);
      expect(await diagonals(svg, 'path[data-series="rate"]')).toBeGreaterThan(10);
      // The months out of the calculation: secondary ink in dashes, no thicker than the Selic.
      expect(look.out.stroke).toBe(RGB.ink2);
      expect(look.out.dash).not.toBe("none");
      expect(look.out.width).toBeLessThanOrEqual(look.selic.width);
      // Grid almost invisible, both zero lines in the context tone.
      expect(look.grid.opacity).toBeLessThan(0.5);
      expect(look.zeros.map((z) => z.stroke)).toEqual([RGB.context, RGB.context]);
      // Strip names: the Selic's key is a small step in rust and its name rust; the rate's key a red stroke,
      // its name in ink (red text is too light).
      expect(look.keySelic.stroke).toBe(RGB.selic);
      expect(await diagonals(svg, '[data-k="key-selic"]')).toBe(0);
      expect(look.keyRate.stroke).toBe(RGB.rate);
      expect(look.nameSelic.fill).toBe(RGB.selic);
      expect(look.nameRate.fill).toBe(RGB.ink);
      // End and focus dots in the series colours.
      expect(look.marks.filter((c) => c === "k-mark-selic").length).toBeGreaterThanOrEqual(1);
      expect(look.marks.filter((c) => c === "k-mark-subject").length).toBeGreaterThanOrEqual(1);
      // Readout keys repeat the lines: a step for the Selic, a solid stroke for the rate (thicker: k-key-hi).
      const keys = await page.locator('#juros [data-readout-for="lags"] .k-ro-item .k-key')
        .evaluateAll((ks) => ks.map((k) => [...k.classList].filter((c) => c !== "k-key").join(" ")));
      expect(keys).toEqual(["k-key-step", "k-key-hi"]);
    });

    test("the readout follows the keyboard, a click and a tap", async ({ page, isMobile }) => {
      const problems = watch(page);
      await openScreen(page, p, "juros");
      await expectDrawn(page, "lags");
      const S = await strings(page);
      const facts = await (await page.request.get("/data/facts.json")).json();
      const history = await (await page.request.get("/data/history.json")).json();
      const A = facts.associations.selic.total;
      const svg = page.locator('#juros [data-chart="lags"] svg');
      const ro = page.locator('#juros [data-readout-for="lags"]');
      const when = ro.locator(".k-ro-when");
      await svg.focus();
      await page.keyboard.press("Home");
      await expect(when).toHaveText(monthText(S, A.first_month));
      await page.keyboard.press("ArrowRight");
      await expect(when).toHaveText(monthText(S, keyOf(index(A.first_month) + 1)));
      // The keyboard moves only the fixed line: no floating tip.
      await expect(page.locator(".k-tip")).toBeHidden();
      await page.keyboard.press("Escape");
      await expect(when).toHaveText(monthText(S, A.last_month));
      // The Selic row names its own month, LAG months before the month read.
      await expect(ro.locator(".k-ro-item").first()).toContainText(monthText(S, keyOf(index(A.last_month) - A.best_lag)));
      // A month out of the calculation says so with the shared words.
      const box = await page.locator('#juros path[data-series="out"]').boundingBox();
      const outText = S.juros.chart.ro_out.replace("{rule}", S.common.across_rule);
      if (isMobile) {
        await svg.blur();
        await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
      } else {
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      }
      await expect(ro.locator(".k-ro-item").nth(1)).toContainText(outText);
      // Its key turns to grey dashes, like the line.
      await expect(ro.locator(".k-ro-item").nth(1).locator(".k-key")).toHaveClass(/\bk-dash\b/);
      const shown = await when.textContent();
      const inside = [];
      for (let i = index(history.excluded_first); i <= index(history.excluded_last); i++) inside.push(monthText(S, keyOf(i)));
      expect(inside).toContain(shown);
      if (isMobile) {
        await expect(ro).toHaveClass(/k-ro-sticky/);
      } else {
        const b = await svg.boundingBox();
        await page.mouse.move(b.x + b.width * 0.35, b.y + b.height * 0.5);
        await expect(page.locator(".k-tip")).toBeVisible();
        await page.mouse.move(2, 2);
        await expect(page.locator(".k-tip")).toBeHidden();
      }
      expect(problems).toEqual([]);
    });

    test("fits the window: 836 px on desktop, title and chart together on the phone", async ({ page, isMobile }) => {
      await openScreen(page, p, "juros");
      await expectDrawn(page, "lags");
      await page.evaluate(() => document.getElementById("juros").scrollIntoView());
      const m = await page.evaluate(() => {
        const s = document.getElementById("juros");
        const bar = document.querySelector(".k-bar").getBoundingClientRect().bottom;
        const k = s.querySelector(".k-kicker").getBoundingClientRect();
        const t = s.querySelector("[data-title]").getBoundingClientRect();
        const c = s.querySelector('[data-chart="lags"] svg').getBoundingClientRect();
        const more = s.querySelector(".k-more").getBoundingClientRect();
        return { bar, vh: innerHeight, kickerToButtons: more.bottom - k.top, titleTop: t.top, chartBottom: c.bottom, chartH: c.height };
      });
      if (isMobile) {
        expect(m.titleTop).toBeGreaterThanOrEqual(m.bar - 1);
        expect(m.chartBottom).toBeLessThanOrEqual(m.vh + 1);
        expect(m.chartH).toBeLessThanOrEqual(0.6 * m.vh);
      } else {
        expect(m.kickerToButtons).toBeLessThanOrEqual(836);
      }
    });

    test("Como medimos draws the correlation by lag with the best lag in red", async ({ page }) => {
      const problems = watch(page);
      await openScreen(page, p, "juros");
      await openDetail(page, "juros", "medimos");
      await expectDrawn(page, "lagprofile");
      const facts = await (await page.request.get("/data/facts.json")).json();
      const lags = await (await page.request.get("/data/lags.json")).json();
      const chart = page.locator('#juros [data-chart="lagprofile"] svg');
      const bars = chart.locator("rect[data-lag]");
      await expect(bars).toHaveCount(lags.groups.selic.Total.profile.filter((d) => d.r != null).length);
      await expect(bars.and(page.locator('[fill="#C75530"]'))).toHaveCount(1);
      await expect(page.locator(`#juros [data-chart="lagprofile"] rect[data-lag="${facts.associations.selic.total.best_lag}"]`))
        .toHaveAttribute("fill", "#C75530");
      // Ticks on the left, zero included, all left of the first bar.
      const S = await strings(page);
      const y = await chart.evaluate((s) => {
        const first = Math.min(...[...s.querySelectorAll("rect[data-lag]")].map((r) => +r.getAttribute("x")));
        return [...s.querySelectorAll('text[data-k="tick-y"]')].map((t) => ({ text: t.textContent, right: t.getBBox().x + t.getBBox().width, first }));
      });
      expect(y.map((d) => d.text)).toContain(S.lang === "pt" ? "0,5" : "0.5");
      expect(y.map((d) => d.text)).toContain("0");
      for (const d of y) expect(d.right).toBeLessThan(d.first);
      expect(problems).toEqual([]);
    });

    test("the title and the texts follow the data and the text rules", async ({ page }) => {
      await openScreen(page, p, "juros");
      const facts = await (await page.request.get("/data/facts.json")).json();
      const A = facts.associations.selic.total;
      const U = facts.associations.unemployment.total;
      const S = await strings(page);
      const title = await page.locator("#juros [data-title]").innerText();
      if (["strong", "moderate"].includes(A.strength) && A.stable && A.lag_low !== A.lag_high) {
        expect(title).toContain(String(A.lag_low));
        expect(title).toContain(String(A.lag_high));
      }
      const support = await page.locator("#juros [data-support]").innerText();
      expect(support).toContain(A.first_month.slice(0, 4));
      expect(support).toContain(A.last_month.slice(0, 4));
      // Unemployment: with a sign that flips and neither window apart from the draw, no direction is a fact.
      const b = U.sensitivity?.before_pandemic, a = U.sensitivity?.after_pandemic;
      const told = ["strong", "moderate"];
      if (b && a && (b.r_at_main_lag > 0) !== (a.r_at_main_lag > 0) && !told.includes(b.strength) && !told.includes(a.strength)) {
        await expect(page.locator("#juros [data-unemployment]")).toHaveText(S.juros.unemployment.flip);
      }
      await expectDrawn(page, "lags");
      const text = await page.locator("#juros").evaluate((s) => s.textContent);
      expect(text).not.toMatch(/[\u2013\u2014\u00ad]/);
      expect(text).not.toMatch(/(^|\s)-\s/);
      expect(text).not.toContain("p.p.");
    });
  });
}
