import { LEVEL_COUNT } from "../content/levels.js";
import { localStore } from "../lib/storage.js";
import { uuid } from "../lib/random.js";
import { isRoomActive } from "../net/room.js";
import { isSealed, seal } from "../security/seal.js";
import { RECORD_VERSION, signRow } from "../security/record.js";
import { Progress } from "./progress.js";

export const NAME_PATTERN = /^[\p{L} .'-]+$/u;
const HEARTBEAT_MS = 60000;

const levelNumbers = (map) =>
  Object.keys(map)
    .filter((key) => map[key])
    .map((key) => Number(key) + 1)
    .sort((a, b) => a - b);

/** The signed-in player: identity, progress, the active-time clock and syncing to the store. */
export class Session {
  constructor({ store, onChange }) {
    this.store = store;
    this.namespace = `route-eu.v1.${store.mode}`;
    this.onChange = onChange;
    this.room = store.state.room;
    this.player = null;
    this.progress = null;
    this.lastResult = null;
    this.heartbeat = null;
    this.syncQueued = false;
    this.syncChain = Promise.resolve();
    this.needsInsert = false;
    this.holding = false;
    this.restore();
  }

  get playerKey() {
    return `${this.namespace}.player`;
  }

  get signedIn() {
    return Boolean(this.player && this.progress);
  }

  get clockRunning() {
    return Boolean(this.progress?.clock.running);
  }

  get lockName() {
    return `${this.namespace}.player-tab`;
  }

  /**
   * Only one tab per browser may act as the player. The others only read, so two copies of the
   * progress can never overwrite each other. `steal` moves the player to this tab.
   */
  claim({ steal = false } = {}) {
    if (this.holding) return Promise.resolve(true);
    if (!navigator.locks) {
      this.holding = true;
      return Promise.resolve(true);
    }
    return new Promise((resolve) => {
      navigator.locks
        .request(this.lockName, steal ? { steal: true } : { ifAvailable: true }, (lock) => {
          if (!lock) {
            resolve(false);
            return null;
          }
          this.holding = true;
          this.restore();
          if (this.progress?.clock.running) this.startHeartbeat();
          this.applyRoom(this.room);
          resolve(true);
          return new Promise(() => {});
        })
        .catch(() => {
          this.holding = false;
          this.stopHeartbeat();
          this.onChange?.("lost-tab");
        });
    });
  }

  /** Another tab changed the stored player or progress. */
  onStorage(key) {
    if (key !== this.playerKey && !key?.startsWith(`${this.namespace}.progress.`)) return;
    if (key === this.playerKey && this.player && !localStore.get(this.playerKey)) {
      this.clear();
      this.onChange?.("logout");
      return;
    }
    if (!this.holding) {
      this.restore();
      this.onChange?.("storage");
    }
  }

  restore() {
    const stored = localStore.get(this.playerKey);
    const valid = stored?.data && isSealed(stored.data, stored.sig) && stored.data.code === this.store.code;
    if (!valid) {
      this.player = null;
      this.progress = null;
      return;
    }
    this.player = stored.data;
    const { progress, tampered } = Progress.load(this.namespace, this.player.id);
    this.progress = progress;
    if (tampered && this.holding) progress.save(this.namespace);
  }

  async login(rawName) {
    const name = rawName.trim().replace(/\s+/g, " ");
    if (name.length < 2) return { error: "Skriv dit navn (mindst 2 bogstaver)." };
    if (name.length > 20) return { error: "Dit navn må højst være 20 tegn." };
    if (!NAME_PATTERN.test(name)) return { error: "Brug kun bogstaver i dit navn." };

    let taken = [];
    try {
      taken = await this.store.listNames();
    } catch {
      return { error: "Kunne ikke kontakte spillet. Prøv igen om lidt." };
    }
    if (taken.some((other) => String(other).toLowerCase() === name.toLowerCase())) {
      return { error: `Navnet ${name} er allerede taget. Tilføj fx første bogstav i dit efternavn.` };
    }

    if (!(await this.claim()))
      return { error: "Spillet er åbent i en anden fane. Luk den, eller spil derfra." };
    this.player = { id: uuid(), name, code: this.store.code, joined: new Date().toISOString() };
    localStore.set(this.playerKey, { data: this.player, sig: seal(this.player) });
    this.progress = new Progress(this.player.id, { round: this.room.round });
    this.needsInsert = true;
    this.lastResult = null;
    this.save();
    this.updateClock();
    await this.sync();
    this.sendEvent("join");
    this.onChange?.("login");
    return { ok: true };
  }

  logout(reason = "logout") {
    if (this.player) Progress.remove(this.namespace, this.player.id);
    localStore.remove(this.playerKey);
    this.clear();
    this.onChange?.(reason);
  }

  clear() {
    this.stopHeartbeat();
    this.player = null;
    this.progress = null;
  }

  /** Follows room changes: new rounds sign the player out, the clock starts and stops. */
  applyRoom(room) {
    this.room = room;
    if (!this.holding || !this.signedIn || !room.known) return;
    const progress = this.progress;
    if (progress.round && progress.round !== room.round) {
      this.logout(room.round ? "new-round" : "reset");
      return;
    }
    if (!progress.round && room.round) {
      progress.round = room.round;
      this.save();
      this.sync();
    }
    this.updateClock();
  }

  updateClock(now = Date.now()) {
    if (!this.holding || !this.signedIn) return;
    const shouldRun = isRoomActive(this.room) && this.progress.hasOpenWork(this.room.unlocked, LEVEL_COUNT);
    const { clock } = this.progress;
    if (shouldRun === clock.running) return;
    if (shouldRun) {
      clock.start(now);
      this.startHeartbeat();
    } else {
      clock.stop(now);
      this.stopHeartbeat();
    }
    this.save();
    this.sync();
    this.onChange?.("clock");
  }

  startHeartbeat() {
    this.heartbeat ??= setInterval(() => this.sync(), HEARTBEAT_MS);
  }

  stopHeartbeat() {
    clearInterval(this.heartbeat);
    this.heartbeat = null;
  }

  touch() {
    if (this.progress) this.progress.lastActive = Date.now();
  }

  save() {
    if (this.holding) this.progress?.save(this.namespace);
  }

  flag(kind, awayMs = 0) {
    if (!this.holding || !this.signedIn) return;
    const { flags } = this.progress;
    flags[kind] = (flags[kind] ?? 0) + 1;
    if (kind === "away") flags.awayMs = (flags.awayMs ?? 0) + Math.round(awayMs);
    this.save();
    this.sync();
  }

  buildRow() {
    const progress = this.progress;
    const now = Date.now();
    const lv = Object.fromEntries(
      Object.entries(progress.best).map(([index, score]) => [String(Number(index) + 1), score]),
    );
    return signRow({
      id: this.player.id,
      session: this.player.code,
      name: this.player.name,
      level: progress.level + 1,
      score: progress.total,
      solved: progress.solvedCount,
      attempts: progress.attempts[progress.level] ?? 0,
      hints: progress.hintCount,
      last_result: this.lastResult,
      level_started_at: new Date(progress.started[progress.level] ?? now).toISOString(),
      updated_at: new Date(progress.lastActive).toISOString(),
      joined_at: this.player.joined,
      best: {
        v: RECORD_VERSION,
        round: progress.round,
        lv,
        sk: levelNumbers(progress.skipped),
        h: levelNumbers(progress.hints),
        st: progress.scoreTime,
        t: { ms: Math.round(progress.clock.elapsed(now)), run: progress.clock.running },
        f: { ...progress.flags },
      },
    });
  }

  /**
   * Queues a write of the player row. Calls in the same tick share one write and writes never
   * overlap. Only a fresh login inserts the row; later writes update it, so a player the teacher
   * removed is signed out instead of quietly coming back.
   */
  sync() {
    if (!this.holding || !this.signedIn) return Promise.resolve();
    if (this.syncQueued) return this.syncChain;
    this.syncQueued = true;
    this.syncChain = this.syncChain.then(async () => {
      this.syncQueued = false;
      if (!this.signedIn) return;
      try {
        const row = this.buildRow();
        if (this.needsInsert) {
          await this.store.insertPlayer(row);
          this.needsInsert = false;
        } else if (!(await this.store.updatePlayer(row))) {
          this.logout("removed");
          return;
        }
      } catch (error) {
        console.warn("sync", error);
      }
    });
    return this.syncChain;
  }

  /** Signs the player out if the teacher removed them while they were idle. */
  async checkStillPlaying() {
    if (!this.holding || !this.signedIn || this.needsInsert) return;
    try {
      if (!(await this.store.playerExists(this.player.id))) this.logout("removed");
    } catch {
      /* offline: the lock screen handles it */
    }
  }

  sendEvent(kind, extra = {}) {
    if (!this.holding || !this.signedIn) return;
    this.store
      .addEvent({
        session: this.player.code,
        player_id: this.player.id,
        name: this.player.name,
        kind,
        created_at: new Date().toISOString(),
        ...extra,
      })
      .catch(() => {});
  }

  /** Asks the server, not the local copy, whether the player may run code right now. */
  async confirmCanRun(levelIndex) {
    try {
      const [room, exists] = await Promise.all([
        this.store.fetchRoom(),
        this.needsInsert ? Promise.resolve(true) : this.store.playerExists(this.player.id),
      ]);
      if (!exists) {
        this.logout("removed");
        return { ok: false };
      }
      if (!isRoomActive(room) || !this.progress?.canOpen(levelIndex, room.unlocked)) return { ok: false };
      return { ok: true };
    } catch {
      return { ok: false, message: "Kunne ikke kontakte spillet. Tjek forbindelsen, og prøv igen." };
    }
  }
}
