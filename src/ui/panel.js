import { config } from "../config.js";
import { LEVELS, LEVEL_COUNT } from "../content/levels.js";
import { PlayerState } from "../game/player-state.js";
import { $, html, raw } from "../lib/dom.js";
import { clockTime, formatDuration, minutesSince, parseTime, timeAgo } from "../lib/format.js";
import { localStore } from "../lib/storage.js";
import { BackendError } from "../net/backend.js";
import { roomStatus } from "./screens.js";

const ADMIN_KEY = "route-eu.v2.admin";
const CONFIRM_MS = 4000;
const STATUS_ORDER = { stuck: 0, playing: 1, waiting: 2, inactive: 3, done: 4 };

const PROBLEMS = {
  forbidden: "Forkert PIN-kode. Prøv igen.",
  locked: "For mange forkerte PIN-koder fra dette netværk. Vent 10 minutter.",
  network: "Kunne ikke kontakte databasen. Prøv igen.",
  ended: "Spillet er afsluttet. Genoptag det først.",
  all_open: "Alle baner er allerede åbne.",
};

const levelAt = (number) => LEVELS[Math.min(LEVEL_COUNT - 1, Math.max(0, (number || 1) - 1))];

function statusOf(row, state, room, now) {
  const frontier = state.frontier();
  if (frontier >= LEVEL_COUNT) return ["done", "Færdig"];
  if (!room.unlocked) return ["waiting", "Klar"];
  if (frontier >= room.unlocked) return ["waiting", "Venter"];
  const sinceActive = (now - parseTime(row.updated_at)) / 60000;
  const onLevel = (now - parseTime(row.level_started_at ?? row.updated_at)) / 60000;
  if ((row.attempts ?? 0) >= 6 || onLevel > 6) return ["stuck", "Sidder fast"];
  if (sinceActive > 4) return ["inactive", "Inaktiv"];
  return ["playing", "I gang"];
}

function flagsOf(row) {
  const f = row.flags ?? {};
  const flags = [];
  if (f.lock) flags.push({ text: `Prøvede at omgå pausen ×${f.lock}`, level: "bad" });
  if (f.away)
    flags.push({ text: `Forlod spillet ×${f.away} (${formatDuration(f.awayMs ?? 0)})`, level: "warn" });
  return flags;
}

/** Teacher panel: PIN gate, game controls and the live list of players. */
export class Panel {
  constructor({ backend, onChange }) {
    this.backend = backend;
    this.onChange = onChange;
    this.token = null;
    this.confirming = null;
    this.confirmTimer = null;
    this.working = false;
    this.el = {
      gate: $("#gate"),
      body: $("#panel-body"),
      pinForm: $("#pin-form"),
      pin: $("#pin"),
      pinError: $("#pin-error"),
      pinButton: $("#pin-button"),
      mode: $("#mode-line"),
      state: $("#control-state"),
      detail: $("#control-detail"),
      message: $("#panel-message"),
      unlock: $("#unlock-button"),
      pause: $("#pause-button"),
      end: $("#end-button"),
      strip: $("#level-strip"),
      stats: $("#stats"),
      players: $("#players"),
      empty: $("#players-empty"),
      link: $("#link-text"),
      copy: $("#copy-link"),
      clear: $("#clear-round"),
    };
    this.bind();
    this.resume();
  }

  get isAdmin() {
    return Boolean(this.token);
  }

