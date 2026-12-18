// Screen metodo (outside the count): the check against the official series in the title, support and first
// limit (where each series stayed, and whether the range of the gap passed the alert limit), the
// glossary with anchors, the timeline of the periods and events (same ruler as the time charts, the same
// named events in both languages at every width, readout with the source of each event), the list of
// periods, the limits, what the test showed against the draw in the same months, the method step by step
// with the check against the official series, and every event with its source.
import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { PAGES, watch, openScreen, expectDrawn, openDetail } from "./helpers.mjs";

const TERMS = ["over90", "ponto", "carteira", "grupo", "atraso-15-90", "sorteio", "regra-nova"];
// Named on a phone (site/js/charts/timeline.js PHONE_NAMED); on desktop every highlighted event.
const PHONE_NAMED = ["reg_cmn4966_contabil", "auxilio_pagamentos_2020", "novo_desenrola_mp1355"];

// The screen's own words (the method strings are not in the page's S).
const locale = (lang) => JSON.parse(readFileSync(new URL(`../../site/locales/${lang === "pt" ? "pt-BR" : "en"}/metodo.json`, import.meta.url), "utf8"));
const json = (page, name) => page.evaluate(async (n) => (await (await fetch(`/data/${n}`)).json()), name);
// "2023-11" as the page writes it ("nov/2023", "Nov 2023"), from the page's own strings.
const monthLabel = (page, key) => page.evaluate((k) => {
  const S = JSON.parse(document.getElementById("strings").textContent);
  const i = +k.slice(5, 7) - 1;
  return S.common.fmt.month_short.replace("{m}", S.common.months_short[i]).replace("{y}", k.slice(0, 4));
}, key);

async function timelineNames(page, p) {
  await page.goto(`${p.path}#metodo`, { waitUntil: "networkidle" });
  await expectDrawn(page, "timeline");
  const svg = page.locator('#metodo [data-chart="timeline"] svg');
  return {
    names: await svg.locator("text.mt-name").evaluateAll((ns) => ns.map((n) => n.dataset.event)),
    dark: await svg.locator("circle.mt-dot-hi").evaluateAll((ns) => ns.map((n) => n.dataset.event)),
  };
}

