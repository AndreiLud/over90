// Screen lista (chapter 8): the watch list over time, its readout, the cards of the groups with the most
// balance in overdue contracts above normal right under the chart, one row of details (Como ler, table, the
// full list with its state filter and paging, Fonte; one open at a time) and the bridge to the test.
import { test, expect } from "@playwright/test";
import { PAGES, watch, openScreen, expectDrawn, openDetail } from "./helpers.mjs";

const CHART = '#lista [data-chart="watchlist"]';
const READOUT = '#lista [data-readout-for="watchlist"]';
const FIT = 836;           // 900 px window under the 48 px bar, 16 px to spare (ESPEC); lista: kicker to caption
const strings = () => JSON.parse(document.getElementById("strings").textContent);
// The site's series colours (the same values as tests/site/brasil.spec.mjs and styles/base.css).
const RGB = { red: "rgb(199, 85, 48)", ink2: "rgb(87, 83, 75)", ref: "rgb(143, 139, 132)", context: "rgb(207, 200, 186)",
  ink: "rgb(28, 27, 24)", paper: "rgb(245, 242, 235)" };

// Text boxes of the chart that overlap each other or leave the window (1.5 px of tolerance).
const labelProblems = () => {
  const svg = document.querySelector('#lista [data-chart="watchlist"] svg');
  const vw = document.documentElement.clientWidth;
  const boxes = [...svg.querySelectorAll("text")].filter((t) => t.textContent.trim()).map((t) => {
    const r = t.getBoundingClientRect();
    return { t: t.textContent.trim(), x0: r.left, x1: r.right, y0: r.top, y1: r.bottom };
  });
  const out = [];
  for (let i = 0; i < boxes.length; i++) {
    const a = boxes[i];
    if (a.x0 < -0.5 || a.x1 > vw + 0.5) out.push(`outside: ${a.t}`);
    for (let j = i + 1; j < boxes.length; j++) {
      const b = boxes[j];
      if (a.x0 < b.x1 - 1.5 && b.x0 < a.x1 - 1.5 && a.y0 < b.y1 - 1.5 && b.y0 < a.y1 - 1.5) out.push(`${a.t} × ${b.t}`);
    }
  }
  return out;
};

