import { COUNTRIES } from "../content/countries.js";
import { LEVELS, LEVEL_COUNT } from "../content/levels.js";
import { replay } from "../engine/replay.js";
import { orders, runTraces } from "../engine/runner.js";
import { $, html, prefersReducedMotion, raw } from "../lib/dom.js";
import { sounds } from "../lib/sound.js";
import { CodeEditor } from "./editor.js";
import { codeify, highlight } from "./highlight.js";
import { MapView } from "./map-view.js";
import { HINT_PENALTY, MAX_LEVEL_SCORE } from "./scoring.js";

const SPEEDS = [1, 2, 4];
const SKIP_AFTER_ATTEMPTS = 4;
const CELEBRATION_MS = 6000;
const STATUS_LABEL = { crash: "Crash", stopped: "Ikke i mål", error: "Fejl" };
const REJECTED = "Serveren kunne ikke godkende kørslen. Kør koden igen.";

/** The game tab: level list, briefing, map, log and editor for the signed-in player. */
export class GameView {
  constructor({ session, isHardLocked, getRoom, onChange }) {
    this.session = session;
    this.isHardLocked = isHardLocked;
    this.getRoom = getRoom;
    this.onChange = onChange;
    this.index = 0;
    this.map = null;
    this.busy = false;
    this.celebrating = false;
    this.improving = false;
    this.celebrationTimer = null;

    this.el = {
      view: $("#view-spil"),
      levels: $("#levels"),
      notice: $("#notice"),
      ticket: $("#ticket"),
      mapTitle: $("#map-title"),
      status: $("#status"),
      speed: $("#speed"),
      win: $("#win"),
      winScore: $("#win-score"),
      winDetail: $("#win-detail"),
      next: $("#next"),
      again: $("#again"),
      log: $("#log"),
      chips: $("#chips"),
      run: $("#run"),
      reset: $("#reset"),
      hint: $("#hint"),
      skip: $("#skip"),
    };

    this.editor = new CodeEditor({
      textarea: $("#code"),
      mirror: $("#code-highlight"),
      gutter: $("#code-gutter"),
      counter: $("#line-count"),
      canEdit: () => !this.isHardLocked(),
      onRun: () => this.run(),
      onInput: (code) => this.rememberCode(code),
    });

    this.mapView = new MapView({
      canvas: $("#map"),
      box: $("#mapbox"),
      cargo: $("#cargo"),
      isVisible: () => !this.el.view.hidden,
      onAction: (action) => this.narrate(action),
    });

    this.bind();
  }

  get progress() {
    return this.session.state;
  }

  get level() {
    return LEVELS[this.index];
  }

  /** True while the waiting screen should stay out of the way. */
  get holdsWaitingScreen() {
    return this.busy || this.celebrating || this.improving;
  }

  bind() {
    const { el } = this;
    el.run.addEventListener("click", () => this.run());
    el.reset.addEventListener("click", () => {
      if (this.busy) return;
      this.mapView.reset();
      this.hideWin();
      this.setStatus("idle", "Klar");
      this.print("info", "Kortet er nulstillet.");
    });
    $("#restore").addEventListener("click", () => {
      if (this.isHardLocked()) return;
      this.editor.load(this.level.starter, this.level.par);
      this.rememberCode(this.editor.value);
      this.editor.focus();
      this.print("info", "Koden er sat tilbage til start.");
    });
    $("#clear-log").addEventListener("click", () => {
      el.log.innerHTML = "";
    });
    el.hint.addEventListener("click", () => this.showHint());
    el.skip.addEventListener("click", () => this.skip());
    el.again.addEventListener("click", () => {
      this.endCelebration();
      this.hideWin();
      this.mapView.reset();
      this.setStatus("idle", "Klar");
      this.editor.focus();
    });
    el.next.addEventListener("click", () => this.next());
    el.speed.addEventListener("click", () => {
      const speed = SPEEDS[(SPEEDS.indexOf(this.mapView.speed) + 1) % SPEEDS.length];
      this.mapView.setSpeed(speed);
      el.speed.textContent = `${speed}×`;
    });
    el.levels.addEventListener("click", (event) => {
      const button = event.target.closest("[data-level]");
      if (button && !this.busy) this.open(Number(button.dataset.level));
    });
    el.notice.addEventListener("click", (event) => {
      if (event.target.closest("[data-goto]")) this.open(this.progress.frontier());
    });
  }

