import { COUNTRIES } from "../content/countries.js";
import { LEVELS, LEVEL_COUNT, hintSalt } from "../content/levels.js";
import { runProgram } from "../engine/runner.js";
import { $, html, prefersReducedMotion, raw } from "../lib/dom.js";
import { sounds } from "../lib/sound.js";
import { unlock as revealHint } from "../security/vault.js";
import { CodeEditor } from "./editor.js";
import { codeify, highlight } from "./highlight.js";
import { MapView } from "./map-view.js";
import { countLines, HINT_PENALTY, levelScore, MAX_LEVEL_SCORE } from "./scoring.js";

const SPEEDS = [1, 2, 4];
const SKIP_AFTER_ATTEMPTS = 4;
const CELEBRATION_MS = 6000;
const STATUS_LABEL = { crash: "Crash", stopped: "Ikke i mål", error: "Fejl" };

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
    return this.session.progress;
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
      if (event.target.closest("[data-goto]")) this.open(this.progress.frontier(LEVEL_COUNT));
    });
  }

  /** Called when the game tab is shown. */
  enter() {
    if (!this.session.signedIn || !this.session.holding) return;
    this.mapView.layout();
    if (!this.map) this.openBest();
    else this.refresh();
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
    if (progress.canOpen(progress.level, unlocked)) return this.open(progress.level);
    const frontier = progress.frontier(LEVEL_COUNT);
    if (progress.canOpen(frontier, unlocked)) return this.open(frontier);
    return false;
  }

  open(index) {
    const progress = this.progress;
    if (!progress || this.busy || !progress.canOpen(index, this.getRoom().unlocked)) return false;
    this.index = index;
    if (index === progress.frontier(LEVEL_COUNT)) this.improving = false;
    this.endCelebration();
    progress.level = index;
    progress.started[index] ??= Date.now();
    this.session.touch();
    this.session.save();

    const level = LEVELS[index];
    this.map = level.createMap();
    this.mapView.setMap(this.map);
    this.editor.load(progress.codes[index] ?? level.starter, level.par);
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
    this.session.sync();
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
          ${solved ? html`<span class="p">${progress.best[i]}</span>` : ""}
        </button>`;
      })}`,
    );
    this.el.levels.children[this.index]?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }

  renderTicket() {
    const level = this.level;
    const hinted = Boolean(this.progress.hints[this.index]);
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
          <pre>${raw(highlight(revealHint(level.hint, hintSalt(level))))}</pre>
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
    const frontier = progress.frontier(LEVEL_COUNT);
    const { notice } = this.el;
    if (frontier < LEVEL_COUNT && progress.canOpen(frontier, unlocked) && this.index !== frontier) {
      notice.innerHTML = String(
        html`<span>Bane ${frontier + 1} er åben.</span
          ><button type="button" class="btn sm" data-goto>Gå til bane ${frontier + 1}</button>`,
      );
      notice.hidden = false;
    } else if (this.improving && progress.isWaiting(unlocked, LEVEL_COUNT)) {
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
    const hinted = Boolean(progress.hints[this.index]);
    const { el } = this;
    el.run.disabled = this.busy;
    el.reset.disabled = this.busy;
    el.hint.disabled = this.busy || hinted;
    el.hint.innerHTML = hinted ? "Hint vist" : `Hint <span class="k">−${HINT_PENALTY}</span>`;
    el.skip.disabled = this.busy;
    el.skip.hidden = !(
      !progress.isPassed(this.index) &&
      (progress.attempts[this.index] ?? 0) >= SKIP_AFTER_ATTEMPTS &&
      this.index < LEVEL_COUNT - 1
    );
    for (const button of el.levels.querySelectorAll("button")) {
      if (this.busy) button.disabled = true;
    }
  }

  rememberCode(code) {
    if (!this.progress) return;
    this.progress.codes[this.index] = code;
    this.session.save();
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

  async run() {
    if (this.busy || this.isHardLocked() || !this.progress || !this.map) return;
    const index = this.index;
    const level = LEVELS[index];

    this.setBusy(true);
    this.endCelebration();
    this.hideWin();
    this.el.log.innerHTML = "";
    this.print("info", "Kører rute.js …");
    this.setStatus("run", "Kører");
    sounds.run();

    const check = await this.session.confirmCanRun(index);
    if (!check.ok || !this.session.signedIn) {
      this.setBusy(false);
      this.setStatus("idle", "Klar");
      if (check.message) this.print("bad", check.message);
      return;
    }

    if (level.random) {
      this.map = level.createMap();
      this.mapView.setMap(this.map);
    } else {
      this.mapView.reset();
    }

    const code = this.editor.value;
    const results = await runProgram(code, [this.map, ...level.testMaps()]);
    const outcome = this.judge(index, code, results);
    this.record(index, outcome);
    this.mapView.play(results[0].actions, () => this.present(index, outcome));
  }

  judge(index, code, results) {
    const level = LEVELS[index];
    const [primary, ...others] = results;
    if (primary.status !== "goal") return { kind: "failed", status: primary.status, msg: primary.msg };
    const failures = others.filter((result) => result.status !== "goal");
    if (failures.length) return { kind: "unstable", failures, tested: others.length };
    const lines = countLines(code);
    const hinted = Boolean(this.progress.hints[index]);
    return {
      kind: "solved",
      score: levelScore({ lines, par: level.par, hinted }),
      lines,
      hinted,
      tested: results.length,
    };
  }

  /** Scores are recorded the moment the run is verified, not after the animation. */
  record(index, outcome) {
    const { session, progress } = this;
    session.touch();
    if (outcome.kind === "solved") {
      const { previous, improved } = progress.recordSolve(index, outcome.score);
      outcome.previous = previous;
      outcome.improved = improved;
      session.lastResult = "goal";
      if (previous == null) {
        session.sendEvent("solve", { level: index + 1, points: outcome.score });
        if (progress.solvedCount === LEVEL_COUNT) session.sendEvent("finish");
      } else if (improved) {
        session.sendEvent("improve", { level: index + 1, points: outcome.score - previous });
      }
    } else {
      progress.recordFailure(index);
      session.lastResult = outcome.kind === "unstable" ? "ustabil" : outcome.status;
    }
    session.save();
    session.updateClock();
    session.sync();
    this.onChange?.();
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
      if (level.random) this.print("info", `Testet på ${outcome.tested} forskellige ruter. Alle gik godt.`);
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
      this.print("bad", outcome.failures[0].msg || "Lastbilen nåede ikke frem.");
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
    if (progress.isWaiting(unlocked, LEVEL_COUNT) && !this.improving) {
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

  showHint() {
    const progress = this.progress;
    if (this.busy || progress.hints[this.index]) return;
    progress.hints[this.index] = true;
    this.session.touch();
    this.session.save();
    this.session.sync();
    this.renderTicket();
    this.renderControls();
    this.el.ticket
      .querySelector(".hintbox")
      ?.scrollIntoView({ block: "nearest", behavior: prefersReducedMotion() ? "auto" : "smooth" });
    this.print("warn", `Hint vist. Banen giver nu højst ${MAX_LEVEL_SCORE - HINT_PENALTY} point.`);
  }

  skip() {
    const progress = this.progress;
    if (this.busy || progress.isPassed(this.index)) return;
    progress.skipped[this.index] = true;
    this.session.touch();
    this.session.save();
    this.session.updateClock();
    this.session.sync();
    this.print("info", `Bane ${this.index + 1} er sprunget over. Du kan altid komme tilbage.`);
    if (!this.open(this.index + 1)) {
      this.refresh();
      this.onChange?.();
    }
  }

  /** Room changed: open newly unlocked work for players who were waiting for it. */
  onRoomChange() {
    if (!this.session.signedIn || !this.session.holding) return;
    if (!this.map) {
      this.openBest();
      return;
    }
    const progress = this.progress;
    const { unlocked } = this.getRoom();
    const frontier = progress.frontier(LEVEL_COUNT);
    const waitingOnPassedLevel = this.index < frontier;
    if (!this.busy && !this.improving && waitingOnPassedLevel && progress.canOpen(frontier, unlocked)) {
      this.hideWin();
      this.open(frontier);
      return;
    }
    this.refresh();
  }
}
