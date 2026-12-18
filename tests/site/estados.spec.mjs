// Screen estados (chapter 5): the map of the states in squares, with "calor" (one small map per credit
// group) as the detail "Ver por tipo de crédito".
import { test, expect } from "@playwright/test";
import { PAGES, watch, openScreen, openDetail } from "./helpers.mjs";

async function mapReady(page, p) {
  await openScreen(page, p, "estados");
  await expect(page.locator('[data-chart="map"]')).toHaveAttribute("data-ready", "1", { timeout: 15_000 });
}
const variants = (page) => page.evaluate(() => JSON.parse(document.querySelector("[data-estados-data]").textContent));
const tip = (page) => page.locator('.k-tip[data-tip-for="estados"]');
const readout = (page) => page.locator('#estados [data-readout-for="map"]');
const stateName = (page, uf) => page.evaluate((u) => document.querySelector(`#estados .tile[data-uf="${u}"]`)
  .getAttribute("aria-label").split(":")[0], uf);

// Puts the kicker 16 px under the top bar, as a jump to the chapter does, and measures the screen.
async function atKicker(page) {
  await page.evaluate(() => {
    const k = document.querySelector("#estados .k-kicker").getBoundingClientRect().top;
    const bar = document.querySelector(".k-bar").getBoundingClientRect().bottom;
    scrollBy(0, k - bar - 16);
  });
  await page.waitForTimeout(150);
  return page.evaluate(() => {
    const r = (s) => document.querySelector(s).getBoundingClientRect();
    return { bar: r(".k-bar").bottom, kicker: r("#estados .k-kicker").top, title: r("#estados [data-title]").top,
      map: r("#estados .map"), buttons: r("#estados .k-more").bottom, vh: innerHeight };
  });
}

async function detailReady(page) {
  const chart = page.locator('[data-chart="heatmap"]');
  await chart.scrollIntoViewIfNeeded();
  await expect(chart).not.toHaveAttribute("aria-busy", "true", { timeout: 15_000 });
  await expect(chart.locator(".gm-map").first()).toBeVisible();
}