  /** Called when the game tab is shown. */
  enter() {
    if (!this.session.ready) return;
    this.mapView.layout();
    if (!this.map) this.openBest();
    else this.refresh();
  }

  /** The player's row changed in the database. */
  sync() {
    if (!this.session.ready) return;
    if (!this.map) this.openBest();
    else if (!this.busy) this.refresh();
  }

  reset() {
    this.map = null;
    this.busy = false;
    this.improving = false;
    this.endCelebration();
  }

  openBest() {
    const progress = this.progress;
    const { unlocked } = this.getRoom();
    if (progress.canOpen(progress.lastLevel, unlocked)) return this.open(progress.lastLevel);
    const frontier = progress.frontier();
    if (progress.canOpen(frontier, unlocked)) return this.open(frontier);
    return false;
  }

  open(index) {
    const progress = this.progress;
    if (!progress || this.busy || !progress.canOpen(index, this.getRoom().unlocked)) return false;
    this.index = index;
    if (index === progress.frontier()) this.improving = false;
    this.endCelebration();

    const level = LEVELS[index];
    this.map = level.createMap();
    this.mapView.setMap(this.map);
    this.editor.load(this.session.code(index) ?? level.starter, level.par);
    this.hideWin();
    this.setStatus("idle", "Klar");
    this.el.mapTitle.innerHTML = String(
      html`${this.map.cities.start}<span class="arr">→</span>${this.map.cities.goal}`,
    );
    this.el.log.innerHTML = "";
    this.print("info", `Bane ${level.id} er klar. Skriv koden og tryk Kør (eller Ctrl+Enter).`);
    if (level.random) {
      this.print("info", "Ruten ændrer sig, hver gang du kører. Din kode bliver testet på flere ruter.");
    }
    this.render();
    this.onChange?.();
    return true;
  }

  render() {
    if (!this.progress) return;
    this.renderTicket();
    this.refresh();
  }

  refresh() {
    if (!this.progress || !this.map) return;
    this.renderLevels();
    this.renderNotice();
    this.renderControls();
  }

  renderLevels() {
    const progress = this.progress;
    if (!progress) return;
    const { unlocked } = this.getRoom();
    this.el.levels.innerHTML = String(
      html`${LEVELS.map((level, i) => {
        const open = progress.canOpen(i, unlocked);
        const solved = progress.isSolved(i);
        const title = open ? "" : i >= unlocked ? "Låses op af underviseren" : `Klar bane ${i} først`;
        return html`<button
          type="button"
          class="lv${solved ? " done" : ""}"
          data-level="${i}"
          aria-current="${i === this.index}"
          title="${title}"
          ${raw(open ? "" : "disabled")}
        >
          <span class="n">${level.id}</span><span>${level.title}</span>
          ${solved ? html`<span class="p">${progress.bestOf(i)}</span>` : ""}
        </button>`;
      })}`,
    );
    this.el.levels.children[this.index]?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }

