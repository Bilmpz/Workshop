import { $ } from "../lib/dom.js";

const NOTICES = {
  "new-round": "Der er startet en ny runde. Log ind igen.",
  reset: "Runden er nulstillet. Log ind igen.",
  removed: "Underviseren har fjernet dig fra spillet. Log ind igen.",
};

export class LoginForm {
  constructor({ session, onLogin = null }) {
    this.session = session;
    this.form = $("#login-form");
    this.input = $("#name");
    this.error = $("#login-error");
    this.notice = $("#login-notice");
    this.button = $("#login-button");

    this.form.addEventListener("submit", async (event) => {
      event.preventDefault();
      this.button.disabled = true;
      const result = await session.login(this.input.value);
      this.button.disabled = false;
      if (result.error) {
        this.error.textContent = result.error;
        this.error.hidden = false;
        return;
      }
      this.error.hidden = true;
      this.input.value = "";
      this.showNotice(null);
      onLogin?.();
    });
  }

  showNotice(reason) {
    const text = NOTICES[reason] ?? "";
    this.notice.textContent = text;
    this.notice.hidden = !text;
  }

  focus() {
    setTimeout(() => this.input.focus({ preventScroll: true }), 0);
  }
}
