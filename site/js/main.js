// Entry point: the top bar, the detail panels, links into closed panels (glossary links included), the
// table scroll cues and the lazy loading of the charts.
// Screen code lives in site/js/charts/<name>.js, loaded for each [data-chart="<name>"] element.
import { topBar, detailPanels, fitDetailButtons, openPanelFor, scrollCues, loadD3 } from "./lib.js";

// The top bar follows the screen in view: the last one whose kicker has passed the middle of the window
// (the empty gap above a kicker does not count, so the bar changes when the new screen's text arrives). The
// chapter index after the opening counts as chapter 1 (data-bar-for). On a phone the bar shows the brand
// while that kicker is still in view under the bar, and the step and question once it has gone under it.
const bar = topBar();
const marks = [...document.querySelectorAll("main section[data-chapter], main [data-bar-for]")]
  .map((m) => ({ id: m.dataset.barFor || m.id, start: m.querySelector(".k-kicker") || m }));
if (bar && marks.length) {
  let queued = false;
  const follow = () => {
    queued = false;
    const line = innerHeight / 2;
    let cur = marks[0];
    for (const m of marks) { if (m.start.getBoundingClientRect().top <= line) cur = m; else break; }
    bar.set(cur.id);
    const k = cur.start.getBoundingClientRect();
    bar.brand(k.bottom > bar.bar.getBoundingClientRect().bottom && k.top < innerHeight);
  };
  const queue = () => { if (!queued) { queued = true; requestAnimationFrame(follow); } };
  addEventListener("scroll", queue, { passive: true });
  addEventListener("resize", queue);
  follow();
}

// Detail buttons: one panel open at a time per screen; two columns on a phone.
detailPanels();
fitDetailButtons();
// Tables wider than their box get a "swipe for more" line and a fade on the right edge.
scrollCues();

// A link to something inside a closed detail (#calor, #mistura, or a #glossario-<term> link if the glossary
// entry ever sits in a closed panel) opens that detail first: on load, on a hash change, and on a click (a
// click on the hash already in the address bar fires no hashchange).
// A hash with a query ("#estado?uf=BA", from the map of chapter 5) is a jump to its section: no element
// has that id, so the browser does not scroll, and this does (the screen reads the query itself).
const targetOf = (hash) => {
  const id = decodeURIComponent(hash.slice(1));
  return id ? document.getElementById(id) : null;
};
const queryTarget = (hash) => {
  const id = decodeURIComponent(hash.slice(1));
  const q = id.indexOf("?");
  return q > 0 && !document.getElementById(id) ? document.getElementById(id.slice(0, q)) : null;
};
const openHash = (ev) => {
  const target = targetOf(location.hash);
  if (target && openPanelFor(target)) { requestAnimationFrame(() => target.scrollIntoView()); return; }
  const section = queryTarget(location.hash);
  if (!section) return;
  // On a hash change the move is smooth (unless reduced motion), as the map's own scroll to the chapter.
  const smooth = ev && !matchMedia("(prefers-reduced-motion: reduce)").matches;
  requestAnimationFrame(() => section.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: "start" }));
};
openHash();
addEventListener("hashchange", openHash);
document.addEventListener("click", (e) => {
  const a = e.target.closest?.("a[href*='#']");
  if (!a || a.origin !== location.origin || a.pathname !== location.pathname) return;
  const target = targetOf(a.hash);
  if (target && openPanelFor(target) && a.hash === location.hash) requestAnimationFrame(() => target.scrollIntoView());
});

// Charts are drawn when they come near the viewport; a chart inside a closed detail is drawn when the
// detail opens (a hidden element never intersects, so the observer waits for it).
const charts = [...document.querySelectorAll("[data-chart]")];
const lazy = new IntersectionObserver((entries) => {
  for (const e of entries) {
    if (!e.isIntersecting) continue;
    lazy.unobserve(e.target);
    const name = e.target.dataset.chart;
    Promise.all([loadD3(), import(`./charts/${name}.js`)])
      .then(([d3, mod]) => mod.render(e.target, d3))
      .catch((err) => { console.error(err); e.target.removeAttribute("aria-busy"); });
  }
}, { rootMargin: "600px 0px" });
charts.forEach((c) => lazy.observe(c));
