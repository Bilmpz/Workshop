import { localStore } from "../lib/storage.js";
import { isSealed, seal } from "../security/seal.js";
import { Clock } from "./clock.js";

const emptyFlags = () => ({ lock: 0, away: 0, awayMs: 0, edit: 0 });

const sealedPart = (playerId, data) => ({
  playerId,
  round: data.round ?? null,
  best: data.best ?? {},
  skipped: data.skipped ?? {},
  hints: data.hints ?? {},
  clock: data.clock ?? {},
  scoreTime: data.scoreTime ?? 0,
  flags: data.flags ?? {},
});

export class Progress {
  constructor(playerId, data = {}) {
    this.playerId = playerId;
    this.round = data.round ?? null;
    this.level = Number.isInteger(data.level) ? data.level : 0;
    this.best = { ...data.best };
    this.skipped = { ...data.skipped };
    this.hints = { ...data.hints };
    this.attempts = { ...data.attempts };
    this.codes = { ...data.codes };
    this.started = { ...data.started };
    this.clock = new Clock(data.clock);
    this.scoreTime = Number.isFinite(data.scoreTime) ? data.scoreTime : 0;
    this.flags = { ...emptyFlags(), ...data.flags };
    this.lastActive = Number.isFinite(data.lastActive) ? data.lastActive : Date.now();
  }

  static key(namespace, playerId) {
    return `${namespace}.progress.${playerId}`;
  }

  static load(namespace, playerId) {
    const stored = localStore.get(Progress.key(namespace, playerId));
    if (!stored) return { progress: new Progress(playerId), tampered: false };
    if (!stored.data || !isSealed(sealedPart(playerId, stored.data), stored.sig)) {
      const progress = new Progress(playerId);
      progress.flags.edit = 1;
      return { progress, tampered: true };
    }
    return { progress: new Progress(playerId, stored.data), tampered: false };
  }

  static remove(namespace, playerId) {
    localStore.remove(Progress.key(namespace, playerId));
  }

  save(namespace) {
    const data = this.toJSON();
    localStore.set(Progress.key(namespace, this.playerId), {
      data,
      sig: seal(sealedPart(this.playerId, data)),
    });
  }

  toJSON() {
    return {
      round: this.round,
      level: this.level,
      best: this.best,
      skipped: this.skipped,
      hints: this.hints,
      attempts: this.attempts,
      codes: this.codes,
      started: this.started,
      clock: this.clock.toJSON(),
      scoreTime: this.scoreTime,
      flags: this.flags,
      lastActive: this.lastActive,
    };
  }

  get total() {
    return Object.values(this.best).reduce((sum, score) => sum + score, 0);
  }

  get solvedCount() {
    return Object.keys(this.best).length;
  }

  get hintCount() {
    return Object.keys(this.hints).length;
  }

  isSolved(index) {
    return this.best[index] != null;
  }

  isPassed(index) {
    return this.isSolved(index) || Boolean(this.skipped[index]);
  }

  /** The first level this player has neither solved nor skipped. */
  frontier(levelCount) {
    let index = 0;
    while (index < levelCount && this.isPassed(index)) index += 1;
    return index;
  }

  canOpen(index, unlocked) {
    return index >= 0 && index < unlocked && (index === 0 || this.isPassed(index - 1));
  }

  hasOpenWork(unlocked, levelCount) {
    return this.frontier(levelCount) < Math.min(unlocked, levelCount);
  }

  isWaiting(unlocked, levelCount) {
    const frontier = this.frontier(levelCount);
    return frontier < levelCount && frontier >= unlocked;
  }

  isFinished(levelCount) {
    return this.frontier(levelCount) >= levelCount;
  }

  recordSolve(index, score, now = Date.now()) {
    const previous = this.best[index] ?? null;
    if (previous != null && score <= previous) return { previous, improved: false };
    const before = this.total;
    this.best[index] = score;
    if (this.total > before) this.scoreTime = Math.round(this.clock.elapsed(now));
    return { previous, improved: true };
  }

  recordFailure(index) {
    if (!this.isSolved(index)) this.attempts[index] = (this.attempts[index] ?? 0) + 1;
  }
}
