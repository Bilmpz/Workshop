import { $, html } from "../lib/dom.js";
import { formatDuration } from "../lib/format.js";

const CONFIRM_MS = 4000;

/** Name, points, active-time clock and sign-out in the top bar. */
export class Header {
  constructor({ session }) {
    this.session = session;
    this.el = $("#me");
    this.confirming = false;
    this.el.addEventListener("click", (event) => {
      if (event.target.closest("[data-logout]")) this.logout();
    });
  }

  render() {
    const { session } = this;
    if (!session.signedIn) {
      this.el.innerHTML = '<a class="btn primary sm" href="#spil">Log ind og spil</a>';
      return;
    }
    const { player, progress } = session;
    this.el.innerHTML = String(
      html`<b>${player.name}</b>
        <span class="pts">${progress.total} p</span>
        <span class="clock" title="Aktiv spilletid. Uret står stille under pause og mens du venter."></span>
        <button type="button" class="btn quiet sm" data-logout>
          ${this.confirming ? "Bekræft: log ud" : "Log ud"}
        </button>`,
    );
    this.tick();
  }

  tick() {
    const clock = this.el.querySelector(".clock");
    if (!clock || !this.session.signedIn) return;
    const { clock: timer } = this.session.progress;
    clock.textContent = formatDuration(timer.elapsed());
    clock.dataset.running = String(timer.running);
  }

  logout() {
    if (!this.confirming) {
      this.confirming = true;
      this.render();
      setTimeout(() => {
        this.confirming = false;
        this.render();
      }, CONFIRM_MS);
      return;
    }
    this.confirming = false;
    this.session.logout("logout");
  }
}
