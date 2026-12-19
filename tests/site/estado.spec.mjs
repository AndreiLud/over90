// Screen estado (chapter 6): one state in red against Brazil in grey, picked in the kicker, from the map of
// chapter 5 (hash "#estado?uf=XX" or the event "over90:state"), with the smoothing switch under the chart.
import { test, expect } from "@playwright/test";
import { PAGES, watch, openScreen, expectDrawn, openDetail } from "./helpers.mjs";

const svg = (page) => page.locator('#estado [data-chart="state"] svg');
const texts = (page) => page.evaluate(() => JSON.parse(document.querySelector("[data-estado-data]").textContent));
const strings = (page) => page.evaluate(() => JSON.parse(document.getElementById("strings").textContent));
const shownUf = (page) => svg(page).getAttribute("data-uf");
const pick = async (page, uf) => {
  await page.locator("#estado [data-uf-select]").selectOption(uf);
  await expect(svg(page)).toHaveAttribute("data-uf", uf);
};
// The fit rule: kicker to the bottom of the detail buttons within a 900 px window under the 48 px bar,
// 16 px to spare; on the phone the title and the chart in one window, the chart at most 60% of its height.
const FIT = 836;
// Colours as the browser paints them (styles/base.css: --c-subject for the series the title talks about,
// --ink-2 for the muted line, --c-ref for the reference level, --context for the zero line).
const RGB = { state: "rgb(199, 85, 48)", br: "rgb(87, 83, 75)", ref: "rgb(143, 139, 132)", context: "rgb(207, 200, 186)",
  paper: "rgb(245, 242, 235)" };

