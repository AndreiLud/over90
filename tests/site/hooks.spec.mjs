// Hooks between screens, in both languages, on desktop and phone: a state picked on the map of chapter 5
// (estados) opens in chapter 6 (estado), by the hash "#estado?uf=XX" and the event "over90:state"; a state
// picked in chapter 6 keeps the hash, so the language link and a reload open the same state.
import { test, expect } from "@playwright/test";
import { PAGES, watch, openScreen } from "./helpers.mjs";

const stateSvg = (page) => page.locator('#estado [data-chart="state"] svg');
const kickerGap = (page, id) => page.evaluate((i) => document.querySelector(`#${i} .k-kicker`).getBoundingClientRect().top
  - document.querySelector(".k-bar").getBoundingClientRect().bottom, id);

for (const p of PAGES) {
  test.describe(`map and state ${p.lang}`, () => {
    test("a state picked on the map opens in chapter 6, and the other language keeps it", async ({ page, isMobile }) => {
      const problems = watch(page);
      await openScreen(page, p, "estados");
      await expect(page.locator('[data-chart="map"]')).toHaveAttribute("data-ready", "1", { timeout: 15_000 });
      const tile = page.locator('#estados .tile[data-uf="BA"]');
      await tile.scrollIntoViewIfNeeded();
      if (isMobile) await tile.tap(); else await tile.click();
      await expect(page).toHaveURL(/#estado\?uf=BA$/);
      await expect(stateSvg(page)).toHaveAttribute("data-uf", "BA", { timeout: 15_000 });
      await expect(page.locator("#estado [data-uf-select]")).toHaveValue("BA");
      await expect.poll(() => kickerGap(page, "estado"), { timeout: 5_000 }).toBeLessThanOrEqual(32);
      expect(await kickerGap(page, "estado")).toBeGreaterThanOrEqual(8);

      // Another state in the list of chapter 6: the address and the language link follow it.
      await page.locator("#estado [data-uf-select]").selectOption("PE");
      await expect(stateSvg(page)).toHaveAttribute("data-uf", "PE");
      expect(await page.evaluate(() => location.hash)).toBe("#estado?uf=PE");
      const link = page.locator("[data-lang-switch]");
      const box = await link.boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);   // hover refreshes the link
      await expect(link).toHaveAttribute("href", `${p.other}#estado?uf=PE`);

      // The other language opens on the same state, with the chapter under the top bar.
      await page.goto(`${p.other}#estado?uf=PE`, { waitUntil: "networkidle" });
      await expect(stateSvg(page)).toHaveAttribute("data-uf", "PE", { timeout: 15_000 });
      await expect(page.locator("#estado [data-uf-select]")).toHaveValue("PE");
      const g = await kickerGap(page, "estado");
      expect(g).toBeGreaterThanOrEqual(8);
      expect(g).toBeLessThanOrEqual(32);
      expect(problems).toEqual([]);
    });

    test("the map's event alone also picks the state", async ({ page }) => {
      const problems = watch(page);
      await openScreen(page, p, "estado");
      await expect(stateSvg(page)).toHaveAttribute("data-uf", /^[A-Z]{2}$/, { timeout: 15_000 });
      await page.evaluate(() => document.dispatchEvent(new CustomEvent("over90:state", { detail: { uf: "AM", from: "estados" } })));
      await expect(stateSvg(page)).toHaveAttribute("data-uf", "AM");
      expect(problems).toEqual([]);
    });
  });
}
