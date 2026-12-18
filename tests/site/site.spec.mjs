// Every page loads without errors in both languages, every chart draws, the controls respond
// and the first load stays small. Screenshots go to test-results/ for review.
import { test, expect } from "@playwright/test";

const PAGES = [
  { lang: "pt", path: "/", htmlLang: "pt-BR", other: "/en/" },
  { lang: "en", path: "/en/", htmlLang: "en", other: "/" },
];
const CHARTS = ["long", "periods", "index", "lags", "contrib", "heatmap", "mix", "watchlist", "backtest", "state"];

function watch(page) {
  const problems = [];
  page.on("console", (m) => { if (m.type() === "error") problems.push(`console: ${m.text()}`); });
  page.on("pageerror", (e) => problems.push(`page error: ${e.message}`));
  page.on("requestfailed", (r) => problems.push(`failed: ${r.url()} ${r.failure()?.errorText}`));
  page.on("response", (r) => { if (r.status() >= 400) problems.push(`HTTP ${r.status()}: ${r.url()}`); });
  return problems;
}

async function scrollThrough(page) {
  const h = await page.evaluate(() => document.body.scrollHeight);
  for (let y = 0; y < h; y += 500) {
    await page.evaluate((yy) => window.scrollTo(0, yy), y);
    await page.waitForTimeout(60);
  }
}

for (const p of PAGES) {
  test.describe(`page ${p.lang}`, () => {
    test("loads without errors and draws every chart", async ({ page }, info) => {
      const problems = watch(page);
      await page.goto(p.path, { waitUntil: "networkidle" });
      await expect(page.locator("html")).toHaveAttribute("lang", p.htmlLang);
      await expect(page.locator("h1")).toHaveCount(1);
      await scrollThrough(page);
      for (const name of CHARTS) {
        const chart = page.locator(`[data-chart="${name}"]`);
        await expect(chart, name).not.toHaveAttribute("aria-busy", "true", { timeout: 15_000 });
        await expect(chart.locator("svg").first(), name).toBeVisible();
      }
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({ path: info.outputPath(`${p.lang}-${info.project.name}.png`), fullPage: true });
      expect(problems).toEqual([]);
    });

    test("first screen stays small", async ({ page }) => {
      await page.goto(p.path, { waitUntil: "networkidle" });
      const bytes = await page.evaluate(() => {
        const nav = performance.getEntriesByType("navigation")[0];
        const res = performance.getEntriesByType("resource");
        return (nav.transferSize || nav.encodedBodySize) + res.reduce((s, r) => s + (r.transferSize || r.encodedBodySize), 0);
      });
      expect(bytes).toBeLessThan(1.5 * 1024 * 1024);
    });

    test("map toggle, arrow keys and tooltip respond", async ({ page }) => {
      await page.goto(p.path, { waitUntil: "networkidle" });
      const first = page.locator(".tile").first();
      const before = await first.locator(".tile-val").textContent();
      await page.locator('[data-seg="map"] button[data-group="PF"]').click();
      await expect(page.locator('[data-seg="map"] button[data-group="PF"]')).toHaveAttribute("aria-pressed", "true");
      await expect.poll(async () => first.locator(".tile-val").textContent()).not.toBe(before);
      await first.focus();
      await expect(page.locator("#tip")).toBeVisible();
      const from = await page.evaluate(() => document.activeElement.dataset.uf);
      await page.keyboard.press("ArrowRight");
      const to = await page.evaluate(() => document.activeElement.dataset.uf);
      expect(to).not.toBe(from);
      expect(await page.locator('.tile[tabindex="0"]').count()).toBe(1);
      await page.keyboard.press("Escape");
      await expect(page.locator("#tip")).toBeHidden();
    });

    test("state picker redraws the state section", async ({ page }) => {
      await page.goto(`${p.path}#estado`, { waitUntil: "networkidle" });
      const title = page.locator("[data-uf-title]");
      const chart = page.locator('[data-chart="state"]');
      await chart.scrollIntoViewIfNeeded();
      await expect(chart).not.toHaveAttribute("aria-busy", "true", { timeout: 15_000 });
      const before = await title.textContent();
      await page.locator("[data-uf-select]").selectOption("BA");
      await expect.poll(async () => title.textContent()).not.toBe(before);
    });

    test("language link keeps the section", async ({ page }) => {
      await page.goto(`${p.path}#teste`, { waitUntil: "networkidle" });
      await expect(page.locator("[data-lang-switch]")).toHaveAttribute("href", `${p.other}#teste`);
    });

    test("moving average is off at first and redraws the curve when switched on", async ({ page }) => {
      await page.goto(p.path, { waitUntil: "networkidle" });
      const chart = page.locator('[data-chart="long"]');
      await expect(chart).not.toHaveAttribute("aria-busy", "true", { timeout: 15_000 });
      const box = page.locator('[data-ma="long"]');
      await expect(box).not.toBeChecked();
      const before = await chart.locator("path.series").first().getAttribute("d");
      await box.check();
      await expect.poll(async () => chart.locator("path.series").first().getAttribute("d")).not.toBe(before);
    });

    test("map title follows the client filter", async ({ page }) => {
      await page.goto(p.path, { waitUntil: "networkidle" });
      const support = page.locator("[data-map-support]");
      const before = await support.textContent();
      await page.locator('[data-seg="map"] button[data-group="PJ"]').click();
      await expect.poll(async () => support.textContent()).not.toBe(before);
    });

    test("a tap shows the tooltip on touch screens", async ({ page, isMobile }) => {
      test.skip(!isMobile, "touch only");
      await page.goto(`${p.path}#calor`, { waitUntil: "networkidle" });
      const chart = page.locator('[data-chart="heatmap"]');
      await chart.scrollIntoViewIfNeeded();
      await expect(chart).not.toHaveAttribute("aria-busy", "true", { timeout: 15_000 });
      const box = await chart.locator("svg rect[fill^='#']").nth(12).boundingBox();
      await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
      await expect(page.locator("#tip")).toBeVisible();
    });

    test("missing page answers 404 in the right language", async ({ page }) => {
      const res = await page.goto(`${p.path}nao-existe`);
      expect(res.status()).toBe(404);
      await expect(page.locator("html")).toHaveAttribute("lang", p.htmlLang);
    });
  });
}
