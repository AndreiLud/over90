// The page shell in both languages, on desktop and phone: loads without errors, top bar, chapters
// menu, chapter index, detail buttons, footer, 404, size of the first load, no horizontal scroll, where a
// jump to a chapter lands, and the number formats of lib.js against tests/site/fmt_cases.json. Shared chart
// parts (round 4): one row of names on every period ruler, readout values that never start a line and a
// readout that sticks after a tap on the phone, detail buttons in two columns on the phone, the scroll cue
// of wide tables, glossary links, and the fit of each screen in a 900 px window (kicker to detail buttons
// at most 836 px at 1440x900; the phone main path is reported in windows).
// Only structural ids are used here (section ids from src/over90/screens/__init__.py, the details listed
// there and the standard detail "tabela"); a screen's own buttons and charts are found generically, so no
// screen agent can break this file.
import { test, expect } from "@playwright/test";
import fs from "node:fs";
import { PAGES, watch, scrollThrough, drawAll } from "./helpers.mjs";

const FMT = JSON.parse(fs.readFileSync(new URL("./fmt_cases.json", import.meta.url), "utf8")).cases;
// The main path of chapters (the method is outside it) and the fit rule: kicker to detail buttons within a
// 900 px window under the 48 px bar, 16 px to spare (836 px); lista is measured from kicker to caption.
const MAIN = ["brasil", "periodos", "indice", "modalidades", "estados", "estado", "juros", "lista", "teste"];
const FIT = 836;
const strings = (page) => page.evaluate(() => JSON.parse(document.getElementById("strings").textContent));
// Click where an element of the sticky bar is, like a person: locator.click() would first scroll it "into view".
const clickAt = async (page, loc) => { const b = await loc.boundingBox(); await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2); };