for (const p of PAGES) {
  test.describe(`estados ${p.lang}`, () => {
    test("the toggle recolours the map; the mouse and the arrow keys write the state beside it, with no tip", async ({ page, isMobile }) => {
      test.skip(isMobile, "desktop only");
      const problems = watch(page);
      await mapReady(page, p);
      // Brasil by default.
      await expect(readout(page).locator(".k-ro-when")).toHaveText(p.lang === "pt" ? "Brasil" : "Brazil");
      const first = page.locator("#estados .tile").first();
      const before = await first.locator(".tile-val").textContent();
      await page.locator('[data-seg="map"] button[data-group="PF"]').click();
      await expect(page.locator('[data-seg="map"] button[data-group="PF"]')).toHaveAttribute("aria-pressed", "true");
      await expect.poll(async () => first.locator(".tile-val").textContent()).not.toBe(before);
      await expect(readout(page).locator(".k-ro-period")).toHaveText(await page.locator('[data-seg="map"] button[data-group="PF"]').textContent());
      // Mouse: the state under it, then Brasil again when the mouse leaves the map.
      const to = page.locator('#estados .tile[data-uf="TO"]');
      const b = await to.boundingBox();
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
      await expect(readout(page).locator(".k-ro-when")).toHaveText("Tocantins");
      await expect(readout(page)).toContainText(/%.*%/s);
      await expect(tip(page)).toBeHidden();
      await page.mouse.move(5, 5);
      await expect(readout(page).locator(".k-ro-when")).toHaveText(p.lang === "pt" ? "Brasil" : "Brazil");
      // Keyboard: one tab stop, arrows move and the readout follows; Escape brings Brasil back.
      await first.focus();
      const from = await page.evaluate(() => document.activeElement.dataset.uf);
      await page.keyboard.press("ArrowRight");
      const next = await page.evaluate(() => document.activeElement.dataset.uf);
      expect(next).not.toBe(from);
      await expect(readout(page).locator(".k-ro-when")).toHaveText(await stateName(page, next));
      await expect(tip(page)).toBeHidden();
      expect(await page.locator('#estados .tile[tabindex="0"]').count()).toBe(1);
      await page.keyboard.press("Escape");
      await expect(readout(page).locator(".k-ro-when")).toHaveText(p.lang === "pt" ? "Brasil" : "Brazil");
      // Businesses: the head office note.
      await page.locator('[data-seg="map"] button[data-group="PJ"]').click();
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
      await expect(readout(page).locator(".k-ro-foot")).toContainText(p.lang === "pt" ? "sede" : "head office");
      expect(problems).toEqual([]);
    });

    test("on a computer the map sits left of its key, largest rises and readout", async ({ page, isMobile }) => {
      test.skip(isMobile, "desktop only");
      await mapReady(page, p);
      const r = await page.evaluate(() => {
        const q = (s) => document.querySelector(s).getBoundingClientRect();
        return { map: q("#estados .map"), seg: q('#estados [data-seg="map"]'), top: q("#estados .map-top"),
          ro: q('#estados [data-readout-for="map"]'), key: q("#estados [data-map-key]") };
      });
      for (const k of ["seg", "top", "ro", "key"]) expect(r[k].left, k).toBeGreaterThan(r.map.right + 16);
      expect(r.seg.top).toBeLessThan(r.top.top);
      expect(r.top.top).toBeLessThan(r.ro.top);
      expect(r.ro.bottom).toBeLessThanOrEqual(r.map.bottom + 1);
    });

    test("title, support, key, outlines and table follow the client type", async ({ page }) => {
      await mapReady(page, p);
      const D = await variants(page);
      const title = page.locator("[data-map-title]");
      const support = page.locator("[data-map-support]");
      await expect(title).toHaveText(D.variants.Total.title);
      await expect(page.locator("[data-map-legend]")).toHaveText(D.variants.Total.legend);
      await page.locator('[data-seg="map"] button[data-group="PJ"]').click();
      await expect(title).toHaveText(D.variants.PJ.title);
      await expect(support).toHaveText(D.variants.PJ.support);
      await expect(page.locator("[data-map-legend]")).toHaveText(D.variants.PJ.legend);
      await expect(page.locator("[data-map-br]")).toHaveText(D.variants.PJ.br);
      // The unit of Brazil's change links to the glossary, before and after the toggle.
      await expect(page.locator('[data-map-br] a.k-term[href="#glossario-ponto"]')).toHaveText(D.variants.PJ.br_parts[1]);
      const tops = await page.locator("#estados .tile.is-top").evaluateAll((ts) => ts.map((t) => t.dataset.uf).sort());
      expect(tops).toEqual(D.variants.PJ.key.map((k) => k.uf).sort());
      await expect(page.locator("[data-map-top-list] li")).toHaveCount(D.variants.PJ.key.length);
      await expect(page.locator('[data-table="states"] tbody[data-group="PJ"]')).not.toHaveAttribute("hidden", "");
      await expect(page.locator('[data-table="states"] tbody[data-group="Total"]')).toHaveAttribute("hidden", "");
    });

    test("the legend leaves blue out when no state fell", async ({ page }) => {
      await mapReady(page, p);
      const D = await variants(page);
      for (const g of ["Total", "PF", "PJ"]) {
        await page.locator(`[data-seg="map"] button[data-group="${g}"]`).click();
        const v = D.variants[g];
        await expect(page.locator("[data-map-legend]")).toHaveText(v.legend);
        await expect(page.locator("[data-map-key]")).toHaveClass(v.none_down ? /is-none-down/ : /^(?!.*is-none-down)/);
        if (v.none_down) expect(v.legend).not.toMatch(/azul|blue/i);
      }
    });

    test("a click on a state opens it in the next chapter", async ({ page }) => {
      const problems = watch(page);
      await mapReady(page, p);
      await page.evaluate(() => { window.__state = null; document.addEventListener("over90:state", (e) => { window.__state = e.detail; }); });
      await page.locator('#estados .tile[data-uf="SP"]').click();
      await expect(page).toHaveURL(/#estado\?uf=SP$/);
      expect(await page.evaluate(() => window.__state)).toEqual({ uf: "SP", from: "estados" });
      await expect.poll(async () => page.evaluate(() => Math.round(document.getElementById("estado").getBoundingClientRect().top)), { timeout: 5_000 })
        .toBeLessThan(10);
      expect(problems).toEqual([]);
    });

    test("the states by type of credit draw when their detail opens", async ({ page }) => {
      const problems = watch(page);
      await mapReady(page, p);
      await expect(page.locator('[data-chart="heatmap"]')).toBeHidden();
      await openDetail(page, "estados", "calor");
      await detailReady(page);
      const D = await variants(page);
      const maps = page.locator("#calor .gm-map");
      await expect(maps).toHaveCount(D.calor.PF.groups.length);
      await expect(maps.locator(".gm-count")).toHaveText(D.calor.PF.groups.map((g) => g.count));
      await expect(maps.last().locator(".gm-title")).toHaveText(D.calor.PF.groups.at(-1).short);
      // No numbers in the squares.
      expect(await page.locator("#calor .gm-grid").evaluateAll((gs) => gs.map((g) => g.textContent.trim()).join(""))).toBe("");
      await page.locator('[data-seg="heat-client"] button[data-client="PJ"]').click();
      await expect(page.locator("[data-calor-title]")).toHaveText(D.calor.PJ.title);
      await expect(page.locator("[data-calor-support]")).toHaveText(D.calor.PJ.support);
      await expect(maps.locator(".gm-count")).toHaveText(D.calor.PJ.groups.map((g) => g.count));
      await expect(page.locator('#calor [data-table-for="heatmap"] tbody tr')).toHaveCount(28);
      expect(problems).toEqual([]);
    });

    test("the counts under the small maps leave the hatched states out of the denominator", async ({ page }) => {
      await mapReady(page, p);
      const [D, facts] = await Promise.all([variants(page), page.evaluate(() => fetch("/data/facts.json").then((r) => r.json()))]);
      for (const c of ["PF", "PJ"]) {
        for (const g of D.calor[c].groups) {
          const b = facts.heatmap[c.toLowerCase()].by_group[g.id];
          const nums = g.count.match(/\d+/g).map(Number);
          expect(nums.slice(0, 2), `${c} ${g.id}`).toEqual([b.n_up, b.n_states]);
          if (b.n_states < b.n_states_all) expect(nums[2], `${c} ${g.id}`).toBe(b.n_states_all - b.n_states);
          else expect(nums.length).toBe(2);
        }
      }
    });

    test("a link to #calor opens the detail", async ({ page }) => {
      await page.goto(`${p.path}#calor`, { waitUntil: "networkidle" });
      await expect(page.locator("#estados-calor-btn")).toHaveAttribute("aria-expanded", "true");
      await detailReady(page);
    });

    test("pointing at a state outlines it with its code in every small map and writes it under them", async ({ page, isMobile }) => {
      await mapReady(page, p);
      await openDetail(page, "estados", "calor");
      await detailReady(page);
      const cell = page.locator('#calor .gm-t[data-uf="TO"]').first();
      const box = await cell.boundingBox();
      if (isMobile) await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
      else await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      const n = await page.locator("#calor .gm-map").count();
      await expect(page.locator('#calor .gm-t.is-on[data-uf="TO"]')).toHaveCount(n);
      expect(await page.locator("#calor .gm-t.is-on").allTextContents()).toEqual(Array(n).fill("TO"));
      await expect(page.locator('#calor [data-readout-for="heatmap"] .k-ro-when')).toHaveText("Tocantins");
      if (!isMobile) await expect(tip(page)).toBeVisible();
      else await expect(page.locator('#calor [data-readout-for="heatmap"]')).toHaveClass(/k-ro-sticky/);
    });

    test("no dash, no horizontal scroll, and the squares' text on the type scale", async ({ page }) => {
      await mapReady(page, p);
      expect(await page.locator("#estados").innerText()).not.toMatch(/[\u2013\u2014]/);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      const sizes = await page.locator("#estados .tile").evaluateAll((ts) => [...new Set(ts.flatMap((t) =>
        [...t.children].map((c) => `${getComputedStyle(c).fontSize} ${getComputedStyle(c).fontWeight}`)))].sort());
      expect(sizes).toEqual(["12px 400", "14px 600"]);
    });

    test("kicker to detail buttons fit a 900 px window", async ({ page, isMobile }) => {
      test.skip(isMobile, "desktop only");
      await mapReady(page, p);
      for (const g of ["Total", "PF", "PJ"]) {
        await page.locator(`[data-seg="map"] button[data-group="${g}"]`).click();
        const r = await atKicker(page);
        expect(r.buttons - r.kicker, g).toBeLessThanOrEqual(836);
        expect(r.buttons, g).toBeLessThanOrEqual(r.vh);
      }
    });

    for (const size of [null, { width: 360, height: 740 }]) {
      test(`on a phone${size ? " of 360 px" : ""}, title and map show together, the map at most 60% of the window`, async ({ page, isMobile }) => {
        test.skip(!isMobile, "phone only");
        if (size) await page.setViewportSize(size);
        await mapReady(page, p);
        const r = await atKicker(page);
        expect(r.title).toBeGreaterThanOrEqual(r.bar);
        expect(r.map.bottom).toBeLessThanOrEqual(r.vh);
        expect(r.map.height / r.vh).toBeLessThanOrEqual(0.6);
        // The readout beside the map is for the mouse; a tap opens the state.
        await expect(readout(page)).toBeHidden();
      });
    }
  });
}
