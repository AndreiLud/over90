// Screen modalidades (chapter 4): what each type of credit added to the 12-month change, with the selector
// of client type, the readout, and the detail "Ver de onde vem a alta" (#mistura, the waterfall).
import { test, expect } from "@playwright/test";
import { PAGES, watch, openScreen, expectDrawn, openDetail } from "./helpers.mjs";

const MINUS = "−";

// Pairs of chart texts whose boxes overlap, and texts that stick out of their chart.
const overlaps = (page, chart) => page.evaluate((name) => {
  const svg = document.querySelector(`[data-chart="${name}"] svg`);
  const sr = svg.getBoundingClientRect();
  const rs = [...svg.querySelectorAll("text")].filter((t) => t.textContent.trim()).map((t) => ({ t: t.textContent, r: t.getBoundingClientRect() }));
  const bad = rs.filter((a) => a.r.left < sr.left - 0.5 || a.r.right > sr.right + 0.5).map((a) => `out: ${a.t}`);
  for (let i = 0; i < rs.length; i++) for (let j = i + 1; j < rs.length; j++) {
    const a = rs[i].r, b = rs[j].r;
    if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) bad.push(`${rs[i].t} / ${rs[j].t}`);
  }
  return bad;
}, chart);

const variants = (page) => page.evaluate(() => JSON.parse(document.querySelector("#modalidades script[data-mod-variants]").textContent));
const strings = (page) => page.evaluate(() => JSON.parse(document.getElementById("strings").textContent).modalidades);

// The value labels of the bars, in order (the total first), as numbers: "+0,3" → 0.3, "−0,1" → −0.1, and a
// worded label ("menos de 0,1", "less than 0.1", "tirou menos de 0,1") → 0, as the rounding shows it.
const barValues = (page, chart) => page.evaluate((name) => [...document.querySelectorAll(`[data-chart="${name}"] svg text[data-k="value"]`)]
  .map((t) => {
    const s = t.textContent.trim();
    const n = /^[+\u2212]?\d/.test(s) ? Number(s.replace("\u2212", "-").replace(",", ".")) : 0;
    return { text: s, value: n, hi: t.classList.contains("k-value"), worded: !/^[+\u2212]?\d/.test(s) };
  }), chart);

// Red bars only for the types the title names, and only when their rounded value is larger than every grey one.
async function expectRedAboveGrey(page) {
  const vals = await barValues(page, "contrib");
  const [total, ...bars] = vals;
  const sign = total.value < 0 ? -1 : 1;
  const hi = bars.filter((b) => b.hi).map((b) => b.value * sign), lo = bars.filter((b) => !b.hi).map((b) => b.value * sign);
  if (hi.length && lo.length) expect(Math.min(...hi), JSON.stringify(vals)).toBeGreaterThan(Math.max(...lo));
  // A bar whose value is worded (it rounds to 0,0) is a hairline.
  const tiny = page.locator('[data-chart="contrib"] svg path[data-tiny="1"]');
  await expect(tiny).toHaveCount(bars.filter((b) => b.worded).length);
  for (const box of await tiny.evaluateAll((ps) => ps.map((q) => q.getBoundingClientRect().height))) expect(box).toBeLessThanOrEqual(3);
}