for (const p of PAGES) {
  test.describe(`lista ${p.lang}`, () => {
    test("draws its chart with its labels, the readout and the month table", async ({ page }) => {
      const problems = watch(page);
      await openScreen(page, p, "lista");
      await expectDrawn(page, "watchlist");
      const facts = await (await page.request.get("/data/facts.json")).json();
      const share = facts.periods.watch_list_history.last_share;
      // The title says "27 de cada 100" from the latest share.
      await expect(page.locator("#lista [data-title]")).toContainText(String(Math.round(100 * share)));
      for (const k of ["unit", "peak", "now", "event", "typical"]) {
        await expect(page.locator(`${CHART} svg [data-k="${k}"]`).first(), k).toBeVisible();
      }
      expect(await page.evaluate(labelProblems)).toEqual([]);
      await expect(page.locator(READOUT)).toContainText(p.lang === "pt" ? "out/2026" : "Oct 2026");
      await openDetail(page, "lista", "tabela");
      const rows = page.locator('#lista [data-table-for="watchlist"] tbody tr');
      await expect(rows.first()).toBeVisible();
      expect(await rows.count()).toBeGreaterThan(24);
      await openDetail(page, "lista", "ler");
      await expect(page.locator("#lista-ler p").first()).toBeVisible();
      expect(problems).toEqual([]);
    });

    test("the site's line styles: the share red and solid, 2025 in grey dashes, the typical level the light reference line, the event a ring", async ({ page, isMobile }) => {
      await openScreen(page, p, "lista");
      await expectDrawn(page, "watchlist");
      const look = await page.locator(`${CHART} svg`).evaluate((s) => {
        const cs = (e) => e && getComputedStyle(e);
        const of = (e) => e && ({ stroke: cs(e).stroke, fill: cs(e).fill, dash: cs(e).strokeDasharray, width: parseFloat(cs(e).strokeWidth),
          op: parseFloat(cs(e).strokeOpacity), r: +e.getAttribute("r") });
        const ring = s.querySelector('[data-k="event-ring"]'), leader = s.querySelector('[data-k="event-leader"]');
        const share = s.querySelector('path[data-series="share"]');
        // The ring sits on the red line at the event month: its centre is on the path, to within a pixel.
        let onLine = Infinity;
        if (ring && share) {
          const cx = +ring.getAttribute("cx"), cy = +ring.getAttribute("cy"), len = share.getTotalLength();
          for (let d = 0; d <= len; d += 0.5) { const q = share.getPointAtLength(d); onLine = Math.min(onLine, Math.hypot(q.x - cx, q.y - cy)); }
        }
        return { time: s.classList.contains("k-time"), share: of(share), cross: of(s.querySelector('path[data-series="cross"]')),
          ref: of(s.querySelector('[data-k="typical-line"]')), ring: of(ring), leader: of(leader), onLine,
          leaderBelowRing: leader && ring ? +ring.getAttribute("cy") - +ring.getAttribute("r") - +leader.getAttribute("y2") : null,
          grid: of(s.querySelector(".k-grid")), base: of(s.querySelector(".k-baseline")),
          dots: [...s.querySelectorAll('[data-k="peak-dot"], [data-k="now-dot"]')].map(of),
          dotted: [...s.querySelectorAll("path, line")].filter((e) => /^0(\.\d+)?px,/.test(cs(e).strokeDasharray)).length };
      });
      // A time chart: the grid almost invisible, the zero line in the context tone.
      expect(look.time).toBe(true);
      expect(look.grid.op).toBeLessThan(0.5);
      expect(look.base.stroke).toBe(RGB.context);
      // The share: red, solid, 2 px; its peak and latest dots red with a paper ring.
      expect(look.share).toMatchObject({ stroke: RGB.red, dash: "none", width: 2 });
      expect(look.dots).toHaveLength(2);
      for (const d of look.dots) expect(d).toMatchObject({ fill: RGB.red, stroke: RGB.paper });
      // The months that compare the two rules: secondary ink in dashes, thinner than the share.
      expect(look.cross.stroke).toBe(RGB.ink2);
      expect(look.cross.dash).not.toBe("none");
      expect(look.cross.width).toBeLessThan(look.share.width);
      expect(look.cross.width).toBe(isMobile ? 1.25 : 1.5);
      // The typical level: the reference line, solid, light and thinner than both.
      expect(look.ref).toMatchObject({ stroke: RGB.ref, dash: "none" });
      expect(look.ref.width).toBeLessThan(look.cross.width);
      // Nothing dotted (dots name businesses on this site).
      expect(look.dotted).toBe(0);
      // The event as on the opening chart: a paper ring on the red line and a solid context hairline that
      // stops short of it.
      expect(look.ring).toMatchObject({ fill: RGB.paper, stroke: RGB.ink, r: isMobile ? 3.25 : 3.5 });
      expect(look.onLine).toBeLessThan(1);
      expect(look.leader).toMatchObject({ stroke: RGB.context, dash: "none", width: 1 });
      expect(look.leaderBelowRing).toBeGreaterThan(0);
      // The readout keys repeat the line: solid red today, dashed grey on a month of 2025.
      const key = page.locator(`${READOUT} .k-key`).first();
      expect(await key.evaluate((k) => [getComputedStyle(k).borderTopColor, getComputedStyle(k).borderTopStyle])).toEqual([RGB.red, "solid"]);
      const per = await (await page.request.get("/data/periods.json")).json();
      const back = per.watch_list.length - 1 - per.watch_list.findLastIndex((r) => r[4]);
      await page.locator(`${CHART} svg`).focus();
      await page.keyboard.press("End");
      for (let k = 0; k < back; k++) await page.keyboard.press("ArrowLeft");
      expect(await key.evaluate((k) => [getComputedStyle(k).borderTopColor, getComputedStyle(k).borderTopStyle])).toEqual([RGB.ink2, "dashed"]);
      const focus = page.locator(`${CHART} svg [data-k="focus"]`);
      await expect(focus).toBeVisible();
      expect(await focus.evaluate((c) => getComputedStyle(c).fill)).toBe(RGB.ink2);
    });

    test("the readout follows the keyboard, the mouse and a tap", async ({ page, isMobile }) => {
      await openScreen(page, p, "lista");
      await expectDrawn(page, "watchlist");
      const svg = page.locator(`${CHART} svg`);
      await svg.focus();
      await page.keyboard.press("Home");
      await expect(page.locator(READOUT)).toContainText(p.lang === "pt" ? "jun/2019" : "Jun 2019");
      await page.keyboard.press("End");
      await expect(page.locator(READOUT)).toContainText(p.lang === "pt" ? "out/2026" : "Oct 2026");
      const box = await svg.boundingBox();
      const at = { x: box.x + box.width * 0.2, y: box.y + box.height * 0.4 };
      if (isMobile) await page.touchscreen.tap(at.x, at.y);
      else await page.mouse.click(at.x, at.y);
      await expect(page.locator(READOUT)).not.toContainText(p.lang === "pt" ? "out/2026" : "Oct 2026");
      await expect(page.locator(READOUT)).toContainText("2020");
    });

    test("shows six cards on a wide screen and three on the phone, without reclassified groups", async ({ page, isMobile }) => {
      await openScreen(page, p, "lista");
      const cards = page.locator("#lista .wl-card");
      await expect(cards).toHaveCount(6);
      const visible = await cards.evaluateAll((cs) => cs.filter((c) => c.getClientRects().length).length);
      expect(visible).toBe(isMobile ? 3 : 6);
      const att = await (await page.request.get("/data/attention.json")).json();
      const top = att.cuts.filter((c) => !c.reclassified).sort((a, b) => b.excess_reais - a.excess_reais).slice(0, 6);
      const leads = await cards.evaluateAll((cs) => cs.map((c) => c.classList.contains("is-lead")));
      expect(leads).toEqual(top.map((c) => !!c.also_leading));
      await expect(page.locator("#lista .wl-card.is-lead .wl-tag").first()).toBeVisible();
    });

    test("keeps the fixed order: chart, cards, one row of details, bridge", async ({ page }) => {
      await openScreen(page, p, "lista");
      const order = await page.evaluate(() => [...document.querySelectorAll("#lista > *")].map((e) => e.className || e.tagName));
      expect(order).toEqual(["k-kicker", "k-title", "k-support", "k-figure", "wl-cards", "k-details", "wl-bridge"]);
      await expect(page.locator("#lista [data-details]")).toHaveCount(1);
      const ids = await page.locator("#lista .k-more .k-btn").evaluateAll((bs) => bs.map((b) => b.dataset.detail));
      expect(ids).toEqual(["ler", "tabela", "todos", "fonte"]);
      // One open at a time, the full list included.
      await openDetail(page, "lista", "todos");
      await openDetail(page, "lista", "fonte");
      await expect(page.locator("#lista-todos")).toBeHidden();
      await expect(page.locator("#lista .k-panel:not([hidden])")).toHaveCount(1);
      await openDetail(page, "lista", "todos");
      await expect(page.locator("#lista-fonte")).toBeHidden();
    });

    test("a one-sentence support with its glossary link, and the typical level names the year left out", async ({ page }) => {
      await openScreen(page, p, "lista");
      await expectDrawn(page, "watchlist");
      const support = page.locator("#lista [data-support]");
      expect(await support.evaluate((e) => e.textContent.trim().split(/[.!?](\s|$)/).filter((x) => x && x.trim()).length)).toBe(1);
      await expect(support.locator('a.k-term[href="#glossario-grupo"]')).toHaveCount(1);
      const per = await (await page.request.get("/data/periods.json")).json();
      const years = [...new Set(per.watch_list.filter((r) => r[4]).map((r) => r[0].slice(0, 4)))];
      for (const y of years) await expect(page.locator(`${CHART} svg [data-k="typical"]`).first()).toContainText(y);
    });

    test("the months that compare the two rules say so in the readout", async ({ page }) => {
      await openScreen(page, p, "lista");
      await expectDrawn(page, "watchlist");
      const S = await page.evaluate(strings);
      const svg = page.locator(`${CHART} svg`);
      await svg.focus();
      await page.keyboard.press("End");
      await expect(page.locator(READOUT)).not.toContainText(S.common.across_rule);
      const per = await (await page.request.get("/data/periods.json")).json();
      const back = per.watch_list.length - 1 - per.watch_list.findLastIndex((r) => r[4]);
      for (let k = 0; k < back; k++) await page.keyboard.press("ArrowLeft");
      await expect(page.locator(READOUT)).toContainText(S.common.across_rule);
    });

    test("cards and the full list use the site's names, amounts in short reais, the same border on every card", async ({ page }) => {
      await openScreen(page, p, "lista");
      const labels = await (await page.request.get("/data/labels.json")).json();
      const key = p.lang === "pt" ? "label_pt" : "label_en";
      const names = new Set(Object.values(labels.modality_groups).flat().map((g) => g[key]));
      const borders = await page.locator("#lista .wl-card").evaluateAll((cs) => [...new Set(cs.map((c) => getComputedStyle(c).borderTopColor))]);
      expect(borders).toHaveLength(1);
      await openDetail(page, "lista", "todos");
      const rows = await page.locator("#lista .wl-table tbody tr").evaluateAll((rs) => rs.map((r) => ({
        credit: r.querySelector("th > span").textContent, value: r.children[2].textContent })));
      const cards = await page.locator("#lista .wl-card .wl-credit").allTextContents();
      for (const credit of [...rows.map((r) => r.credit), ...cards]) {
        const name = credit.split(", ")[0].replace(/ \(.*\)$/, "");
        expect(names.has(name), credit).toBe(true);
      }
      const S = await page.evaluate(strings);
      const less = S.lista.less_than_mi.split("{value}")[0];
      for (const r of rows) {
        expect(r.value, r.value).toMatch(new RegExp(`^(${less})?R\\$\\s[\\d.,]+\\s(mi|bi|tri|mn|bn|tn)$`));
      }
      expect(rows.some((r) => r.value.startsWith(less))).toBe(true);
    });

    test("the full list never shows a rise as zero: below 0,05 ponto it reads less than 0,1 ponto", async ({ page }) => {
      await openScreen(page, p, "lista");
      const att = await (await page.request.get("/data/attention.json")).json();
      const S = await page.evaluate(strings);
      await openDetail(page, "lista", "todos");
      const cells = await page.locator("#lista .wl-table tbody tr").evaluateAll((rs) => rs.map((r) => r.children[3].textContent));
      const byPos = [...att.cuts].sort((a, b) => a.position - b.position);
      expect(cells).toHaveLength(byPos.length);
      const below = S.lista.rise_below.split("{size}")[0];
      for (const [k, c] of byPos.entries()) {
        expect(cells[k], `position ${c.position}`).not.toMatch(/^[\u2212+]?0[.,]0$/);
        if (c.d > 0 && c.d < 0.05) expect(cells[k], `position ${c.position}`).toMatch(new RegExp(`^${below}0[.,]1\\s\\S+$`));
        else expect(cells[k], `position ${c.position}`).toMatch(/^[+\u2212]\d+[.,]\d$/);
      }
    });

    test("fits the window: kicker to caption on the desktop, title and chart together on the phone", async ({ page, isMobile }) => {
      for (const vp of isMobile ? [null, { width: 360, height: 740 }] : [null]) {
        if (vp) await page.setViewportSize(vp);
        await openScreen(page, p, "lista");
        await expectDrawn(page, "watchlist");
        await page.evaluate(() => document.getElementById("lista").scrollIntoView());
        const m = await page.evaluate(() => {
          const R = (s) => document.querySelector(s).getBoundingClientRect();
          const bar = R(".k-bar").bottom, k = R("#lista .k-kicker"), t = R("#lista [data-title]"), c = R('#lista [data-chart="watchlist"]');
          return { toCaption: R("#lista .k-caption").bottom - k.top, titleTop: t.top, chartBottom: c.bottom, chartH: c.height, bar, vh: innerHeight };
        });
        if (isMobile) {
          expect(m.titleTop).toBeGreaterThanOrEqual(m.bar);
          expect(m.chartBottom).toBeLessThanOrEqual(m.vh);
          expect(m.chartH / m.vh).toBeLessThanOrEqual(0.6);
        } else {
          expect(m.toCaption).toBeLessThanOrEqual(FIT);
        }
      }
    });

    test("the full list filters by state and pages", async ({ page }) => {
      const problems = watch(page);
      await openScreen(page, p, "lista");
      await openDetail(page, "lista", "todos");
      const list = page.locator("#lista .wl-list");
      await expect(list).toHaveAttribute("data-wired", "1");
      const shown = page.locator("#lista .wl-table tbody tr:not([hidden])");
      await expect(shown).toHaveCount(20);
      const total = await page.locator("#lista .wl-table tbody tr").count();
      const more = page.locator("#lista [data-more]");
      await expect(more).toBeVisible();
      await more.click();
      await expect(shown).toHaveCount(Math.min(40, total));
      const select = page.locator("#lista [data-uf-filter]");
      await expect(select).toBeVisible();
      const uf = await select.locator("option").nth(1).getAttribute("value");
      await select.selectOption(uf);
      const ufs = await shown.evaluateAll((rs) => [...new Set(rs.map((r) => r.dataset.uf))]);
      expect(ufs).toEqual([uf]);
      await select.selectOption("");
      await expect(shown).toHaveCount(20);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      expect(problems).toEqual([]);
    });

    test("the bridge follows the test against the draw and links to it with a 44 px target", async ({ page }) => {
      await openScreen(page, p, "lista");
      const facts = await (await page.request.get("/data/facts.json")).json();
      const S = await page.evaluate(strings);
      const verdict = facts.backtest.main.rule_minus_draw;
      await expect(page.locator("#lista .wl-bridge p")).toContainText(S.lista.bridge[`rule_${verdict}`]);
      const link = page.locator("#lista .wl-bridge a");
      await expect(link).toHaveAttribute("href", "#teste");
      expect((await link.boundingBox()).height).toBeGreaterThanOrEqual(44);
      await link.click();
      await expect(page).toHaveURL(/#teste$/);
    });

    test("fits the narrowest phone without overlapping labels", async ({ page }) => {
      await page.setViewportSize({ width: 360, height: 780 });
      await openScreen(page, p, "lista");
      await expectDrawn(page, "watchlist");
      expect(await page.evaluate(labelProblems)).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    });
  });
}