for (const p of PAGES) {
  test.describe(`shell ${p.lang}`, () => {
    test("loads without errors while scrolling through every screen", async ({ page }, info) => {
      const problems = watch(page);
      await page.goto(p.path, { waitUntil: "networkidle" });
      await expect(page.locator("html")).toHaveAttribute("lang", p.htmlLang);
      await expect(page.locator("h1")).toHaveCount(1);
      await scrollThrough(page);
      await page.waitForTimeout(500);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, "horizontal scroll").toBeLessThanOrEqual(0);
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

    test("top bar follows the screen in view", async ({ page }) => {
      await page.goto(p.path, { waitUntil: "networkidle" });
      const S = await strings(page);
      const step = page.locator("[data-bar-step]");
      const where = page.locator("[data-bar-where]");
      await expect(step).toHaveText(S.common.chapter_step.replace("{n}", "1").replace("{total}", "9"));
      await expect(where).toHaveText(S.chapters[0].q);
      const juros = S.chapters.find((c) => c.id === "juros");
      await page.locator("#juros").scrollIntoViewIfNeeded();
      await page.evaluate(() => document.getElementById("juros").scrollIntoView());
      await expect(where).toHaveText(juros.q);
      await expect(step).toHaveText(S.common.chapter_step.replace("{n}", String(juros.n)).replace("{total}", "9"));
      await expect(page.locator(".k-menu a[aria-current]")).toHaveAttribute("href", "#juros");
      await page.evaluate(() => document.getElementById("metodo").scrollIntoView());
      await expect(where).toHaveText(S.chapters.find((c) => c.id === "metodo").q);
      await expect(step).toBeHidden();
      // The chapter index after the opening counts as chapter 1, also when the reader comes back up to it.
      await page.evaluate(() => document.querySelector(".k-index").scrollIntoView({ block: "center" }));
      await expect(where).toHaveText(S.chapters[0].q);
      await expect(step).toHaveText(S.common.chapter_step.replace("{n}", "1").replace("{total}", "9"));
    });

    test("a jump to a chapter puts its kicker just under the top bar", async ({ page }) => {
      await page.goto(`${p.path}#juros`, { waitUntil: "networkidle" });
      await page.waitForTimeout(300);
      const gap = async (id) => page.evaluate((i) => {
        const bar = document.querySelector(".k-bar").getBoundingClientRect().bottom;
        return document.querySelector(`#${i} .k-kicker`).getBoundingClientRect().top - bar;
      }, id);
      let g = await gap("juros");
      expect(g, "kicker below the bar").toBeGreaterThanOrEqual(8);
      expect(g, "no empty gap above the kicker").toBeLessThanOrEqual(32);
      const menuBtn = page.locator("[data-bar-btn]");
      await clickAt(page, menuBtn);
      await page.locator('#k-menu a[href="#estados"]').click();
      await page.waitForTimeout(300);
      g = await gap("estados");
      expect(g).toBeGreaterThanOrEqual(8);
      expect(g).toBeLessThanOrEqual(32);
    });

    test("a hash with a query lands on its section, and the language link keeps the whole hash", async ({ page }) => {
      // "#<section>?<query>" (the map of chapter 5 writes "#estado?uf=XX"): no element has that id, main.js
      // scrolls to the section and the screen reads the query.
      await page.goto(`${p.path}#estado?uf=TO`, { waitUntil: "networkidle" });
      await page.waitForTimeout(300);
      const gap = () => page.evaluate(() => document.querySelector("#estado .k-kicker").getBoundingClientRect().top
        - document.querySelector(".k-bar").getBoundingClientRect().bottom);
      expect(await gap(), "kicker below the bar").toBeGreaterThanOrEqual(8);
      expect(await gap(), "no empty gap above the kicker").toBeLessThanOrEqual(32);
      await expect(page.locator("[data-lang-switch]")).toHaveAttribute("href", `${p.other}#estado?uf=TO`);
      // A hash change to another query scrolls there too.
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.evaluate(() => { location.hash = "estado?uf=PB"; });
      await expect.poll(gap, { timeout: 5_000 }).toBeLessThanOrEqual(32);
      expect(await gap()).toBeGreaterThanOrEqual(8);
    });

    test("language link keeps the section and its name starts with what it shows", async ({ page }) => {
      await page.goto(`${p.path}#teste`, { waitUntil: "networkidle" });
      const link = page.locator("[data-lang-switch]");
      await expect(link).toHaveAttribute("href", `${p.other}#teste`);
      const [shown, name] = await link.evaluate((a) => [a.textContent.trim(), a.getAttribute("aria-label") || a.textContent]);
      expect(name.startsWith(shown), `"${name}" starts with "${shown}"`).toBe(true);
    });

    test("top bar on the phone: the brand while the kicker shows, then the step and the question", async ({ page }) => {
      test.setTimeout(150_000);   // 3 widths x 10 chapters; slow when other runs share the machine
      await page.goto(p.path, { waitUntil: "networkidle" });
      const S = await strings(page);
      const state = () => page.evaluate(() => {
        const w = document.querySelector("[data-bar-where]");
        const inner = document.querySelector(".k-bar-in");
        const shown = (sel) => getComputedStyle(document.querySelector(sel)).display !== "none";
        return { cut: w.scrollWidth > w.clientWidth + 0.5, brand: shown(".k-brand"), text: shown(".k-bar-text"),
          overflow: inner.scrollWidth - inner.clientWidth, track: getComputedStyle(document.querySelector(".k-progress")).backgroundColor };
      });
      for (const width of [360, 390, 412]) {
        await page.setViewportSize({ width, height: 800 });
        for (const c of S.chapters) {
          // Right after a jump the kicker is in view under the bar: the bar shows the brand, not the question again.
          await page.evaluate((id) => document.getElementById(id).scrollIntoView(), c.id);
          await expect(page.locator("[data-bar-where]")).toHaveText(c.q);
          await expect.poll(async () => (await state()).brand, { message: `${width}px ${c.id}: brand while the kicker shows` }).toBe(true);
          expect((await state()).text, `${width}px ${c.id}: no question while the kicker shows`).toBe(false);
          // Once the kicker has gone under the bar: step and question, never cut, the bar never overflows.
          await page.evaluate((id) => {
            const k = document.querySelector(`#${id} .k-kicker`).getBoundingClientRect();
            scrollBy(0, k.bottom - document.querySelector(".k-bar").getBoundingClientRect().bottom + 40);
          }, c.id);
          await expect(page.locator("[data-bar-where]")).toHaveText(c.q);
          await expect.poll(async () => (await state()).text, { message: `${width}px ${c.id}: question after the kicker` }).toBe(true);
          const st = await state();
          expect(st.brand, `${width}px ${c.id}: brand hidden with the question`).toBe(false);
          expect(st.cut, `${width}px: "${c.q}" is cut`).toBe(false);
          expect(st.overflow, `${width}px: bar overflows`).toBeLessThanOrEqual(0);
          expect(st.track, "progress line on a light track").toBe("rgb(207, 200, 186)");
        }
      }
    });

    test("chapters menu opens, marks the current chapter and closes with Escape", async ({ page }) => {
      await page.goto(`${p.path}#lista`, { waitUntil: "networkidle" });
      const S = await strings(page);
      const btn = page.locator("[data-bar-btn]");
      const menu = page.locator("#k-menu");
      await expect(menu).toBeHidden();
      await expect(menu).toHaveAttribute("hidden", "");   // the whole nav landmark, not only the list
      await expect(page.locator("[data-bar-where]")).toHaveText(S.chapters.find((c) => c.id === "lista").q);
      const clickBar = () => clickAt(page, btn);
      await clickBar();
      await expect(btn).toHaveAttribute("aria-expanded", "true");
      await expect(menu).toBeVisible();
      await expect(menu.locator("a")).toHaveCount(10);
      await expect(menu.locator("a[aria-current]")).toHaveAttribute("href", "#lista");
      await page.keyboard.press("Escape");
      await expect(menu).toBeHidden();
      await expect(btn).toBeFocused();
      await clickBar();
      await menu.locator('a[href="#estados"]').click();
      await expect(menu).toBeHidden();
      await expect(page).toHaveURL(/#estados$/);
    });

    test("chapters menu closes when keyboard focus leaves it", async ({ page }) => {
      await page.goto(p.path, { waitUntil: "networkidle" });
      const btn = page.locator("[data-bar-btn]");
      const menu = page.locator("#k-menu");
      await btn.focus();
      await page.keyboard.press("Enter");
      await expect(menu).toBeVisible();
      await menu.locator("a").last().focus();
      await page.keyboard.press("Tab");
      await expect(menu).toBeHidden();
      await expect(btn).toHaveAttribute("aria-expanded", "false");
    });

    test("chapter index links to the nine chapters and the method", async ({ page }) => {
      await page.goto(p.path, { waitUntil: "networkidle" });
      const links = page.locator(".k-index-list a");
      await expect(links).toHaveCount(9);
      const targets = await page.locator(".k-index a").evaluateAll((as) => as.map((a) => a.getAttribute("href").slice(1)));
      expect(targets).toHaveLength(10);
      for (const id of targets) await expect(page.locator(`main section#${id}`)).toHaveCount(1);
    });

    test("detail buttons open one panel at a time", async ({ page }) => {
      await page.goto(p.path, { waitUntil: "networkidle" });
      // Every screen's buttons: closed at first, each controls a hidden panel of its own screen.
      const groups = await page.locator("main [data-details]").evaluateAll((gs) => gs.map((g) => ({
        screen: g.closest("section").id,
        btns: [...g.querySelectorAll(":scope > .k-more > .k-btn")].map((b) => ({ id: b.id, panel: b.getAttribute("aria-controls"),
          expanded: b.getAttribute("aria-expanded"), hidden: document.getElementById(b.getAttribute("aria-controls"))?.hidden })),
      })));
      expect(groups.length).toBeGreaterThan(0);
      for (const g of groups) for (const b of g.btns) {
        expect(b.expanded, b.id).toBe("false");
        expect(b.hidden, b.panel).toBe(true);
        expect(b.id.startsWith(`${g.screen}-`) && b.panel.startsWith(`${g.screen}-`), b.id).toBe(true);
      }
      const g = groups.find((x) => x.btns.length >= 2);
      const [a, b] = g.btns.slice(-2);
      const btnA = page.locator(`#${a.id}`), btnB = page.locator(`#${b.id}`);
      await btnA.scrollIntoViewIfNeeded();
      await btnA.click();
      await expect(page.locator(`#${a.panel}`)).toBeVisible();
      await btnB.click();
      await expect(page.locator(`#${b.panel}`)).toBeVisible();
      await expect(btnA).toHaveAttribute("aria-expanded", "false");
      await expect(page.locator(`#${a.panel}`)).toBeHidden();
      await btnB.click();
      await expect(page.locator(`#${b.panel}`)).toBeHidden();
    });

    test("a link into a closed detail opens it, also the second time", async ({ page }) => {
      await page.goto(`${p.path}#mistura`, { waitUntil: "networkidle" });
      const panel = page.locator(".k-panel:has(#mistura)");
      await expect(panel).toBeVisible();
      const btn = page.locator(`[aria-controls="${await panel.getAttribute("id")}"]`);
      await btn.click();
      await expect(panel).toBeHidden();
      // Same hash as the address bar: no hashchange, the click itself has to open the detail.
      await page.evaluate(() => { const a = document.createElement("a"); a.href = "#mistura"; a.id = "probe-link"; a.textContent = "mistura"; document.querySelector("main").prepend(a); });
      await page.locator("#probe-link").click();
      await expect(panel).toBeVisible();
      await expect(btn).toHaveAttribute("aria-expanded", "true");
    });

    test("period rulers keep their names on one row", async ({ page }, info) => {
      await page.goto(p.path, { waitUntil: "networkidle" });
      // Desktop: 1440 and 1024; phone: Pixel 7 and 360.
      const sizes = info.project.name === "phone" ? [null, { width: 360, height: 740 }] : [null, { width: 1024, height: 768 }];
      for (const size of sizes) {
        if (size) { await page.setViewportSize(size); await page.waitForTimeout(500); }
        await drawAll(page);
        const rulers = await page.evaluate(() => [...document.querySelectorAll(".k-ruler")].filter((r) => r.getBoundingClientRect().width).map((r) => ({
          chart: r.closest("[data-chart]")?.dataset.chart,
          rows: [...new Set([...r.querySelectorAll('text[data-k="period"], text[data-k="hatch-label"][data-row]')].map((t) => t.getAttribute("y")))],
          names: [...r.querySelectorAll('text[data-k="period"]')].map((t) => t.textContent),
          hatch: r.querySelectorAll('[data-k="hatch-label"]').length,
        })));
        expect(rulers.length, "rulers drawn").toBeGreaterThanOrEqual(4);
        for (const r of rulers) {
          expect(r.rows.length, `${r.chart} at ${size ? size.width : "default"}: names on ${r.rows.length} rows (${r.names.join(", ")})`).toBeLessThanOrEqual(1);
          expect(r.hatch, `${r.chart}: one label for the accounting rule`).toBeLessThanOrEqual(1);
        }
      }
    });

    test("readout values never start a line at 360 px, and the readout sticks after a tap", async ({ page, isMobile }) => {
      test.skip(!isMobile, "phone only");
      await page.setViewportSize({ width: 360, height: 740 });
      await page.goto(p.path, { waitUntil: "networkidle" });
      await drawAll(page);
      const split = () => page.evaluate(() => {
        const bad = [];
        for (const box of document.querySelectorAll(".k-readout")) {
          if (!box.offsetParent) continue;
          if (box.scrollWidth > box.clientWidth + 1) bad.push(`${box.dataset.readoutFor}: wider than its box`);
          for (const v of box.querySelectorAll(".k-ro-val")) {
            const prev = v.previousElementSibling;
            if (!prev) continue;
            const a = prev.getBoundingClientRect(), b = v.getBoundingClientRect(), row = v.parentElement.getBoundingClientRect();
            if (b.left <= row.left + 1 || b.top >= a.bottom - 1) bad.push(`${box.dataset.readoutFor}: "${v.textContent}" starts a line`);
          }
        }
        return bad;
      });
      expect(await split()).toEqual([]);
      const figs = await page.locator("main [data-readout-for]").evaluateAll((bs) => bs.filter((b) => b.offsetParent && b.closest("figure")?.querySelector(".k-hit")).map((b) => b.dataset.readoutFor));
      expect(figs.length).toBeGreaterThan(3);
      for (const name of figs) {
        const fig = page.locator(`figure:has([data-readout-for="${name}"])`).first();
        const hit = fig.locator(".k-hit").first();
        await hit.scrollIntoViewIfNeeded();
        const b = await hit.boundingBox();
        await page.touchscreen.tap(b.x + b.width * 0.3, b.y + b.height * 0.5);
        const ro = fig.locator(`[data-readout-for="${name}"]`);
        await expect(ro, `${name}: sticky after a tap`).toHaveClass(/k-ro-sticky/);
        // Chart at the top of the window: the readout is in view, stuck to the bottom if it has to be.
        await page.evaluate((n) => {
          const c = document.querySelector(`[data-chart="${n}"]`) || document.querySelector(`[data-readout-for="${n}"]`).closest("figure");
          scrollBy(0, c.getBoundingClientRect().top - 64);
        }, name);
        await page.waitForTimeout(100);
        const r = await ro.boundingBox();
        expect(r.y + r.height, `${name}: readout in the window`).toBeLessThanOrEqual(await page.evaluate(() => innerHeight) + 1);
      }
      expect(await split()).toEqual([]);
    });

    test("detail buttons sit in two columns on the phone", async ({ page, isMobile }) => {
      test.skip(!isMobile, "phone only");
      for (const width of [360, 412]) {
        await page.setViewportSize({ width, height: 800 });
        await page.goto(p.path, { waitUntil: "networkidle" });
        await page.waitForTimeout(300);
        const btns = await page.evaluate(() => [...document.querySelectorAll("main .k-more")].filter((g) => g.offsetParent).flatMap((g) => {
          const W = g.getBoundingClientRect().width;
          return [...g.querySelectorAll(":scope > .k-btn")].map((b) => {
            const lab = b.querySelector(".k-btn-label"), r = b.getBoundingClientRect();
            return { id: b.id, full: b.classList.contains("k-btn-full"), w: r.width, h: r.height, W,
              lines: Math.round(lab.getBoundingClientRect().height / parseFloat(getComputedStyle(lab).lineHeight)) };
          });
        }));
        expect(btns.length).toBeGreaterThan(20);
        for (const b of btns) {
          expect(b.h, `${b.id} tap height`).toBeGreaterThanOrEqual(44);
          expect(b.lines, `${b.id} label lines`).toBeLessThanOrEqual(2);
          if (b.full) expect(b.w, `${b.id} spans both columns`).toBeGreaterThan(b.W - 1);
          else expect(b.w, `${b.id} in one column`).toBeLessThanOrEqual(b.W / 2);
        }
      }
    });

    test("a table wider than the phone says it scrolls", async ({ page, isMobile }) => {
      test.skip(!isMobile, "phone only");
      await page.goto(p.path, { waitUntil: "networkidle" });
      let found = null;
      for (const id of MAIN) {
        const btn = page.locator(`#${id}-tabela-btn`);
        if (!(await btn.count())) continue;
        await btn.scrollIntoViewIfNeeded();
        await btn.click();
        await page.waitForTimeout(800);
        const wide = await page.evaluate((sid) => {
          const box = [...document.querySelectorAll(`#${sid}-tabela .k-table-scroll`)].find((b) => b.offsetParent && b.scrollWidth > b.clientWidth + 1);
          if (!box) return null;
          box.id ||= "probe-wide-table";
          const hint = box.previousElementSibling;
          return { id: box.id, hint: !!hint && hint.classList.contains("k-scroll-hint") && !hint.hidden && hint.offsetParent !== null,
            fade: box.classList.contains("k-scroll-more") };
        }, id);
        await btn.click();
        if (wide) { found = { id, ...wide }; await btn.click(); break; }
      }
      expect(found, "a wide table on the phone").not.toBeNull();
      expect(found.hint, `${found.id}: "swipe for more" line`).toBe(true);
      expect(found.fade, `${found.id}: fade on the right edge`).toBe(true);
      await page.evaluate((bid) => { const b = document.getElementById(bid); b.scrollLeft = b.scrollWidth; }, found.id);
      await expect(page.locator(`#${found.id}`)).not.toHaveClass(/k-scroll-more/);
    });

    test("glossary links lead to their entry in the method", async ({ page }) => {
      await page.goto(p.path, { waitUntil: "networkidle" });
      const hrefs = await page.locator("main a.k-term").evaluateAll((as) => as.map((a) => a.getAttribute("href")));
      for (const href of new Set(hrefs)) {
        expect(href, "glossary anchor").toMatch(/^#glossario-[a-z0-9-]+$/);
        await expect(page.locator(href), href).toHaveCount(1);
      }
      const first = await page.evaluate(() => {
        const a = [...document.querySelectorAll("main a.k-term")].find((x) => x.offsetParent);
        if (!a) return null;
        a.id ||= "probe-term";
        return a.id;
      });
      if (!first) return;   // no screen links a term yet
      const link = page.locator(`#${first}`);
      const target = await link.getAttribute("href");
      await link.scrollIntoViewIfNeeded();
      await link.click();
      await expect(page).toHaveURL(new RegExp(`${target}$`));
      const gap = await page.evaluate((t) => document.querySelector(t).getBoundingClientRect().top
        - document.querySelector(".k-bar").getBoundingClientRect().bottom, target);
      expect(gap).toBeGreaterThanOrEqual(0);
      expect(gap).toBeLessThanOrEqual(48);
    });

    test("each chapter fits a 900 px window", async ({ page, isMobile }, info) => {
      await page.goto(p.path, { waitUntil: "networkidle" });
      await drawAll(page);
      if (isMobile) {
        // Phone: the main path from the opening to the end of chapter 9, in windows (goal about 12).
        const m = await page.evaluate(() => ({ h: Math.round(document.getElementById("teste").getBoundingClientRect().bottom
          - document.getElementById("brasil").getBoundingClientRect().top), vh: innerHeight }));
        const line = `${p.lang} phone main path ${m.h} px, ${(m.h / m.vh).toFixed(1)} windows of ${m.vh} px`;
        info.annotations.push({ type: "fit", description: line });
        console.log(line);
        return;
      }
      const fit = await page.evaluate((ids) => ids.map((id) => {
        const s = document.getElementById(id);
        const k = s.querySelector(".k-kicker").getBoundingClientRect();
        const end = id === "lista" ? s.querySelector(".k-figure .k-caption") : s.querySelector(".k-more");
        return { id, h: Math.round(end.getBoundingClientRect().bottom - k.top), to: id === "lista" ? "caption" : "buttons" };
      }), MAIN);
      const over = fit.filter((f) => f.h > FIT).map((f) => `${f.id} ${f.h} px (kicker to ${f.to})`);
      const line = `${p.lang} desktop fit, at most ${FIT} px: ${fit.map((f) => `${f.id} ${f.h}`).join(", ")}`;
      info.annotations.push({ type: "fit", description: line });
      console.log(line + (over.length ? `; over: ${over.join(", ")}` : "; all fit"));
      expect(over, "kicker to detail buttons (lista: to caption) within 836 px at 1440x900").toEqual([]);
    });

    test("number formats match render.py (tests/site/fmt_cases.json)", async ({ page }) => {
      await page.goto(p.path, { waitUntil: "networkidle" });
      const got = await page.evaluate(async (cases) => {
        const { fmt } = await import("/js/lib.js");
        const run = (c) => {
          switch (c.fn) {
            case "num": return fmt.num(c.v, c.d);
            case "signed": return fmt.signed(c.v, c.d);
            case "pct": return fmt.pct(c.v, c.d);
            case "points": return fmt.points(c.v, c.d);
            case "pp": return fmt.signedPoints(c.v, c.d);
            case "frac": return fmt.pctOf(c.v, c.d);
            case "selic": return fmt.selic(c.v);
            case "selic_change": return fmt.selicChange(c.a, c.b, { span: c.span });
            case "money": return fmt.money(c.v);
            case "change": return fmt.change(c.a, c.b, { d: c.d, span: c.span });
            case "move": return fmt.move(c.v, { d: c.d, span: c.span });
            case "month_short": return fmt.month(c.m);
            case "month_long": return fmt.monthLong(c.m);
            case "month_range": return fmt.monthRange(c.a, c.b);
            case "move_year": return fmt.moveYear(c.m, c.v, { d: c.d, span: c.span, accountingMonth: c.acc });
            case "list": return fmt.list(c.names);
            default: return `unknown ${c.fn}`;
          }
        };
        return cases.map(run);
      }, FMT);
      const wrong = FMT.map((c, i) => ({ c, got: got[i] })).filter(({ c, got: g }) => g !== c[p.lang])
        .map(({ c, got: g }) => `${c.fn}(${c.v ?? `${c.a}, ${c.b}`}${c.d != null ? `, d=${c.d}` : ""}): ${g} != ${c[p.lang]}`);
      expect(wrong).toEqual([]);
    });

    test("code and portfolio links are in the footer, not in the top bar", async ({ page }) => {
      await page.goto(p.path, { waitUntil: "networkidle" });
      await expect(page.locator('.k-foot a[href="https://github.com/AndreiLud/over90"]')).toHaveCount(1);
      await expect(page.locator('.k-foot a[href="https://andreiludescher.com"]')).toHaveCount(1);
      await expect(page.locator('.k-bar a[href^="https://"]')).toHaveCount(0);
    });

    test("missing page answers 404 in the right language", async ({ page }) => {
      const res = await page.goto(`${p.path}nao-existe`);
      expect(res.status()).toBe(404);
      await expect(page.locator("html")).toHaveAttribute("lang", p.htmlLang);
      await expect(page.locator(".k-bar")).toBeVisible();
      await expect(page.locator(".k-index-list a")).toHaveCount(9);
    });
  });
}
