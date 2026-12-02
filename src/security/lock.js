import { html, raw } from "../lib/dom.js";
import { ringMarkup } from "../ui/ring.js";

const CHECK_MS = 250;
const TAMPER_DEBOUNCE_MS = 3000;
const WARNING_MS = 6000;
const GUARDED = ["#app", "#login"];
const DEVTOOLS_HIDE_CLASS = "__web-inspector-hide-shortcut__";

const FORCED_STYLE = [
  ["position", "fixed"],
  ["inset", "0px"],
  ["display", "flex"],
  ["visibility", "visible"],
  ["opacity", "1"],
  ["z-index", "2147483647"],
  ["transform", "none"],
  ["filter", "none"],
  ["clip-path", "none"],
  ["pointer-events", "auto"],
];

const specKey = (spec) => JSON.stringify([spec.kind, spec.title, spec.text, spec.meta, spec.action?.label]);

/**
 * Full-screen lock for pause, waiting and the end screen. While a lock is shown it is
 * kept attached, visible and on top; the rest of the page is inert. Hard locks report
 * every attempt to remove or hide them.
 */
export class LockScreen {
  #spec = null;
  #el = null;
  #markup = "";
  #observer;
  #timer = null;
  #lastTamper = 0;
  #warnUntil = 0;
  #onTamper;

  constructor({ onTamper } = {}) {
    this.#onTamper = onTamper;
    this.#observer = new MutationObserver(() => this.#verify());
  }

  get active() {
    return this.#spec != null;
  }

  get hard() {
    return Boolean(this.#spec?.hard);
  }

  get kind() {
    return this.#spec?.kind ?? null;
  }

  show(spec) {
    const changed = !this.#spec || specKey(this.#spec) !== specKey(spec);
    this.#spec = spec;
    if (changed || !this.#el) this.#render();
    this.#engage();
  }

  hide() {
    if (!this.#spec) return;
    this.#spec = null;
    this.#observer.disconnect();
    clearInterval(this.#timer);
    this.#timer = null;
    this.#el?.remove();
    document.body.classList.remove("is-locked");
    for (const child of document.body.children) child.inert = false;
  }

  #render() {
    const spec = this.#spec;
    const el = (this.#el ??= document.createElement("div"));
    el.className = "lock";
    el.dataset.kind = spec.kind;
    el.dataset.tone = spec.tone ?? "plain";
    el.setAttribute("role", "alertdialog");
    el.setAttribute("aria-live", "assertive");
    el.setAttribute("aria-label", spec.title);
    el.setAttribute("translate", "no");
    const warning = spec.hard && Date.now() < this.#warnUntil;
    el.innerHTML = String(
      html`<div class="lock-in">
        <svg class="ring" viewBox="0 0 44 44" aria-hidden="true">${raw(ringMarkup())}</svg>
        <h1>${spec.title}</h1>
        ${spec.text ? html`<p>${spec.text}</p>` : ""}
        ${spec.meta?.length ? html`<div class="meta">${spec.meta.map((item) => html`<span>${item}</span>`)}</div>` : ""}
        ${warning ? html`<span class="warning">Forsøget på at fjerne skærmen er registreret</span>` : ""}
        ${spec.action ? html`<button class="btn lg" type="button" data-action>${spec.action.label}</button>` : ""}
      </div>`,
    );
    el.querySelector("[data-action]")?.addEventListener("click", () => this.#spec?.action?.run());
    this.#applyStyle();
    this.#markup = el.innerHTML;
  }

  #applyStyle() {
    const el = this.#el;
    el.hidden = false;
    el.classList.remove(DEVTOOLS_HIDE_CLASS);
    for (const [property, value] of FORCED_STYLE) el.style.setProperty(property, value, "important");
  }

  #styleIntact() {
    const { style } = this.#el;
    return FORCED_STYLE.every(
      ([property, value]) =>
        style.getPropertyValue(property) === value && style.getPropertyPriority(property) === "important",
    );
  }

  #engage() {
    const { body } = document;
    if (body.lastElementChild !== this.#el) body.append(this.#el);
    body.classList.add("is-locked");
    for (const child of body.children) if (child !== this.#el) child.inert = true;
    this.#observer.disconnect();
    this.#observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      characterData: true,
    });
    this.#timer ??= setInterval(() => this.#verify(), CHECK_MS);
  }

  #verify() {
    if (!this.#spec || !this.#el) return;
    const { body } = document;
    const el = this.#el;
    let tampered = false;

    if (!el.isConnected) tampered = true;
    if (
      el.hidden ||
      !el.classList.contains("lock") ||
      el.classList.contains(DEVTOOLS_HIDE_CLASS) ||
      el.dataset.kind !== this.#spec.kind ||
      !this.#styleIntact()
    ) {
      tampered = true;
      el.className = "lock";
      el.dataset.kind = this.#spec.kind;
      el.dataset.tone = this.#spec.tone ?? "plain";
      this.#applyStyle();
    }
    if (el.innerHTML !== this.#markup) this.#render();
    if (!body.classList.contains("is-locked")) {
      tampered = true;
      body.classList.add("is-locked");
    }
    for (const selector of GUARDED) {
      const guarded = document.querySelector(selector);
      if (guarded && !guarded.inert) tampered = true;
    }
    if (body.lastElementChild !== el) body.append(el);
    for (const child of body.children) if (child !== el && !child.inert) child.inert = true;

    if (tampered) this.#tamper();
  }

  #tamper() {
    if (!this.#spec?.hard) return;
    const now = Date.now();
    if (now - this.#lastTamper > TAMPER_DEBOUNCE_MS) this.#onTamper?.(this.#spec.kind);
    this.#lastTamper = now;
    this.#warnUntil = now + WARNING_MS;
    this.#render();
    setTimeout(() => {
      if (this.#spec && Date.now() >= this.#warnUntil) this.#render();
    }, WARNING_MS + 50);
  }
}