  renderTicket() {
    const level = this.level;
    const index = this.index;
    const hinted = this.progress.isHinted(index);
    const hintText = hinted ? this.session.knownHint(index) : null;
    if (hinted && hintText == null) {
      this.session.hint(index).then((result) => {
        if (result.data != null && this.index === index) this.renderTicket();
      });
    }
    const table = level.currencyTable
      ? html`<table class="cur">
          <tbody>
            ${level.currencyTable.map(
              (code) =>
                html`<tr>
                  <td>${code} · ${COUNTRIES[code].name}</td>
                  <td>${COUNTRIES[code].currency}</td>
                </tr>`,
            )}
          </tbody>
        </table>`
      : "";
    const hint = hinted
      ? html`<div class="hintbox">
          <p class="lbl is-accent">Hint</p>
          <pre>${hintText == null ? "Henter hint …" : raw(highlight(hintText))}</pre>
        </div>`
      : "";

    this.el.ticket.innerHTML = String(
      html`<div class="ticket">
        <div class="of">
          <span class="lbl">Bane ${level.id}/${LEVEL_COUNT}</span>
          <span class="lbl is-accent">${level.concept}</span>
          <span class="lbl">Fra ${level.from}</span>
        </div>
        <h2>${level.title}</h2>
        <p class="story">${level.story}</p>
        <div class="explain">
          <p class="lbl">Sådan virker det</p>
          <ul>
            ${level.explain.map((line) => html`<li>${raw(codeify(line))}</li>`)}
          </ul>
        </div>
        <div class="tool">
          <p class="lbl">Eksempel</p>
          <pre class="codeblock">${raw(highlight(level.example))}</pre>
        </div>
        ${table}${hint}
      </div>`,
    );

    this.el.chips.innerHTML = String(
      html`${level.chips.map(
        ([label], i) =>
          html`<button type="button" class="chip" data-chip="${i}" title="Indsæt i koden">${label}</button>`,
      )}`,
    );
    this.el.chips.onclick = (event) => {
      const chip = event.target.closest("[data-chip]");
      if (chip) this.editor.insert(level.chips[Number(chip.dataset.chip)][1]);
    };
  }

  renderNotice() {
    const progress = this.progress;
    if (!progress) return;
    const { unlocked } = this.getRoom();
    const frontier = progress.frontier();
    const { notice } = this.el;
    if (frontier < LEVEL_COUNT && progress.canOpen(frontier, unlocked) && this.index !== frontier) {
      notice.innerHTML = String(
        html`<span>Bane ${frontier + 1} er åben.</span
          ><button type="button" class="btn sm" data-goto>Gå til bane ${frontier + 1}</button>`,
      );
      notice.hidden = false;
    } else if (this.improving && progress.isWaiting(unlocked)) {
      notice.innerHTML = String(
        html`<span>Bane ${frontier + 1} er ikke låst op endnu. Du kan forbedre dine point imens.</span>`,
      );
      notice.hidden = false;
    } else {
      notice.hidden = true;
    }
  }

  renderControls() {
    const progress = this.progress;
    if (!progress) return;
    const hinted = progress.isHinted(this.index);
    const { el } = this;
    el.run.disabled = this.busy;
    el.reset.disabled = this.busy;
    el.hint.disabled = this.busy || hinted;
    el.hint.innerHTML = hinted ? "Hint vist" : `Hint <span class="k">−${HINT_PENALTY}</span>`;
    el.skip.disabled = this.busy;
    el.skip.hidden = !(
      !progress.isPassed(this.index) &&
      progress.triesOf(this.index) >= SKIP_AFTER_ATTEMPTS &&
      this.index < LEVEL_COUNT - 1
    );
    for (const button of el.levels.querySelectorAll("button")) {
      if (this.busy) button.disabled = true;
    }
  }

  rememberCode(code) {
    if (this.progress) this.session.saveCode(this.index, code);
  }

  setBusy(busy) {
    this.busy = busy;
    this.renderLevels();
    this.renderControls();
  }

  setStatus(state, text) {
    this.el.status.dataset.s = state;
    this.el.status.textContent = text;
  }

  print(kind, text) {
    const item = document.createElement("li");
    item.className = kind;
    item.textContent = text;
    this.el.log.append(item);
    this.el.log.scrollTop = this.el.log.scrollHeight;
  }

