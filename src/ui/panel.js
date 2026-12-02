import { config } from "../config.js";
import { LEVELS, LEVEL_COUNT } from "../content/levels.js";
import { $, html, raw } from "../lib/dom.js";
import { clockTime, formatDuration, minutesSince, parseTime, timeAgo } from "../lib/format.js";
import { sessionStore } from "../lib/storage.js";
import { isRoomActive } from "../net/room.js";
import { auditPlayer } from "../security/audit.js";
import { roomStatus } from "./screens.js";

const PIN_KEY = "route-eu.v1.pin";
const CONFIRM_MS = 4000;
const STATUS_ORDER = { flagged: 0, stuck: 1, playing: 2, waiting: 3, inactive: 4, done: 5 };

const levelAt = (number) => LEVELS[Math.min(LEVEL_COUNT - 1, Math.max(0, (number || 1) - 1))];

function frontierOf(row) {
  const best = row.best ?? {};
  const passed = new Set([...Object.keys(best.lv ?? {}).map(Number), ...(best.sk ?? [])]);
  let level = 1;
  while (passed.has(level)) level += 1;
  return level;
}

function statusOf(row, audit, room, now) {
  if (!audit.ok) return ["flagged", "Tjek point"];
  const frontier = frontierOf(row);
  if (frontier > LEVEL_COUNT) return ["done", "Færdig"];
  if (!room.unlocked) return ["waiting", "Klar"];
  if (frontier > room.unlocked) return ["waiting", "Venter"];
  const sinceActive = (now - parseTime(row.updated_at)) / 60000;
  const onLevel = (now - parseTime(row.level_started_at ?? row.updated_at)) / 60000;
  if ((row.attempts ?? 0) >= 6 || onLevel > 6) return ["stuck", "Sidder fast"];
  if (sinceActive > 4) return ["inactive", "Inaktiv"];
  return ["playing", "I gang"];
}

/** Teacher panel: PIN gate, game controls and the live list of players. */
export class Panel {
  constructor({ store, onChange }) {
    this.store = store;
    this.onChange = onChange;
    this.verified = false;
    this.confirming = null;
    this.confirmTimer = null;
    this.working = false;
    this.seenTimes = new Map();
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
    const saved = sessionStore.get(PIN_KEY, "");
    if (saved) this.verify(saved, { silent: true });
  }

  get isAdmin() {
    return this.verified;
  }

  bind() {
    const { el, store } = this;
    el.pinForm.addEventListener("submit", (event) => {
      event.preventDefault();
      const pin = el.pin.value.trim();
      if (pin) this.verify(pin);
    });
    $("#lock-panel").addEventListener("click", () => this.lock());

    el.unlock.addEventListener("click", () => {
      const { unlocked } = store.state.room;
      if (unlocked >= LEVEL_COUNT) return;
      const level = unlocked + 1;
      this.act(
        () => store.unlockLevel(level),
        level === 1 ? "Spillet er startet. Bane 1 er åben." : `Bane ${level} er låst op.`,
      );
    });
    el.pause.addEventListener("click", () => {
      const { paused } = store.state.room;
      this.act(() => store.setPaused(!paused));
    });
    el.end.addEventListener("click", () => {
      const { ended } = store.state.room;
      if (ended) {
        this.act(() => store.setEnded(false), "Spillet er genoptaget.");
      } else if (this.confirm("end")) {
        this.act(() => store.setEnded(true), "Spillet er afsluttet. Scoreboardet viser vinderne.");
      }
    });
    el.clear.addEventListener("click", () => {
      if (this.confirm("clear"))
        this.act(() => store.resetRound(), "Runden er ryddet, og banerne er låst igen.");
    });
    el.players.addEventListener("click", (event) => {
      const button = event.target.closest("[data-remove]");
      if (!button) return;
      const id = button.dataset.remove;
      if (this.confirm(`remove:${id}`)) this.act(() => store.removePlayer(id), "Spilleren er fjernet.");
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

  async verify(pin, { silent = false } = {}) {
    const { el } = this;
    el.pinButton.disabled = true;
    let ok = false;
    try {
      ok = await this.store.verifyPin(pin);
    } catch (error) {
      el.pinButton.disabled = false;
      if (!silent) this.showPinError(`Kunne ikke tjekke PIN-koden: ${error.message}`);
      return;
    }
    el.pinButton.disabled = false;
    if (!ok) {
      sessionStore.remove(PIN_KEY);
      this.verified = false;
      if (!silent) {
        this.showPinError("Forkert PIN-kode. Prøv igen.");
        el.pin.select();
      }
      this.onChange();
      return;
    }
    sessionStore.set(PIN_KEY, pin);
    this.store.useAdminPin(pin);
    this.verified = true;
    el.pin.value = "";
    el.pinError.hidden = true;
    this.onChange();
  }

  showPinError(text) {
    this.el.pinError.textContent = text;
    this.el.pinError.hidden = false;
  }

  lock() {
    sessionStore.remove(PIN_KEY);
    this.store.useAdminPin("");
    this.verified = false;
    this.onChange();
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

  async act(action, success = "") {
    if (this.working) return;
    this.working = true;
    this.onChange();
    try {
      await action();
      this.el.message.textContent = success;
    } catch (error) {
      this.el.message.textContent = error.message || String(error);
    }
    this.working = false;
    this.onChange();
  }

  liveTime(row, room, now) {
    const timer = row.best?.t ?? {};
    const ms = Number(timer.ms) || 0;
    const seen = this.seenTimes.get(row.id);
    if (!seen || seen.ms !== ms) this.seenTimes.set(row.id, { ms, at: now });
    const since = this.seenTimes.get(row.id).at;
    return ms + (timer.run && isRoomActive(room) ? Math.max(0, now - since) : 0);
  }

  render({ room, players }) {
    const { el } = this;
    el.gate.hidden = this.verified;
    el.body.hidden = !this.verified;
    if (!this.verified) return;

    const now = Date.now();
    const rows = Object.values(players).map((row) => {
      const audit = auditPlayer(row, room, LEVEL_COUNT);
      return { row, audit, status: statusOf(row, audit, room, now), time: this.liveTime(row, room, now) };
    });

    el.mode.textContent = `${config.version} · ${
      this.store.mode === "local"
        ? "Lokal tilstand: data deles kun mellem faner i denne browser."
        : "Live via Supabase. Alt opdateres med det samme."
    }`;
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
    const solvedBy = (number) =>
      rows.filter(({ row, audit }) => audit.ok && row.best?.lv?.[number] != null).length;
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
    const flagged = rows.filter(({ audit }) => !audit.ok || audit.flags.length).length;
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
      html`${sorted.map(({ row, audit, status, time }) => {
        const level = levelAt(row.level);
        const confirming = this.confirming === `remove:${row.id}`;
        const marks = [...audit.problems.map((text) => ({ text, level: "bad" })), ...audit.flags];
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
