// Shared helpers for the browser tests (common.spec.mjs and one <screen>.spec.mjs per screen).
import { expect } from "@playwright/test";

export const PAGES = [
  { lang: "pt", path: "/", htmlLang: "pt-BR", other: "/en/" },
  { lang: "en", path: "/en/", htmlLang: "en", other: "/" },
];

// Collects console errors, page errors, failed requests and HTTP errors; expect it to stay empty.
export function watch(page) {
  const problems = [];
  page.on("console", (m) => { if (m.type() === "error") problems.push(`console: ${m.text()}`); });
  page.on("pageerror", (e) => problems.push(`page error: ${e.message}`));
  page.on("requestfailed", (r) => problems.push(`failed: ${r.url()} ${r.failure()?.errorText}`));
  page.on("response", (r) => { if (r.status() >= 400) problems.push(`HTTP ${r.status()}: ${r.url()}`); });
  return problems;
}

export async function scrollThrough(page) {
  const h = await page.evaluate(() => document.body.scrollHeight);
  for (let y = 0; y < h; y += 500) {
    await page.evaluate((yy) => window.scrollTo(0, yy), y);
    await page.waitForTimeout(60);
  }
}

// Opens the page on one screen (the browser scrolls to it, so its charts start loading).
export async function openScreen(page, p, id) {
  await page.goto(`${p.path}#${id}`, { waitUntil: "networkidle" });
  await page.locator(`#${id}`).scrollIntoViewIfNeeded();
}

// Waits until a chart module has drawn into [data-chart="<name>"].
export async function expectDrawn(page, name) {
  const chart = page.locator(`[data-chart="${name}"]`);
  await chart.scrollIntoViewIfNeeded();
  await expect(chart, name).not.toHaveAttribute("aria-busy", "true", { timeout: 15_000 });
  await expect(chart.locator("svg").first(), name).toBeVisible();
}

// Opens a detail panel of a screen ("tabela", "fonte", "calor"...) and checks it is the open one.
export async function openDetail(page, screenId, detailId) {
  const btn = page.locator(`#${screenId}-${detailId}-btn`);
  await btn.scrollIntoViewIfNeeded();
  await btn.click();
  await expect(btn).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator(`#${screenId}-${detailId}`)).toBeVisible();
}

// Scrolls through the page and waits until every chart in view has drawn (charts in closed panels wait).
export async function drawAll(page) {
  await scrollThrough(page);
  await page.waitForFunction(() => [...document.querySelectorAll("[data-chart]")]
    .filter((c) => c.offsetParent).every((c) => !c.hasAttribute("aria-busy")), null, { timeout: 20_000 });
  await page.waitForTimeout(300);
}