  bind() {
    const { el, backend } = this;
    el.pinForm.addEventListener("submit", (event) => {
      event.preventDefault();
      const pin = el.pin.value.trim();
      if (pin) this.signIn(pin);
    });
    $("#lock-panel").addEventListener("click", () => this.signOut());

    el.unlock.addEventListener("click", () => {
      const { unlocked } = backend.state.room;
      if (unlocked >= LEVEL_COUNT) return;
      const level = unlocked + 1;
      this.act("unlock", level === 1 ? "Spillet er startet. Bane 1 er åben." : `Bane ${level} er låst op.`);
    });
    el.pause.addEventListener("click", () => {
      this.act(backend.state.room.paused ? "resume" : "pause");
    });
    el.end.addEventListener("click", () => {
      if (backend.state.room.ended) {
        this.act("reopen", "Spillet er genoptaget.");
      } else if (this.confirm("end")) {
        this.act("end", "Spillet er afsluttet. Scoreboardet viser vinderne.");
      }
    });
    el.clear.addEventListener("click", () => {
      if (this.confirm("clear")) this.act("reset", "Runden er ryddet, og banerne er låst igen.");
    });
    el.players.addEventListener("click", (event) => {
      const button = event.target.closest("[data-remove]");
      if (!button) return;
      const id = button.dataset.remove;
      if (this.confirm(`remove:${id}`)) {
        this.run(() => backend.removePlayer(this.token, id), "Spilleren er fjernet.");
      }
    });
    el.copy.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(location.href.split("#")[0]);
        el.copy.textContent = "Kopieret";
      } catch {
        el.copy.textContent = "Markér teksten";
      }
      setTimeout(() => {
        el.copy.textContent = "Kopiér link";
      }, 1800);
    });
  }

  /** Picks up the key from an earlier sign-in today, if the database still accepts it. */
  async resume() {
    const saved = localStore.get(ADMIN_KEY);
    if (!saved?.token || !(saved.expires > Date.now())) return;
    try {
      await this.backend.admin(saved.token, "check");
      this.token = saved.token;
      this.onChange();
    } catch (error) {
      if (error instanceof BackendError && error.code === "forbidden") localStore.remove(ADMIN_KEY);
    }
  }

  async signIn(pin) {
    const { el } = this;
    el.pinButton.disabled = true;
    let result;
    try {
      result = await this.backend.adminLogin(pin);
    } catch (error) {
      result = { ok: false, error: error.code ?? "network" };
    }
    el.pinButton.disabled = false;
    if (!result?.ok) {
      this.showPinError(PROBLEMS[result?.error] ?? PROBLEMS.network);
      el.pin.select();
      return;
    }
    localStore.set(ADMIN_KEY, { token: result.token, expires: result.expires });
    this.token = result.token;
    el.pin.value = "";
    el.pinError.hidden = true;
    this.onChange();
  }

  signOut() {
    if (this.token) this.backend.admin(this.token, "logout").catch(() => {});
    localStore.remove(ADMIN_KEY);
    this.token = null;
    this.onChange();
  }

  showPinError(text) {
    this.el.pinError.textContent = text;
    this.el.pinError.hidden = false;
  }

  confirm(key) {
    if (this.confirming === key) {
      this.confirming = null;
      clearTimeout(this.confirmTimer);
      return true;
    }
    this.confirming = key;
    clearTimeout(this.confirmTimer);
    this.confirmTimer = setTimeout(() => {
      this.confirming = null;
      this.onChange();
    }, CONFIRM_MS);
    this.onChange();
    return false;
  }

  act(action, success = "") {
    return this.run(() => this.backend.admin(this.token, action), success);
  }

  async run(work, success) {
    if (this.working || !this.token) return;
    this.working = true;
    this.onChange();
    try {
      await work();
      this.el.message.textContent = success;
    } catch (error) {
      if (error instanceof BackendError && error.code === "forbidden") {
        this.signOut();
        this.showPinError("Din underviser-adgang er udløbet. Log ind igen.");
      } else {
        this.el.message.textContent = PROBLEMS[error.code] ?? error.message ?? String(error);
      }
    }
    this.working = false;
    this.onChange();
  }

  render({ room, players }) {
    const { el } = this;
    el.gate.hidden = this.isAdmin;
    el.body.hidden = !this.isAdmin;
    if (!this.isAdmin) return;

    const now = this.backend.now();
    const rows = Object.values(players).map((row) => {
      const state = new PlayerState(row, LEVEL_COUNT);
      return {
        row,
        state,
        status: statusOf(row, state, room, now),
        flags: flagsOf(row),
        time: state.clockAt(now),
      };
    });

    el.mode.textContent = `${config.version} · Live via Supabase. Point, tid og baner afgøres af databasen.`;
    this.renderControl(room, rows);
    this.renderStrip(room, rows);
    this.renderStats(rows);
    this.renderTable(rows);
    el.link.textContent = location.href.split("#")[0];
    el.clear.textContent = this.confirming === "clear" ? "Bekræft: slet alt" : "Ryd runden";
    el.clear.disabled = this.working;
  }

  renderControl(room, rows) {
    const { el } = this;
    const waiting = rows.filter(({ status }) => status[1] === "Venter").length;
    el.state.textContent = roomStatus(room);
    const details = [];
    if (!room.unlocked) details.push(`${rows.length} elever er logget ind og venter.`);
    if (room.unlocked && room.unlocked < LEVEL_COUNT) {
      details.push(`${waiting} af ${rows.length} venter på bane ${room.unlocked + 1}.`);
    }
    if (room.startedAt) details.push(`Startet kl. ${clockTime(room.startedAt)}.`);
    el.detail.textContent = details.join(" ");

    el.unlock.textContent = !room.unlocked
      ? "Start spillet"
      : room.unlocked >= LEVEL_COUNT
        ? "Alle baner er åbne"
        : `Lås bane ${room.unlocked + 1} op`;
    el.unlock.disabled = this.working || room.unlocked >= LEVEL_COUNT || room.ended;

    el.pause.textContent = room.paused ? "Fortsæt spillet" : "Sæt pause";
    el.pause.classList.toggle("warn", room.paused);
    el.pause.disabled = this.working;

    el.end.textContent = room.ended
      ? "Genoptag spillet"
      : this.confirming === "end"
        ? "Bekræft: afslut"
        : "Afslut spillet";
    el.end.classList.toggle("danger", this.confirming === "end");
    el.end.disabled = this.working || !room.unlocked;
  }

  renderStrip(room, rows) {
    const solvedBy = (number) => rows.filter(({ state }) => state.isSolved(number - 1)).length;
    this.el.strip.style.setProperty("--levels", LEVEL_COUNT);
    this.el.strip.innerHTML = String(
      html`${LEVELS.map((level) => {
        const open = level.id <= room.unlocked;
        return html`<div class="level-cell" data-open="${open}" data-current="${level.id === room.unlocked}">
          <b>${level.id} · ${level.title}</b>
          <span>${open ? `${solvedBy(level.id)}/${rows.length} har løst den` : "Låst"}</span>
        </div>`;
      })}`,
    );
  }

  renderStats(rows) {
    const count = (state) => rows.filter(({ status }) => status[0] === state).length;
    const flagged = rows.filter(({ flags }) => flags.length).length;
    const stats = [
      ["Spillere", rows.length, ""],
      ["I gang", count("playing"), ""],
      ["Venter", count("waiting"), ""],
      ["Sidder fast", count("stuck"), "warn"],
      ["Færdige", count("done"), ""],
      ["Markeret", flagged, "bad"],
    ];
    this.el.stats.innerHTML = String(
      html`${stats.map(
        ([label, value, tone]) =>
          html`<div class="stat">
            <b class="${value > 0 ? tone : ""}">${value}</b><span class="lbl">${label}</span>
          </div>`,
      )}`,
    );
  }

  renderTable(rows) {
    const sorted = rows
      .slice()
      .sort(
        (a, b) =>
          STATUS_ORDER[a.status[0]] - STATUS_ORDER[b.status[0]] ||
          (a.row.level ?? 0) - (b.row.level ?? 0) ||
          String(a.row.name).localeCompare(String(b.row.name), "da"),
      );
    this.el.empty.hidden = sorted.length > 0;
    this.el.players.innerHTML = String(
      html`${sorted.map(({ row, flags: marks, status, time }) => {
        const level = levelAt(row.level);
        const confirming = this.confirming === `remove:${row.id}`;
        return html`<tr data-s="${status[0]}">
          <td class="nm">${row.name}</td>
          <td>${row.level ?? 1} · ${level.title}</td>
          <td class="num">${row.solved ?? 0}/${LEVEL_COUNT}</td>
          <td class="num">${row.score ?? 0}</td>
          <td class="mono-num">${formatDuration(time)}</td>
          <td class="num">${row.attempts ?? 0}</td>
          <td class="num">${(row.solved ?? 0) >= LEVEL_COUNT ? "–" : minutesSince(row.level_started_at)}</td>
          <td>
            <span class="st" data-s="${status[0]}" title="Sidst aktiv ${timeAgo(row.updated_at)}"
              >${status[1]}</span
            >
          </td>
          <td>
            <div class="flags">
              ${marks.map((mark) => html`<span class="flag ${mark.level === "bad" ? "bad" : ""}">${mark.text}</span>`)}
            </div>
          </td>
          <td class="act">
            <button
              type="button"
              class="btn sm ${confirming ? "danger" : "quiet"}"
              data-remove="${row.id}"
              ${raw(this.working ? "disabled" : "")}
            >
              ${confirming ? "Bekræft" : "Fjern"}
            </button>
          </td>
        </tr>`;
      })}`,
    );
  }
}
