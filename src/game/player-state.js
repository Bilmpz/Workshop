import { parseTime } from "../lib/format.js";

const levelKey = (index) => String(index + 1);

/**
 * A read-only view of a `players` row as the database keeps it. Levels are numbered from 1 in
 * the database and indexed from 0 here.
 */
export class PlayerState {
  constructor(row, levelCount) {
    this.row = row;
    this.levelCount = levelCount;
    this.best = row.best ?? {};
    this.skipped = new Set(row.skipped ?? []);
    this.hinted = new Set(row.hinted ?? []);
    this.tries = row.tries ?? {};
  }

  get id() {
    return this.row.id;
  }

  get name() {
    return this.row.name;
  }

  get total() {
    return Number(this.row.score) || 0;
  }

  get solvedCount() {
    return Number(this.row.solved) || 0;
  }

  get scoreTime() {
    return Number(this.row.score_time_ms) || 0;
  }

  get lastLevel() {
    return Math.min(this.levelCount - 1, Math.max(0, (Number(this.row.level) || 1) - 1));
  }

  get clockRunning() {
    return this.row.clock_since != null;
  }

  clockAt(now) {
    const since = parseTime(this.row.clock_since);
    const running = Number.isFinite(since) ? Math.max(0, now - since) : 0;
    return (Number(this.row.clock_ms) || 0) + running;
  }

  bestOf(index) {
    const score = this.best[levelKey(index)];
    return score == null ? null : Number(score);
  }

  isSolved(index) {
    return this.bestOf(index) != null;
  }

  isPassed(index) {
    return this.isSolved(index) || this.skipped.has(index + 1);
  }

  isHinted(index) {
    return this.hinted.has(index + 1);
  }

  triesOf(index) {
    return Number(this.tries[levelKey(index)]) || 0;
  }

  /** The first level this player has neither solved nor skipped. */
  frontier() {
    let index = 0;
    while (index < this.levelCount && this.isPassed(index)) index += 1;
    return index;
  }

  canOpen(index, unlocked) {
    return (
      index >= 0 && index < Math.min(unlocked, this.levelCount) && (index === 0 || this.isPassed(index - 1))
    );
  }

  hasOpenWork(unlocked) {
    return this.frontier() < Math.min(unlocked, this.levelCount);
  }

  isWaiting(unlocked) {
    const frontier = this.frontier();
    return frontier < this.levelCount && frontier >= unlocked;
  }

  isFinished() {
    return this.frontier() >= this.levelCount;
  }
}
