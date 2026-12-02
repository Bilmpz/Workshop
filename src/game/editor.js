import { highlight } from "./highlight.js";
import { countLines } from "./scoring.js";

/** A textarea with a highlighted mirror, line numbers and a few editor keys. */
export class CodeEditor {
  constructor({ textarea, mirror, gutter, counter, onInput, onRun, canEdit }) {
    this.textarea = textarea;
    this.mirror = mirror;
    this.gutter = gutter;
    this.counter = counter;
    this.onInput = onInput;
    this.onRun = onRun;
    this.canEdit = canEdit;
    this.par = 0;

    textarea.addEventListener("input", () => this.refresh(true));
    textarea.addEventListener("scroll", () => this.syncScroll());
    textarea.addEventListener("keydown", (event) => this.handleKey(event));
    textarea.addEventListener("beforeinput", (event) => {
      if (!this.canEdit()) event.preventDefault();
    });
  }

  get value() {
    return this.textarea.value;
  }

  load(code, par) {
    this.par = par;
    this.textarea.value = code;
    this.textarea.scrollTop = 0;
    this.refresh(false);
  }

  focus() {
    this.textarea.focus();
  }

  refresh(changed) {
    const code = this.textarea.value;
    this.mirror.innerHTML = `${highlight(code)}\n `;
    this.gutter.textContent = `${Array.from({ length: code.split("\n").length }, (_, i) => i + 1).join("\n")}\n `;
    const lines = countLines(code);
    this.counter.innerHTML = `<b class="${lines > this.par ? "over" : ""}">${lines}</b> linjer · par ${this.par}`;
    this.syncScroll();
    if (changed) this.onInput?.(code);
  }

  syncScroll() {
    this.mirror.scrollTop = this.textarea.scrollTop;
    this.mirror.scrollLeft = this.textarea.scrollLeft;
    this.gutter.scrollTop = this.textarea.scrollTop;
  }

  replaceSelection(text, start = this.textarea.selectionStart, end = this.textarea.selectionEnd) {
    this.textarea.setRangeText(text, start, end, "end");
    this.refresh(true);
  }

  handleKey(event) {
    const ta = this.textarea;
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
      event.preventDefault();
      this.onRun?.();
      return;
    }
    if (!this.canEdit()) return;
    if (event.key === "Tab" && !event.shiftKey) {
      event.preventDefault();
      this.replaceSelection("  ");
      return;
    }
    const before = ta.value.slice(0, ta.selectionStart);
    const lineStart = before.lastIndexOf("\n") + 1;
    const line = before.slice(lineStart);
    if (event.key === "Enter" && !event.altKey && !event.shiftKey) {
      let indent = line.match(/^\s*/)?.[0] ?? "";
      if (/\{\s*$/.test(line)) indent += "  ";
      event.preventDefault();
      this.replaceSelection(`\n${indent}`);
      return;
    }
    if (event.key === "}" && /^\s{2,}$/.test(line)) {
      event.preventDefault();
      this.replaceSelection(`${line.slice(2)}}`, lineStart, ta.selectionEnd);
    }
  }

  insert(text) {
    if (!this.canEdit()) return;
    const ta = this.textarea;
    const before = ta.value.slice(0, ta.selectionStart);
    const line = before.slice(before.lastIndexOf("\n") + 1);
    const indent = /^\s*$/.test(line) ? line : (line.match(/^\s*/)?.[0] ?? "");
    const body = text
      .split("\n")
      .map((part, i) => (i ? indent + part : part))
      .join("\n");
    const multiline = text.includes("\n") || text.endsWith(";");
    ta.focus();
    this.replaceSelection(body + (multiline ? `\n${indent}` : ""));
  }

  setReadOnly(readOnly) {
    this.textarea.readOnly = readOnly;
  }
}
