// Chapter 8, lista: the full list of "Ver os N grupos", written by the template. This module only adds
// the state filter and the paging ("Mostrar mais"), so the list still shows whole without JavaScript.
// main.js loads it when the detail panel opens (a hidden element never comes into view).
import { S, fmt, fill, ready } from "../lib.js";

const T = S.lista;
const PAGE = 20;          // rows per page; styles/screens/lista.css hides the same number until this runs

export async function render(el) {
  const rows = [...el.querySelectorAll(".wl-table tbody tr")];
  const filter = el.querySelector("[data-filter]");
  const select = el.querySelector("[data-uf-filter]");
  const more = el.querySelector("[data-more]");
  const moreText = el.querySelector("[data-more-text]");
  const status = el.querySelector("[data-status]");
  let limit = PAGE;

  const show = (announce) => {
    const uf = select?.value || "";
    const list = rows.filter((r) => !uf || r.dataset.uf === uf);
    const visible = new Set(list.slice(0, limit));
    for (const r of rows) r.hidden = !visible.has(r);
    const rest = list.length - visible.size;
    more.hidden = rest <= 0;
    if (rest > 0) {
      moreText.textContent = rest === 1 ? T.more_one
        : rest <= PAGE ? fill(T.more_rest, { rest: fmt.int(rest) })
          : fill(T.more, { page: fmt.int(PAGE), rest: fmt.int(rest) });
    }
    if (announce && status) status.textContent = fill(T.shown, { shown: fmt.int(visible.size), n: fmt.int(list.length) });
  };

  if (filter && select) {
    filter.hidden = false;
    select.addEventListener("change", () => { limit = PAGE; show(true); });
  }
  more.addEventListener("click", () => {
    const before = rows.filter((r) => !r.hidden).length;
    limit += PAGE;
    show(true);
    // When the last page hides the button, focus moves to the first new row instead of being lost.
    const th = rows.filter((r) => !r.hidden)[before]?.querySelector("th");
    if (more.hidden && th) { th.setAttribute("tabindex", "-1"); th.focus({ preventScroll: true }); }
  });
  show(false);
  el.dataset.wired = "1";
  ready(el);
}
