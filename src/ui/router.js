import { $, $$ } from "../lib/dom.js";

const ROUTES = ["spil", "scoreboard", "panel"];

export function currentRoute() {
  const hash = location.hash.slice(1);
  return ROUTES.includes(hash) ? hash : "spil";
}

export function showRoute(route) {
  for (const name of ROUTES) {
    $(`#tab-${name}`).setAttribute("aria-selected", String(name === route));
    $(`#view-${name}`).hidden = name !== route;
  }
}

export function navigate(route) {
  if (currentRoute() === route && location.hash === `#${route}`) {
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  } else {
    location.hash = route;
  }
}

export function bindTabs() {
  for (const tab of $$(".tabs [data-route]")) {
    tab.addEventListener("click", () => navigate(tab.dataset.route));
  }
}