for (const p of PAGES) {
  test.describe(`modalidades ${p.lang}`, () => {
    test("draws the bars, total on top, and the title follows the selector", async ({ page }) => {
      const problems = watch(page);
      await openScreen(page, p, "modalidades");
      await expectDrawn(page, "contrib");
      const V = await variants(page);
      const title = page.locator("#modalidades [data-title]");
      const support = page.locator("#modalidades [data-support]");
      await expect(title).toHaveText(V.PF.title);
      // Six rows: the total and the five groups, with one ink total bar and red bars for the types the title names.
      const svg = page.locator('[data-chart="contrib"] svg');
      await expect(svg).toHaveAttribute("data-client", "PF");
      await expect(svg.locator("path.mod-bar-total")).toHaveCount(1);
      await expect(svg.locator("path.mod-bar-hi")).toHaveCount(V.PF.lead.length);
      await expect(svg.locator('text[data-k="name"]').first()).toContainText(V.PF.client);
      expect(await overlaps(page, "contrib")).toEqual([]);
      await expectRedAboveGrey(page);
      // One caption says what a bar is, what red means and that the values are rounded; no separate legend.
      const caption = page.locator("#modalidades > .k-figure > .k-caption");
      await expect(caption).toHaveText(V.PF.caption);
      await expect(page.locator("#modalidades [data-mod-legend]")).toHaveCount(0);
      // The support links its "ponto" to the glossary of the method screen.
      await expect(support.locator('a.k-term[href="#glossario-ponto"]')).toHaveCount(1);
      await expect(page.locator("#glossario-ponto")).toHaveCount(1);
      // The readout starts on the total.
      const ro = page.locator('[data-readout-for="contrib"]');
      await expect(ro.locator(".k-ro-when")).toContainText(V.PF.client);
      // Businesses: title, support and sentence change; the chart redraws.
      await page.locator('[data-seg="contrib-client"] button[data-client="PJ"]').click();
      await expect(title).toHaveText(V.PJ.title);
      await expect(support).toHaveText(V.PJ.support);
      await expect(page.locator("#modalidades > .k-figure > .k-note[data-note=\"contrib\"]")).toHaveText(V.PJ.sentence);
      await expect(svg).toHaveAttribute("data-client", "PJ");
      await expect(ro.locator(".k-ro-when")).toContainText(V.PJ.client);
      await expect(caption).toHaveText(V.PJ.caption);
      await expect(support.locator('a.k-term[href="#glossario-ponto"]')).toHaveCount(1);
      expect(await overlaps(page, "contrib")).toEqual([]);
      await expectRedAboveGrey(page);
      expect(problems).toEqual([]);
    });

    test("the total reading says it sums the bars before rounding, with no blank paper under it", async ({ page }) => {
      const problems = watch(page);
      const T = await (openScreen(page, p, "modalidades").then(() => strings(page)));
      await expectDrawn(page, "contrib");
      const ro = page.locator('[data-readout-for="contrib"]');
      await expect(ro.locator(".k-ro-foot")).toHaveText(T.ro.total_foot);
      // The reserved height is that of the reading it shows (the default one), within a pixel or two.
      const gap = await ro.evaluate((box) => {
        const kids = [...box.children];
        const r = box.getBoundingClientRect();
        const cs = getComputedStyle(box);
        const bottom = Math.max(...kids.map((k) => k.getBoundingClientRect().bottom + parseFloat(getComputedStyle(k).marginBottom)));
        return r.bottom - parseFloat(cs.paddingBottom) - parseFloat(cs.borderBottomWidth) - bottom;
      });
      expect(gap).toBeLessThanOrEqual(2);
      expect(problems).toEqual([]);
    });

    test("on the phone the client selector spans the column", async ({ page, isMobile }) => {
      test.skip(!isMobile, "phone layout");
      await openScreen(page, p, "modalidades");
      await expectDrawn(page, "contrib");
      const seg = await page.locator('[data-seg="contrib-client"]').boundingBox();
      const chart = await page.locator('[data-chart="contrib"]').boundingBox();
      expect(seg.width).toBeGreaterThanOrEqual(Math.min(chart.width, 416) - 1);
      // Every option keeps its label on one line, here and in the detail's selector.
      await openDetail(page, "modalidades", "mistura");
      for (const b of await page.locator('[data-seg="contrib-client"] button, [data-seg="mix-client"] button').all()) {
        const lines = await b.evaluate((n) => { const r = document.createRange(); r.selectNodeContents(n);
          return new Set([...r.getClientRects()].map((q) => Math.round(q.top))).size; });
        expect(lines, await b.textContent()).toBe(1);
      }
    });

    test("the readout follows a tap, the mouse and the arrow keys", async ({ page, isMobile }) => {
      const problems = watch(page);
      await openScreen(page, p, "modalidades");
      await expectDrawn(page, "contrib");
      const svg = page.locator('[data-chart="contrib"] svg');
      const ro = page.locator('[data-readout-for="contrib"]');
      const name = svg.locator('text[data-k="name"]').nth(3);
      const label = await name.textContent();
      const nb = await name.boundingBox();
      const sb = await svg.boundingBox();
      const x = sb.x + sb.width * 0.6, y = nb.y + nb.height / 2 + (isMobile ? 24 : 0);
      if (isMobile) await page.touchscreen.tap(x, y);
      else await page.mouse.click(x, y);
      await expect(ro.locator(".k-ro-when")).toHaveText(label);
      await expect(svg.locator(".mod-band.is-on")).toHaveCount(1);
      // The reading of a type of credit: what it added, its share and its own rate change.
      await expect(ro.locator(".k-ro-item")).toHaveCount(3);
      await expect(ro.locator(".k-ro-foot")).not.toBeEmpty();
      if (!isMobile) {
        await svg.focus();
        await page.keyboard.press("ArrowUp");
        const after = await svg.locator('text[data-k="name"]').nth(2).textContent();
        await expect(ro.locator(".k-ro-when")).toHaveText(after);
        await page.keyboard.press("End");
        await expect(ro.locator(".k-ro-when")).toContainText((await svg.locator('text[data-k="name"]').first().textContent()));
      }
      expect(problems).toEqual([]);
    });

    test("draws the waterfall when its detail opens, with a visible minus", async ({ page }) => {
      const problems = watch(page);
      await openScreen(page, p, "modalidades");
      await expectDrawn(page, "contrib");
      await expect(page.locator('[data-chart="mix"]')).toBeHidden();
      await openDetail(page, "modalidades", "mistura");
      await expectDrawn(page, "mix");
      const V = (await variants(page)).mix;
      const svg = page.locator('[data-chart="mix"] svg');
      await expect(svg.locator("path.mod-bar-hi")).toHaveCount(1);
      await expect(svg.locator("path.mod-bar-lo")).toHaveCount(2);
      await expect(page.locator("#mistura [data-mix-title]")).toHaveText(V.Total.title);
      // The part of the make-up keeps its minus sign (U+2212) and stays inside the chart.
      const values = await svg.locator('text[data-k="value"]').allTextContents();
      expect(values.some((v) => v.startsWith(MINUS))).toBe(true);
      expect(values.join(" ")).not.toContain("-");
      expect(await overlaps(page, "mix")).toEqual([]);
      for (const g of ["PF", "PJ"]) {
        await page.locator(`[data-seg="mix-client"] button[data-client="${g}"]`).click();
        await expect(page.locator("#mistura [data-mix-support]")).toHaveText(V[g].support);
        await expect(svg).toHaveAttribute("data-view", g);
        expect(await overlaps(page, "mix")).toEqual([]);
      }
      // The caption links "grupo de crédito" to the glossary and says the parts are rounded; the reading of the
      // total says the sum is taken before rounding.
      const T = await strings(page);
      await expect(page.locator('#mistura .k-caption a.k-term[href="#glossario-grupo"]')).toHaveCount(1);
      await expect(page.locator("#mistura .k-caption")).toContainText(T.rounding.split("{v}")[0]);
      await expect(page.locator('[data-readout-for="mix"] .k-ro-foot')).toContainText(T.mistura.total_foot.split("{change}")[0]);
      expect(problems).toEqual([]);
    });

    test("a link to #mistura opens the detail", async ({ page }) => {
      await page.goto(`${p.path}#mistura`, { waitUntil: "networkidle" });
      await expect(page.locator("#modalidades-mistura-btn")).toHaveAttribute("aria-expanded", "true");
      await expectDrawn(page, "mix");
    });

    test("how to read explains each type of credit, and the tables show", async ({ page }) => {
      const problems = watch(page);
      await openScreen(page, p, "modalidades");
      await openDetail(page, "modalidades", "ler");
      const V = await variants(page);
      for (const c of ["PF", "PJ"]) {
        for (const help of Object.values(V[c].help)) await expect(page.locator("#modalidades-ler dd", { hasText: help }).first()).toBeVisible();
      }
      await openDetail(page, "modalidades", "tabela");
      // The total and the groups of each client type.
      const n = 2 + Object.keys(V.PF.help).length + Object.keys(V.PJ.help).length;
      await expect(page.locator("#modalidades-tabela tbody tr")).toHaveCount(n);
      await expect(page.locator("#modalidades-tabela tbody tr.mod-row-total")).toHaveCount(2);
      expect(problems).toEqual([]);
    });
  });
}

test.describe("modalidades without JavaScript", () => {
  test.use({ javaScriptEnabled: false });
  test("the texts and the tables are there", async ({ page }) => {
    await page.goto("/#modalidades");
    await expect(page.locator("#modalidades [data-title]")).not.toBeEmpty();
    await expect(page.locator("#modalidades-tabela tbody tr.mod-row-total").first()).toBeVisible();
    await expect(page.locator("#modalidades-tabela tbody tr.mod-row-total")).toHaveCount(2);
    await expect(page.locator("#mistura tbody tr")).toHaveCount(3);
    await expect(page.locator("#mistura tbody tr").first()).toBeVisible();
  });
});