  narrate(action) {
    if (action.t === "log") this.print("user", `› ${action.msg}`);
    if (action.t === "pay") {
      this.print("ok", `Betalt ${action.v} i ${action.l}. Bommen går op.`);
      sounds.pay();
    }
    if (action.t === "report") {
      this.print("ok", `Rapport sendt: ${action.n} pakker. Lageret siger tak.`);
      sounds.report();
    }
    if (action.t === "drop") {
      this.print("ok", `Persondata afleveret sikkert, før grænsen til ${action.l}.`);
      sounds.drop();
    }
  }

  hideWin() {
    this.el.win.hidden = true;
  }

  setFrozen(frozen) {
    this.mapView.setFrozen(frozen);
    this.editor.setReadOnly(frozen);
  }

  stopRun(kind, message) {
    this.setBusy(false);
    this.setStatus("idle", "Klar");
    if (message) this.print(kind, message);
    this.onChange?.();
  }

  /**
   * The database picks the maps, the browser runs the code on them, and the database replays
   * the orders and decides the result. The local replay is only used to animate it.
   */
  async run() {
    if (this.busy || this.isHardLocked() || !this.session.ready || !this.map) return;
    const index = this.index;

    this.setBusy(true);
    this.endCelebration();
    this.hideWin();
    this.el.log.innerHTML = "";
    this.print("info", "Kører rute.js …");
    this.setStatus("run", "Kører");
    sounds.run();

    const ticket = await this.session.ticket(index);
    if (!ticket.data) {
      this.stopRun("bad", ticket.gone ? "" : ticket.message);
      return;
    }

    const { maps } = ticket.data;
    const sameMap = JSON.stringify(maps[0]) === JSON.stringify(this.map);
    this.map = maps[0];
    if (sameMap) this.mapView.reset();
    else this.mapView.setMap(this.map);

    const code = this.editor.value;
    const traces = await runTraces(code, maps);
    const results = maps.map((map, i) => replay(map, traces[i]));
    const verdict = await this.session.submit(ticket.data.ticket, code, traces.map(orders));
    if (!verdict.data) {
      this.stopRun("bad", verdict.gone ? "" : `${verdict.message} Resultatet blev ikke gemt.`);
      return;
    }

    const outcome = this.judge(results, verdict.data);
    this.onChange?.();
    this.mapView.play(results[0].actions, () => this.present(index, outcome));
  }

  /** Combines the database's verdict with the local replay's explanations. */
  judge(results, { results: statuses, outcome }) {
    const [primary] = results;
    if (outcome.kind === "solved") return { ...outcome, tested: results.length };
    if (outcome.kind === "unstable") {
      const failures = results.filter((_, i) => i > 0 && statuses[i] !== "goal");
      return { kind: "unstable", failures, tested: results.length - 1 };
    }
    const status = statuses[0] ?? "error";
    const agrees = primary.status === status;
    return { kind: "failed", status, msg: agrees ? primary.msg : REJECTED };
  }

  present(index, outcome) {
    if (!this.session.signedIn) return;
    const level = LEVELS[index];
    if (outcome.kind === "solved") {
      const { score, lines, hinted, previous, improved } = outcome;
      this.setStatus("ok", "Leveret");
      sounds.win();
      this.mapView.celebrate();
      this.print(
        "ok",
        `Leveret: ${this.map.cities.start} → ${this.map.cities.goal}. ${score} point (${lines} linjer, par ${level.par}${hinted ? ", hint brugt" : ""}).`,
      );
      if (outcome.tested > 1)
        this.print("info", `Testet på ${outcome.tested} forskellige ruter. Alle gik godt.`);
      this.el.winScore.innerHTML = `${score}<small>point</small>`;
      this.el.winDetail.textContent = [
        `${lines} linjer · par ${level.par}`,
        hinted ? "hint brugt" : "",
        previous != null && improved ? "ny rekord" : "",
        score < MAX_LEVEL_SCORE && !hinted ? `${MAX_LEVEL_SCORE - score} point fra fuld score` : "",
      ]
        .filter(Boolean)
        .join(" · ");
      this.prepareNext(index);
      setTimeout(
        () => {
          if (this.index === index) this.el.win.hidden = false;
        },
        prefersReducedMotion() ? 0 : 650,
      );
    } else if (outcome.kind === "unstable") {
      this.setStatus("bad", "Ikke stabil");
      sounds.unstable();
      this.print(
        "warn",
        `Det virkede på den her rute. Men vejen ændrer sig, og koden fejlede på ${outcome.failures.length} af ${outcome.tested} andre ruter:`,
      );
      this.print("bad", outcome.failures[0]?.msg || "Lastbilen nåede ikke frem.");
    } else {
      this.setStatus("bad", STATUS_LABEL[outcome.status] ?? "Fejl");
      this.print(outcome.status === "stopped" ? "warn" : "bad", outcome.msg);
      if (outcome.status !== "crash") sounds.fail();
    }
    this.setBusy(false);
    this.renderNotice();
    this.onChange?.();
  }

