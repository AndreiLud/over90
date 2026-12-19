// Screen indice (chapter 3): small multiples in "vezes" (site/js/charts/index.js). Draws its panels and its table,
// with one mark of the new rule (the ruler's) and the 1x line and the client type's line labelled at their ends;
// each line in its site-wide colour and form (the type of the title red, the other types in secondary ink, the
// client type as a whole blue in long dashes or ink in dots, the 1x line a light solid reference) on a time chart's
// light grid, with readout keys in the same forms; the axis stays 0x to 5x for both client types; the title, support and table follow the client selector; the readout follows
// a hover, a tap and the arrow keys (up and down change panel); the smoothing switch sits on the readout row on
// a wide screen and redraws; no chart text overlaps another or leaves the chart; and the screen fits its window
// (kicker to detail buttons within 836 px at 1440x900; on a phone the title and the chart together, the chart at
// most 60% of the height, on a Pixel 7 and at 360x740), in both languages, on desktop and on the phone.
import { test, expect } from "@playwright/test";
import { PAGES, watch, openScreen, expectDrawn, openDetail } from "./helpers.mjs";

const FIT = 836;
// Series colours (styles/base.css: --red, --ink-2, --c-pf, --c-pj, --c-ref, --context; the same values as
// tests/site/brasil.spec.mjs) and the readout key form of each client type (SERIES_STYLE in lib.js).
const RGB = { red: "rgb(199, 85, 48)", muted: "rgb(87, 83, 75)", PF: "rgb(55, 111, 166)", PJ: "rgb(28, 27, 24)",
  ref: "rgb(143, 139, 132)", context: "rgb(207, 200, 186)" };
const KEY_FORM = { PF: "k-key-longdash", PJ: "k-key-dot" };
const readoutHead = (page) => page.locator('#indice [data-readout-for="index"] .k-ro-when');
const readoutLabel = (page) => page.locator('#indice [data-readout-for="index"] .k-ro-item').first().locator(".k-ro-label");
const leadTicks = (page) => page.locator('#indice [data-chart="index"] svg .idx-grid').first().locator("text.k-tick").allTextContents();

// Text boxes of the chart that overlap each other or leave the svg.
const textProblems = (page) => page.evaluate(() => {
  const svg = document.querySelector('#indice [data-chart="index"] svg');
  const sr = svg.getBoundingClientRect();
  const boxes = [...svg.querySelectorAll("text")].filter((t) => t.textContent.trim())
    .map((t) => ({ t: t.textContent.trim(), r: t.getBoundingClientRect() }));
  const out = [];
  for (const { t, r } of boxes) {
    if (r.left < sr.left - 0.5 || r.right > sr.right + 0.5 || r.top < sr.top - 0.5 || r.bottom > sr.bottom + 0.5) out.push(`cut: ${t}`);
  }
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i].r, b = boxes[j].r;
    if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) {
      out.push(`overlap: ${boxes[i].t} | ${boxes[j].t}`);
    }
  }
  return out;
});

// Colours and forms of the chart's lines as the browser paints them.
const looks = (page) => page.locator('#indice [data-chart="index"] svg').evaluate((sv) => {
  const cs = (e) => getComputedStyle(e);
  const of = (e) => ({ stroke: cs(e).stroke, dash: cs(e).strokeDasharray, width: parseFloat(cs(e).strokeWidth) });
  return {
    time: sv.classList.contains("k-time"),
    lead: of(sv.querySelector("path.idx-line-hi")),
    others: [...sv.querySelectorAll("path.idx-line:not(.idx-line-hi)")].map(of),
    all: [...sv.querySelectorAll("path.idx-all")].map(of),
    ref: [...sv.querySelectorAll("line.idx-ref")].map(of),
    base: of(sv.querySelector("line.k-baseline")),
    gridOpacity: parseFloat(cs(sv.querySelector("line.k-grid")).strokeOpacity),
    allName: cs(sv.querySelector("[data-k='label-all']")).fill,
  };
});
// Keys of the readout line: their form (k-key-<shape>, or "" for a solid stroke) and colour.
const keyForms = (page) => page.locator('#indice [data-readout-for="index"] .k-ro-item .k-key').evaluateAll((ks) =>
  ks.map((k) => ({ form: [...k.classList].filter((c) => c !== "k-key").join(" "), key: k.style.getPropertyValue("--key").trim() })));