for (const p of PAGES) {
  test.describe(`estado ${p.lang}`, () => {
    test("draws the state against Brazil, with its table", async ({ page }) => {
      const problems = watch(page);
      await openScreen(page, p, "estado");
      await expectDrawn(page, "state");
      const T = await texts(page);
      await expect(svg(page)).toHaveAttribute("data-uf", T.default);
      for (const k of ["end-state", "end-br", "ago", "pre", "pre-key", "pre-line"]) await expect(svg(page).locator(`[data-k="${k}"]`)).toHaveCount(1);
      await expect(svg(page).locator('[data-series="state"]')).toHaveCount(1);
      await expect(svg(page).locator('[data-series="br"]')).toHaveCount(1);
      await expect(svg(page).locator(".k-ruler .k-hatch")).toHaveCount(1);
      await openDetail(page, "estado", "tabela");
      const table = page.locator('#estado [data-table-for="state"] table');
      await expect(table).toBeVisible();
      await expect(table.locator("thead th").nth(1)).toHaveText(T.states[T.default].name);
      expect(problems).toEqual([]);
    });

    test("each line keeps its colour and form: the state red and thick, Brazil thin, the average light and solid", async ({ page }) => {
      await openScreen(page, p, "estado");
      await expectDrawn(page, "state");
      const look = async () => svg(page).evaluate((s) => {
        const cs = (e) => getComputedStyle(e);
        const of = (e) => ({ stroke: cs(e).stroke, fill: cs(e).fill, dash: cs(e).strokeDasharray, width: parseFloat(cs(e).strokeWidth),
          opacity: parseFloat(cs(e).strokeOpacity) });
        const q = (sel) => s.querySelector(sel);
        return { time: s.classList.contains("k-time"), state: of(q('path[data-series="state"]')), br: of(q('path[data-series="br"]')),
          ref: of(q('[data-k="pre-line"]')), refKey: of(q('[data-k="pre-key"]')), dotState: of(q('[data-k="dot-state"]')),
          dotBr: of(q('[data-k="dot-br"]')), ago: of(q('[data-k="ago-dot"]')), grid: of(q(".k-grid")), zero: of(q(".k-baseline")) };
      });
      for (const uf of [null, "TO", "DF"]) {
        if (uf) await pick(page, uf);
        const l = await look();
        // A time chart: the grid almost invisible, the zero line in the context tone.
        expect(l.time, uf).toBe(true);
        expect(l.grid.opacity, uf).toBeLessThan(0.5);
        expect(l.zero.stroke, uf).toBe(RGB.context);
        // The state is the series the title talks about: red, solid, the thickest line; Brazil thinner, solid,
        // in secondary ink; the pre-pandemic average solid (dashes and dots name series on this site), the
        // thinnest and lighter than both.
        expect([l.state.stroke, l.br.stroke, l.ref.stroke, l.refKey.stroke], uf).toEqual([RGB.state, RGB.br, RGB.ref, RGB.ref]);
        expect([l.state.dash, l.br.dash, l.ref.dash, l.refKey.dash], uf).toEqual(["none", "none", "none", "none"]);
        expect(l.state.width, uf).toBeGreaterThan(l.br.width);
        expect(l.br.width, uf).toBeGreaterThan(l.ref.width);
        expect(l.state.width, uf).toBeLessThanOrEqual(2);
        // End dots in the colour of their line, with a paper ring; the year-ago circle hollow on the red line.
        expect([l.dotState.fill, l.dotBr.fill, l.dotState.stroke], uf).toEqual([RGB.state, RGB.br, RGB.paper]);
        expect([l.ago.fill, l.ago.stroke], uf).toEqual([RGB.paper, RGB.state]);
      }
      // The readout keys repeat the lines: both solid, red and thicker for the state, secondary ink for Brazil.
      const keys = await page.locator('#estado [data-readout-for="state"] .k-key').evaluateAll((ks) => ks.map((k) =>
        ({ extra: [...k.classList].filter((c) => c !== "k-key").join(" "), color: getComputedStyle(k).borderTopColor })));
      expect(keys).toEqual([{ extra: "k-key-hi", color: RGB.state }, { extra: "", color: RGB.br }]);
      // The words that describe the lines say what the chart shows: no dashed average any more.
      const S = await strings(page);
      const how = await page.locator("#estado-ler").textContent();
      for (const t of [S.estado.chart_label, how]) expect(t).not.toMatch(/tracejad|dashed/i);
    });

    test("the picker sits before the title, in alphabetical order, and redraws the screen", async ({ page }) => {
      const problems = watch(page);
      await openScreen(page, p, "estado");
      await expectDrawn(page, "state");
      const order = await page.evaluate(() => {
        const s = document.querySelector("#estado [data-uf-select]");
        const t = document.querySelector("#estado [data-uf-title]");
        return { before: !!(s.compareDocumentPosition(t) & Node.DOCUMENT_POSITION_FOLLOWING),
          names: [...s.options].map((o) => o.textContent) };
      });
      expect(order.before).toBe(true);
      const at = (n) => order.names.indexOf(n);
      expect(order.names).toHaveLength(27);
      expect(at("Pará")).toBeLessThan(at("Paraíba"));
      expect(at("Paraíba")).toBeLessThan(at("Paraná"));
      expect(at("Santa Catarina")).toBeLessThan(at("São Paulo"));
      expect(at("São Paulo")).toBeLessThan(at("Sergipe"));
      const T = await texts(page);
      await pick(page, "BA");
      await expect(page.locator("#estado [data-uf-title]")).toHaveText(T.states.BA.title);
      await expect(page.locator("#estado [data-uf-support]")).toHaveText(T.states.BA.support);
      await expect(page.locator('#estado [data-readout-for="state"]')).toContainText("Bahia");
      expect(await page.evaluate(() => location.hash)).toBe("#estado?uf=BA");
      // The paragraph of "Como ler" on the year-ago circle and the shared note follow the state.
      await expect(page.locator("#estado [data-uf-how]")).toHaveText(T.states.BA.how);
      const S = await strings(page);
      await expect(page.locator('#estado [data-note="gradual"]'))
        .toHaveText(T.states.BA.gradual === "rise" ? S.common.note_gradual : S.common.note_gradual_change);
      expect(problems).toEqual([]);
    });

    test("the title names each state with its own preposition", async ({ page }) => {
      await openScreen(page, p, "estado");
      const T = await texts(page);
      const starts = p.lang === "pt"
        ? { TO: "No Tocantins,", BA: "Na Bahia,", RJ: "No Rio de Janeiro,", AC: "No Acre,", PA: "No Pará,", DF: "No Distrito Federal,",
          SP: "Em São Paulo,", GO: "Em Goiás,", MG: "Em Minas Gerais,", PB: "Na Paraíba,", MT: "Em Mato Grosso,", MS: "Em Mato Grosso do Sul," }
        : { TO: "In Tocantins,", BA: "In Bahia,", SP: "In São Paulo,", DF: "In the Federal District," };
      for (const [uf, start] of Object.entries(starts)) expect(T.states[uf].title.startsWith(start), uf).toBe(true);
      for (const s of Object.values(T.states)) {
        expect(s.title + s.support + s.how).not.toMatch(/[\u2013\u2014]|p\.p\.|\{/);
      }
    });

    test("states that show the same change get the same words for their position", async ({ page }) => {
      await openScreen(page, p, "estado");
      const T = await texts(page);
      const data = await page.evaluate(async () => (await fetch("/data/states.json")).json());
      // The clause after Brazil's change: "e só 6 estados tiveram alta menor" / "and only 6 states had a smaller rise".
      const clause = (uf) => T.states[uf].support.split(/\(\S+ [+\u2212]?\d+[.,]\d\)/).at(-1);
      const shown = (uf) => Math.round(data.states[uf].Total.d * 10);
      const ufs = Object.keys(T.states);
      let pairs = 0;
      for (const a of ufs) for (const b of ufs) {
        if (a < b && shown(a) === shown(b)) { expect(clause(a), `${a} ${b}`).toBe(clause(b)); pairs++; }
      }
      expect(pairs).toBeGreaterThan(0);
      if (shown("SP") === shown("RJ")) expect(clause("SP")).toBe(clause("RJ"));
    });

    test("the support links its unit to the glossary, also after a pick", async ({ page }) => {
      const problems = watch(page);
      await openScreen(page, p, "estado");
      await expectDrawn(page, "state");
      const link = page.locator("#estado [data-uf-support] a.k-term");
      await expect(link).toHaveCount(1);
      await expect(link).toHaveAttribute("href", "#glossario-ponto");
      expect(await page.locator("#glossario-ponto").count()).toBe(1);
      await pick(page, "TO");
      await expect(link).toHaveCount(1);
      await expect(link).toHaveAttribute("href", "#glossario-ponto");
      expect(problems).toEqual([]);
    });

    test("a state from the map: the hash on arrival, then a hash change and the event", async ({ page }) => {
      const problems = watch(page);
      await page.goto(`${p.path}#estado?uf=TO`, { waitUntil: "networkidle" });
      // main.js scrolls to the chapter of that hash (no element has its id), so the chart loads with the state.
      await expectDrawn(page, "state");
      await expect(svg(page)).toHaveAttribute("data-uf", "TO");
      await expect(page.locator("#estado [data-uf-select]")).toHaveValue("TO");
      const T = await texts(page);
      await expect(page.locator("#estado [data-uf-title]")).toHaveText(T.states.TO.title);
      await page.evaluate(() => { location.hash = "estado?uf=PB"; });
      await expect.poll(() => shownUf(page)).toBe("PB");
      await page.evaluate(() => document.dispatchEvent(new CustomEvent("over90:state", { detail: { uf: "RS", from: "estados" } })));
      await expect.poll(() => shownUf(page)).toBe("RS");
      await expect(page.locator("#estado [data-uf-select]")).toHaveValue("RS");
      expect(problems).toEqual([]);
    });

    test("the smoothing switch sits under the chart and smooths both lines", async ({ page }) => {
      const problems = watch(page);
      await openScreen(page, p, "estado");
      await expectDrawn(page, "state");
      const toggle = page.locator('#estado [data-ma="state"]');
      const [chartBox, toggleBox] = [await svg(page).boundingBox(), await toggle.boundingBox()];
      expect(toggleBox.y).toBeGreaterThan(chartBox.y + chartBox.height - 1);
      await toggle.check();
      await expect(svg(page)).toHaveAttribute("data-smooth", "1");
      await expect(svg(page).locator('[data-series="state-raw"]')).toHaveCount(1);
      await expect(svg(page).locator('[data-k="ma-note"]')).toHaveCount(1);
      await expect(svg(page).locator('[data-k="ago"]')).toHaveCount(0);
      await toggle.uncheck();
      await expect(svg(page)).toHaveAttribute("data-smooth", "0");
      expect(problems).toEqual([]);
    });

    test("the reading line follows a tap or the keyboard", async ({ page, isMobile }) => {
      const problems = watch(page);
      await openScreen(page, p, "estado");
      await expectDrawn(page, "state");
      const when = page.locator('#estado [data-readout-for="state"] .k-ro-when');
      const last = await when.textContent();
      if (isMobile) {
        await svg(page).evaluate((s) => s.scrollIntoView({ block: "center" }));
        const b = await svg(page).boundingBox();
        await page.touchscreen.tap(b.x + b.width * 0.4, b.y + b.height * 0.3);
      } else {
        await svg(page).focus();
        await page.keyboard.press("Home");
      }
      await expect(when).not.toHaveText(last);
      expect(problems).toEqual([]);
    });

    test("a 12-month change that crosses the accounting rule says so in the reading", async ({ page }) => {
      await openScreen(page, p, "estado");
      await expectDrawn(page, "state");
      const S = await strings(page);
      const rows = page.locator('#estado [data-readout-for="state"] .k-ro-note');
      await svg(page).focus();
      await page.keyboard.press("End");
      await expect(rows.first()).not.toContainText(S.common.across_rule);
      // Ten months back from the latest month (out/2026) is dez/2025, inside the first year of the rule.
      for (let k = 0; k < 10; k++) await page.keyboard.press("ArrowLeft");
      await expect(rows).toHaveCount(2);
      for (const r of await rows.all()) await expect(r).toContainText(S.common.across_rule);
      await page.keyboard.press("End");
      await expect(rows.first()).not.toContainText(S.common.across_rule);
    });

    test("the key of the pre-pandemic average keeps one place for every state", async ({ page }) => {
      await openScreen(page, p, "estado");
      await expectDrawn(page, "state");
      const where = () => svg(page).evaluate((s) => {
        const t = s.querySelector('[data-k="pre"]'), line = s.querySelector('[data-k="pre-line"]');
        return { x: t.getAttribute("x"), y: t.getAttribute("y"), h: s.viewBox.baseVal.height, under: +t.getAttribute("y") > +line.getAttribute("y1") };
      });
      const first = await where();
      for (const uf of ["TO", "SC", "DF", "RN"]) {
        await pick(page, uf);
        const w = await where();
        expect(w, uf).toEqual({ ...first, under: w.under });
      }
    });

    test("no label overlaps another or leaves the chart, and no dash in the text", async ({ page }) => {
      await openScreen(page, p, "estado");
      await expectDrawn(page, "state");
      for (const uf of ["SP", "TO", "PB", "MG", "DF", "RN", "SC"]) {
        await pick(page, uf);
        const bad = await svg(page).evaluate((s) => {
          const sb = s.getBoundingClientRect();
          const r = [...s.querySelectorAll("text[data-k]")].map((t) => ({ k: t.dataset.k, b: t.getBoundingClientRect() }));
          const out = r.filter((x) => x.b.left < sb.left - 1 || x.b.right > sb.right + 1).map((x) => `outside ${x.k}`);
          for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++) {
            const a = r[i].b, c = r[j].b;
            if (a.left < c.right - 0.5 && c.left < a.right - 0.5 && a.top < c.bottom - 0.5 && c.top < a.bottom - 0.5) out.push(`${r[i].k} X ${r[j].k}`);
          }
          return out;
        });
        expect(bad, uf).toEqual([]);
      }
      expect(await page.locator("#estado").innerText()).not.toMatch(/[\u2013\u2014]/);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    });

    test("fits the window: kicker to buttons on the desktop, title and chart on the phone", async ({ page, isMobile }) => {
      await openScreen(page, p, "estado");
      await expectDrawn(page, "state");
      await expect(page.locator('#estado [data-note="estado"]')).toHaveCount(0);
      // The default state and the two longest titles.
      for (const uf of [null, "RN", "MS"]) {
        if (uf) await pick(page, uf);
        const m = await page.evaluate(() => {
          const q = (s) => document.querySelector(s).getBoundingClientRect();
          const k = q("#estado .k-kicker"), t = q("#estado [data-uf-title]"), c = q('#estado [data-chart="state"] svg');
          return { buttons: Math.round(q("#estado .k-more").bottom - k.top), titleAndChart: Math.round(c.bottom - t.top),
            room: innerHeight - q(".k-bar").height, chart: c.height / innerHeight };
        });
        if (isMobile) {
          expect(m.titleAndChart, uf || "default").toBeLessThanOrEqual(m.room);
          expect(m.chart, uf || "default").toBeLessThanOrEqual(0.6);
        } else {
          expect(m.buttons, uf || "default").toBeLessThanOrEqual(FIT);
        }
      }
    });
  });
}
