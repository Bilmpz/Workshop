const STALE_AFTER_MS = 6 * 60 * 60 * 1000;

/** Counts active play time. Persisted as accumulated ms plus the start of the running span. */
export class Clock {
  constructor({ ms = 0, since = null } = {}) {
    this.ms = Number.isFinite(ms) && ms > 0 ? Math.round(ms) : 0;
    this.since = Number.isFinite(since) ? since : null;
  }

  get running() {
    return this.since != null;
  }

  elapsed(now = Date.now()) {
    if (this.since == null) return this.ms;
    const span = now - this.since;
    return this.ms + (span > 0 && span < STALE_AFTER_MS ? span : 0);
  }

  start(now = Date.now()) {
    if (this.since == null) this.since = now;
  }

  stop(now = Date.now()) {
    if (this.since == null) return;
    this.ms = Math.round(this.elapsed(now));
    this.since = null;
  }

  toJSON() {
    return { ms: this.ms, since: this.since };
  }
}