  prepareNext(index) {
    const progress = this.progress;
    const { unlocked } = this.getRoom();
    const { next } = this.el;
    if (index >= LEVEL_COUNT - 1) {
      next.hidden = true;
      return;
    }
    next.hidden = false;
    if (progress.canOpen(index + 1, unlocked)) {
      next.textContent = "Næste bane";
      return;
    }
    next.textContent = "Videre";
    if (progress.isWaiting(unlocked) && !this.improving) {
      this.celebrating = true;
      clearTimeout(this.celebrationTimer);
      this.celebrationTimer = setTimeout(() => this.endCelebration(), CELEBRATION_MS);
    }
  }

  next() {
    const target = this.index + 1;
    if (this.progress.canOpen(target, this.getRoom().unlocked)) {
      this.open(target);
    } else {
      this.hideWin();
      this.endCelebration();
    }
  }

  endCelebration() {
    clearTimeout(this.celebrationTimer);
    this.celebrationTimer = null;
    if (!this.celebrating) return;
    this.celebrating = false;
    this.onChange?.();
  }

  startImproving() {
    this.improving = true;
    this.endCelebration();
    this.renderNotice();
    this.onChange?.();
  }

  async showHint() {
    const index = this.index;
    if (this.busy || this.progress.isHinted(index)) return;
    this.setBusy(true);
    const result = await this.session.hint(index);
    this.setBusy(false);
    if (result.data == null) {
      if (!result.gone) this.print("bad", result.message);
      return;
    }
    if (this.index !== index) return;
    this.renderTicket();
    this.renderControls();
    this.el.ticket
      .querySelector(".hintbox")
      ?.scrollIntoView({ block: "nearest", behavior: prefersReducedMotion() ? "auto" : "smooth" });
    this.print("warn", `Hint vist. Banen giver nu højst ${MAX_LEVEL_SCORE - HINT_PENALTY} point.`);
  }

  async skip() {
    const index = this.index;
    if (this.busy || this.progress.isPassed(index)) return;
    this.setBusy(true);
    const result = await this.session.skip(index);
    this.setBusy(false);
    if (!result.data) {
      if (!result.gone) this.print("bad", result.message);
      return;
    }
    this.print("info", `Bane ${index + 1} er sprunget over. Du kan altid komme tilbage.`);
    if (!this.open(index + 1)) {
      this.refresh();
      this.onChange?.();
    }
  }

  /** Room changed: open newly unlocked work for players who were waiting for it. */
  onRoomChange() {
    if (!this.session.ready) return;
    if (!this.map) {
      this.openBest();
      return;
    }
    const progress = this.progress;
    const { unlocked } = this.getRoom();
    const frontier = progress.frontier();
    const waitingOnPassedLevel = this.index < frontier;
    if (!this.busy && !this.improving && waitingOnPassedLevel && progress.canOpen(frontier, unlocked)) {
      this.hideWin();
      this.open(frontier);
      return;
    }
    this.refresh();
  }
}