// Where the labels at the end of the red panel's lines sit, against the lines they name.
const endLabels = (page) => page.evaluate(() => {
  const svg = document.querySelector('#indice [data-chart="index"] svg');
  const mid = (e) => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top + r.height / 2, right: r.right }; };
  const ref = svg.querySelector("[data-k='label-ref']"), all = svg.querySelector("[data-k='label-all']");
  const line = svg.querySelector(".idx-grid line.idx-ref").getBoundingClientRect();
  const lead = svg.querySelector("path.idx-line-hi").getBoundingClientRect();
  return { ref: ref && { ...mid(ref), text: ref.textContent }, all: all && { ...mid(all), text: all.textContent },
    refLineY: line.top, refLineRight: line.right, leadRight: lead.right };
});

for (const p of PAGES) {
  test.describe(`indice ${p.lang}`, () => {
    test("draws its panels, one mark of the new rule, the labels at the line ends and the table", async ({ page }) => {
      const problems = watch(page);
      await openScreen(page, p, "indice");
      await expectDrawn(page, "index");
      const svg = page.locator('#indice [data-chart="index"] svg');
      // One red type, the others muted, the client type as a whole in every panel.
      await expect(svg.locator(".idx-line-hi")).toHaveCount(1);
      const panels = await svg.locator(".idx-line").count();
      expect(panels).toBeGreaterThan(2);
      await expect(svg.locator(".idx-all")).toHaveCount(panels);
      // The new rule only in the period ruler: no hatch inside the panels.
      await expect(svg.locator(".k-ruler")).toHaveCount(1);
      await expect(svg.locator(".k-hatch")).toHaveCount(1);
      await expect(svg.locator(".idx-hatch")).toHaveCount(0);
      await expect(svg.locator("[data-k='end-lead']")).toBeVisible();
      // No key above the chart: the 1x line and the client type's line are named at their right ends, right of
      // the plot.
      await expect(page.locator("#indice .idx-key")).toHaveCount(0);
      const lab = await endLabels(page);
      expect(lab.ref.text).toMatch(/^1x: /);
      expect(lab.all.text.length).toBeGreaterThan(0);
      expect(lab.ref.x).toBeGreaterThan(lab.refLineRight);
      expect(lab.all.x).toBeGreaterThan(lab.leadRight);
      expect(Math.abs(lab.ref.y - lab.refLineY)).toBeLessThan(24);
      await expect(page.locator('#indice [data-readout-for="index"]')).not.toBeEmpty();
      await openDetail(page, "indice", "tabela");
      const rows = page.locator('#indice [data-table-for="index"] tbody tr');
      await expect(rows).toHaveCount(panels + 1);
      // The table headers carry no soft hyphens (the shared scroll cue handles a wide table).
      const heads = await page.locator('#indice [data-table-for="index"] thead th').allTextContents();
      expect(heads.join(" ")).not.toContain("\u00AD");
      expect(await textProblems(page)).toEqual([]);
      expect(problems).toEqual([]);
    });

    test("each line in its site-wide colour and form, on a light grid; the readout keys repeat the forms", async ({ page }) => {
      const problems = watch(page);
      await openScreen(page, p, "indice");
      await expectDrawn(page, "index");
      const dashes = {};
      for (const client of ["PF", "PJ"]) {
        if (client === "PJ") {
          await page.locator('#indice [data-seg="index-client"] button[data-client="PJ"]').click();
          await expect(page.locator('#indice [data-chart="index"] svg')).toHaveAttribute("data-client", "PJ");
        }
        const l = await looks(page);
        // A time chart: the grid almost invisible, the zero line in the context tone.
        expect(l.time).toBe(true);
        expect(l.gridOpacity).toBeLessThan(0.5);
        expect(l.base.stroke).toBe(RGB.context);
        // The type of the title red, solid and the thickest line; the other types solid in secondary ink.
        expect(l.lead.stroke).toBe(RGB.red);
        expect(l.lead.dash).toBe("none");
        expect(l.others.length).toBeGreaterThan(2);
        for (const o of l.others) {
          expect(o.stroke).toBe(RGB.muted);
          expect(o.dash).toBe("none");
          expect(o.width).toBeLessThan(l.lead.width);
        }
        // The client type as a whole in every panel, in its site-wide colour and form, its name in the same colour.
        expect(l.all.length).toBe(l.others.length + 1);
        for (const a of l.all) {
          expect(a.stroke, client).toBe(RGB[client]);
          expect(a.dash, client).not.toBe("none");
          expect(a.dash).toBe(l.all[0].dash);
        }
        expect(l.allName, client).toBe(RGB[client]);
        dashes[client] = l.all[0].dash;
        // The 1x line, a reference level: light, solid and thinner than every series (no dash or dot of its own).
        expect(l.ref.length).toBe(l.all.length);
        const thinnest = Math.min(l.lead.width, ...l.others.map((o) => o.width), ...l.all.map((a) => a.width));
        for (const r of l.ref) {
          expect(r.stroke).toBe(RGB.ref);
          expect(r.dash).toBe("none");
          expect(r.width).toBeLessThan(thinnest);
        }
        // The readout: the red type with a solid key, thicker (k-key-hi), the client type with its line's form.
        expect(await keyForms(page)).toEqual([{ form: "k-key-hi", key: "var(--c-subject)" },
          { form: KEY_FORM[client], key: `var(--c-${client.toLowerCase()})` }]);
      }
      expect(dashes.PF).not.toBe(dashes.PJ);
      expect(problems).toEqual([]);
    });

    test("the axis stays 0x to 5x and title, support and table follow the client selector", async ({ page }) => {
      const problems = watch(page);
      await openScreen(page, p, "indice");
      await expectDrawn(page, "index");
      const title = page.locator("#indice [data-title]");
      const support = page.locator("#indice [data-support]");
      const first = { title: await title.textContent(), support: await support.textContent() };
      const ticks = await leadTicks(page);
      expect(ticks[0]).toBe("0x");
      expect(ticks.at(-1)).toBe("5x");
      // The caption names the same axis.
      await expect(page.locator("#indice .k-caption")).toContainText("5x");
      await openDetail(page, "indice", "tabela");
      const cap = page.locator('#indice [data-table-cap="index"]');
      const firstCap = await cap.textContent();
      await page.locator('#indice [data-seg="index-client"] button[data-client="PJ"]').click();
      await expect(page.locator('#indice [data-chart="index"] svg')).toHaveAttribute("data-client", "PJ");
      await expect(title).not.toHaveText(first.title);
      await expect(support).not.toHaveText(first.support);
      await expect(cap).not.toHaveText(firstCap);
      // Businesses keep the individuals' axis: the top tick is still 5x, in the red panel and the small ones.
      expect(await leadTicks(page)).toEqual(ticks);
      const smallTops = await page.locator('#indice [data-chart="index"] svg .idx-grid').evaluateAll((gs) =>
        gs.slice(1).map((g) => [...g.querySelectorAll("text.k-tick")].at(-1)?.textContent));
      expect(new Set(smallTops)).toEqual(new Set(["5x"]));
      expect(await textProblems(page)).toEqual([]);
      // Back to the first client: the same texts as the page wrote.
      await page.locator('#indice [data-seg="index-client"] button[data-client="PF"]').click();
      await expect(title).toHaveText(first.title);
      await expect(support).toHaveText(first.support);
      await expect(cap).toHaveText(firstCap);
      expect(problems).toEqual([]);
    });

    test("readout follows the mouse, the arrow keys and Escape", async ({ page, isMobile }) => {
      test.skip(isMobile, "mouse and keyboard");
      const problems = watch(page);
      await openScreen(page, p, "indice");
      await expectDrawn(page, "index");
      const head0 = await readoutHead(page).textContent();
      const label0 = await readoutLabel(page).textContent();
      const svg = page.locator('#indice [data-chart="index"] svg');
      const box = await svg.boundingBox();
      // A click on a small panel, early in the series: another month and another type.
      await page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.9);
      await expect(readoutHead(page)).not.toHaveText(head0);
      await expect(readoutLabel(page)).not.toHaveText(label0);
      // A type without emphasis: a solid key in secondary ink; the client type keeps its form.
      expect(await keyForms(page)).toEqual([{ form: "", key: "var(--ink-2)" }, { form: KEY_FORM.PF, key: "var(--c-pf)" }]);
      // Keyboard: up and down walk the panels in reading order (the red one first), left moves a month,
      // Escape goes back to the latest month of the red panel.
      await svg.focus();
      for (let k = 0; k < 8; k++) await page.keyboard.press("ArrowUp");
      await expect(readoutLabel(page)).toHaveText(label0);
      const head1 = await readoutHead(page).textContent();
      await page.keyboard.press("ArrowLeft");
      await expect(readoutHead(page)).not.toHaveText(head1);
      await page.keyboard.press("ArrowDown");
      await expect(readoutLabel(page)).not.toHaveText(label0);
      await page.keyboard.press("Escape");
      await expect(readoutHead(page)).toHaveText(head0);
      await expect(readoutLabel(page)).toHaveText(label0);
      expect(problems).toEqual([]);
    });

    test("readout follows a tap", async ({ page, isMobile }) => {
      test.skip(!isMobile, "touch only");
      const problems = watch(page);
      await openScreen(page, p, "indice");
      await expectDrawn(page, "index");
      const chart = page.locator('#indice [data-chart="index"]');
      await chart.evaluate((e) => e.scrollIntoView({ block: "end" }));
      const head0 = await readoutHead(page).textContent();
      const label0 = await readoutLabel(page).textContent();
      const box = await chart.locator("svg").boundingBox();
      await page.touchscreen.tap(box.x + box.width * 0.3, box.y + box.height * 0.9);
      await expect(readoutHead(page)).not.toHaveText(head0);
      await expect(readoutLabel(page)).not.toHaveText(label0);
      expect(await keyForms(page)).toEqual([{ form: "", key: "var(--ink-2)" }, { form: KEY_FORM.PF, key: "var(--c-pf)" }]);
      expect(problems).toEqual([]);
    });

    test("smoothing switch redraws the lines; on a wide screen it sits on the readout row", async ({ page, isMobile }) => {
      const problems = watch(page);
      await openScreen(page, p, "indice");
      await expectDrawn(page, "index");
      const svg = page.locator('#indice [data-chart="index"] svg');
      const sw = page.locator('#indice [data-ma="index"]');
      const label = page.locator("#indice .k-controls-below .check");
      // The switch sits under the chart, the client selector above it.
      const [chartBox, swBox, segBox] = await Promise.all([page.locator('#indice [data-chart="index"]').boundingBox(),
        label.boundingBox(), page.locator('#indice [data-seg="index-client"]').boundingBox()]);
      expect(swBox.y).toBeGreaterThan(chartBox.y + chartBox.height - 1);
      expect(segBox.y + segBox.height).toBeLessThan(chartBox.y + 1);
      if (!isMobile) {
        // Wide screen: on the readout's first line, at its right end, clear of the month and the hint.
        const head = await page.locator('#indice [data-readout-for="index"] .k-ro-head').evaluate((e) => {
          const spans = [...e.children].map((c) => c.getBoundingClientRect());
          return { top: e.getBoundingClientRect().top, bottom: e.getBoundingClientRect().top + 24, right: Math.max(...spans.map((r) => r.right)) };
        });
        const text = await page.locator("#indice .k-controls-below .check span").boundingBox();
        expect(text.y).toBeLessThan(head.bottom);
        expect(text.y + text.height).toBeGreaterThan(head.top);
        expect(text.x).toBeGreaterThan(head.right);
        expect(swBox.x + swBox.width).toBeLessThanOrEqual(chartBox.x + chartBox.width + 1);
      }
      await sw.check();
      await expect(svg).toHaveAttribute("data-smooth", "1");
      await expect(page.locator('#indice [data-chart="index"] svg .idx-raw').first()).toBeAttached();
      expect(await textProblems(page)).toEqual([]);
      await sw.uncheck();
      await expect(svg).toHaveAttribute("data-smooth", "0");
      expect(problems).toEqual([]);
    });

    test("fits its window", async ({ page, isMobile }) => {
      const sizes = isMobile ? [null, { width: 360, height: 740 }] : [null];
      for (const size of sizes) {
        if (size) await page.setViewportSize(size);
        await openScreen(page, p, "indice");
        await expectDrawn(page, "index");
        await page.waitForTimeout(300);
        const m = await page.evaluate(() => {
          const s = document.getElementById("indice");
          const R = (sel) => s.querySelector(sel).getBoundingClientRect();
          const bar = document.querySelector(".k-bar").getBoundingClientRect().bottom;
          const chart = R('[data-chart="index"]');
          return { k2b: R(".k-more").bottom - R(".k-kicker").top, t2c: chart.bottom - R("[data-title]").top,
            chartH: chart.height, vh: innerHeight, room: innerHeight - bar };
        });
        if (isMobile) {
          expect(m.chartH, `chart height at ${m.vh} px`).toBeLessThanOrEqual(0.6 * m.vh);
          expect(m.t2c, `title top to chart bottom at ${m.vh} px`).toBeLessThanOrEqual(m.room);
        } else {
          expect(m.k2b, "kicker to detail buttons").toBeLessThanOrEqual(FIT);
        }
      }
    });
  });
}