for (const p of PAGES) {
  test.describe(`metodo ${p.lang}`, () => {
    test("shows the glossary, the timeline with its periods and the limits", async ({ page }) => {
      const problems = watch(page);
      await openScreen(page, p, "metodo");
      for (const t of TERMS) await expect(page.locator(`#metodo #glossario-${t} dt`)).not.toBeEmpty();
      await expectDrawn(page, "timeline");
      const svg = page.locator('#metodo [data-chart="timeline"] svg');
      // The same ruler as the time charts: six periods, the hatch of the new rule, years.
      await expect(svg.locator("rect[data-period]")).toHaveCount(6);
      await expect(svg.locator("[data-k='hatch-label']")).toHaveCount(1);
      await expect(svg.locator("text[data-k='year']").first()).toBeVisible();
      // One dot per event; every named event is dark and every dark one is named.
      const nEvents = (await json(page, "periods.json")).events.length;
      await expect(svg.locator("circle.mt-dot")).toHaveCount(nEvents);
      await expect(svg.locator("text.mt-name")).toHaveCount(await svg.locator("circle.mt-dot-hi").count());
      // The readout shows the latest event with a link to its source.
      const ro = page.locator('#metodo [data-readout-for="timeline"]');
      await expect(ro.locator("a[href^='http']")).toHaveCount(1);
      await expect(page.locator("#metodo .mt-period")).toHaveCount(6);
      await expect(page.locator("#metodo .mt-limits li")).not.toHaveCount(0);
      await expect(page.locator("#metodo .mt-test a[href='#teste']")).toBeVisible();
      await expect(page.locator("#powerbi")).toBeHidden();
      const text = await page.locator("#metodo").innerText();
      expect(text).not.toMatch(/[\u2013\u2014]/);
      expect(text).not.toMatch(/p\.p\./);
      expect(problems).toEqual([]);
    });

    test("says where each series stayed against the official one and which passed the alert limit", async ({ page }) => {
      const problems = watch(page);
      await openScreen(page, p, "metodo");
      const facts = await json(page, "facts.json");
      const M = locale(p.lang);
      const groups = ["total", "pf", "pj"];
      const alerted = groups.filter((g) => facts.sgs[g].alert);
      const kind = alerted.length === groups.length ? "all" : alerted.length ? "some" : "none";
      // The title follows the alert of the three groups: never "close to the official series" while it is on.
      const title = page.locator("#metodo [data-title]");
      if (kind === "some") await expect(title).toContainText(M.title.some.split("{groups}")[1]);
      else await expect(title).toHaveText(M.title[kind]);
      // The support gives Brazil's gap in plain words and points to the limits for the other groups.
      const support = page.locator("#metodo [data-support]");
      await expect(support).toContainText(M.sgs.groups_in.total.split(" ").at(-1));
      await expect(support).toContainText(M.limits.h);
      // "ponto" links to its glossary entry, right below.
      await expect(support.locator("a.k-term[href='#glossario-ponto']")).toHaveCount(1);
      if (alerted.length) {
        // The first limit names the measure (the range from the month furthest below to the month furthest
        // above) and gives the range of every group.
        const first = page.locator("#metodo .mt-limits li").first();
        await expect(first).toContainText(M.limits.sgs.lead[kind]);
        await expect(first).toContainText(M.limits.sgs.text.split("{sgs_alert}")[0]);
        for (const g of groups) await expect(first).toContainText(M.sgs.groups_in[g]);
      }
      // What the test showed: against the draw in the same months, with the draw linked to the glossary.
      await expect(page.locator("#metodo .mt-test a.k-term[href='#glossario-sorteio']")).toHaveCount(1);
      const draw = Math.round(100 * facts.backtest.main.draw_leading);
      await expect(page.locator("#metodo .mt-test")).toContainText(String(draw));
      expect(problems).toEqual([]);
    });

    test("reads another event on a tap, a click or the arrow keys", async ({ page, isMobile }) => {
      const problems = watch(page);
      await openScreen(page, p, "metodo");
      await expectDrawn(page, "timeline");
      const ro = page.locator('#metodo [data-readout-for="timeline"]');
      const before = await ro.locator(".k-ro-val").innerText();
      const dot = page.locator("#metodo circle.mt-dot-hi").first();
      await dot.scrollIntoViewIfNeeded();
      const box = await dot.boundingBox();
      const name = await page.locator("#metodo text.mt-name").first().textContent();
      if (isMobile) await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
      else await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await expect(ro.locator(".k-ro-val")).toHaveText(name);
      expect(name).not.toBe(before);
      await expect(page.locator("#metodo text.mt-name-on")).toHaveText(name);
      // The line takes the height of the event read: no blank paper down to the caption.
      const gap = await page.evaluate(() => {
        const f = document.querySelector("#metodo .mt-figure");
        return f.querySelector(".k-caption").getBoundingClientRect().top - f.querySelector(".k-readout").getBoundingClientRect().bottom;
      });
      if (!isMobile) expect(gap).toBeLessThanOrEqual(20);
      if (!isMobile) {
        await page.locator('#metodo [data-chart="timeline"] svg').focus();
        await page.keyboard.press("End");
        await expect(ro.locator(".k-ro-val")).toHaveText(before);
        await page.keyboard.press("ArrowLeft");
        await expect(ro.locator(".k-ro-val")).not.toHaveText(before);
      }
      expect(problems).toEqual([]);
    });

    test("opens the method step by step and every event with its source", async ({ page }) => {
      const problems = watch(page);
      await openScreen(page, p, "metodo");
      await openDetail(page, "metodo", "passos");
      await expect(page.locator("#metodo-passos .mt-sgs tbody tr")).toHaveCount(3);
      await openDetail(page, "metodo", "eventos");
      await expect(page.locator("#metodo-passos")).toBeHidden();
      const nEvents = (await json(page, "periods.json")).events.length;
      await expect(page.locator("#metodo-eventos a[href^='http']")).toHaveCount(nEvents);
      expect(problems).toEqual([]);
    });

    test("a link to a glossary term puts it under the top bar", async ({ page }) => {
      const problems = watch(page);
      await page.goto(`${p.path}#glossario-sorteio`, { waitUntil: "networkidle" });
      await page.waitForTimeout(300);
      const gap = await page.evaluate(() => document.getElementById("glossario-sorteio").getBoundingClientRect().top
        - document.querySelector(".k-bar").getBoundingClientRect().bottom);
      expect(gap).toBeGreaterThanOrEqual(8);
      expect(gap).toBeLessThanOrEqual(32);
      expect(problems).toEqual([]);
    });
  });
}

// The same events are named in Portuguese and English at every width (desktop 1440 and 1024; phone
// Pixel 7 and 360): every highlighted event on desktop, the three of the opening chart on a phone. A dot
// without a name is open.
test.describe("metodo timeline names", () => {
  test("are the same in both languages at every width", async ({ page, isMobile }) => {
    const problems = watch(page);
    const widths = isMobile ? [null, { width: 360, height: 740 }] : [null, { width: 1024, height: 768 }];
    const per = await (await page.request.get("/data/periods.json")).json();
    const facts = await (await page.request.get("/data/facts.json")).json();
    const inWindow = (e) => e.start_date.slice(0, 7) >= facts.meta.first_month && e.start_date.slice(0, 7) <= facts.meta.last_month;
    const highlighted = per.events.filter((e) => e.highlight && inWindow(e)).map((e) => e.event_id);
    for (const size of widths) {
      if (size) await page.setViewportSize(size);
      const [pt, en] = [await timelineNames(page, PAGES[0]), await timelineNames(page, PAGES[1])];
      expect(en.names).toEqual(pt.names);
      expect(pt.dark.sort()).toEqual([...pt.names].sort());
      expect(en.dark.sort()).toEqual([...en.names].sort());
      const want = isMobile ? highlighted.filter((id) => PHONE_NAMED.includes(id)) : highlighted;
      expect([...pt.names].sort()).toEqual([...want].sort());
    }
    expect(problems).toEqual([]);
  });
});
