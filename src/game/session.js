import { LEVEL_COUNT } from "../content/levels.js";
import { localStore } from "../lib/storage.js";
import { BackendError } from "../net/backend.js";
import { PlayerState } from "./player-state.js";

export const NAME_PATTERN = /^[\p{L} .'-]+$/u;

const PLAYER_KEY = "route-eu.v2.player";
const REFRESH_MS = 30000;

const PROBLEMS = {
  network: "Kunne ikke kontakte spillet. Tjek forbindelsen, og prøv igen.",
  paused: "Spillet er sat på pause.",
  ended: "Spillet er slut.",
  not_started: "Spillet er ikke startet endnu.",
  locked: "Banen er ikke låst op endnu.",
  slow_down: "Vent et øjeblik, før du prøver igen.",
  ticket: "Kørslen tog for lang tid. Prøv igen.",
  too_large: "Koden er for lang.",
  too_early: "Du kan først springe over efter 4 forsøg.",
  already_passed: "Banen er allerede klaret.",
  last_level: "Den sidste bane kan ikke springes over.",
};

const JOIN_PROBLEMS = {
  name_taken: (name) => `Navnet ${name} er allerede taget. Tilføj fx første bogstav i dit efternavn.`,
  name_short: () => "Skriv dit navn (mindst 2 bogstaver).",
  name_long: () => "Dit navn må højst være 20 tegn.",
  name_chars: () => "Brug kun bogstaver i dit navn.",
  ended: () => "Spillet er slut. Der kan ikke komme nye spillere ind.",
  full: () => "Spillet er fuldt.",
  slow_down: () => "Mange logger ind lige nu. Prøv igen om et øjeblik.",
};

export const describeProblem = (error) => PROBLEMS[error?.code] ?? "Noget gik galt. Prøv igen.";

/**
 * The signed-in player. The database owns the progress; this keeps the player's key, the
 * latest copy of their row and the code they are writing.
 */
export class Session {
  constructor({ backend, onChange }) {
    this.backend = backend;
    this.onChange = onChange;
    this.player = null;
    this.state = null;
    this.hints = new Map();
    this.refreshing = null;
    this.restore();
    setInterval(() => this.refresh(), REFRESH_MS);
  }

  /** A player is stored in this browser. */
  get signedIn() {
    return Boolean(this.player);
  }

  /** The player's row has been loaded from the database. */
  get ready() {
    return Boolean(this.player && this.state);
  }

  get clockRunning() {
    return Boolean(this.state?.clockRunning);
  }

  clockMs() {
    return this.state ? this.state.clockAt(this.backend.now()) : 0;
  }

  get codeKey() {
    return `route-eu.v2.code.${this.player?.id}`;
  }

  restore() {
    const stored = localStore.get(PLAYER_KEY);
    const valid = stored?.id && stored?.token && stored?.session === this.backend.code;
    if (valid && stored.id === this.player?.id) return;
    this.player = valid ? stored : null;
    this.state = null;
    this.hints.clear();
  }

  /** Another tab signed in or out. */
  onStorage(key) {
    if (key !== PLAYER_KEY && key !== null) return;
    const before = this.player?.id;
    this.restore();
    if (this.player?.id === before) return;
    if (!this.player) {
      this.onChange?.("logout");
      return;
    }
    this.refresh().then(() => this.onChange?.("login"));
  }

  apply(row) {
    if (!row || (this.player && row.id !== this.player.id)) return;
    this.state = new PlayerState(row, LEVEL_COUNT);
    this.onChange?.("state");
  }

  /** Loads the player's row. Returns false when the connection failed. */
  refresh() {
    if (!this.player) return Promise.resolve(true);
    this.refreshing ??= this.request(() => this.backend.playerState(this.player))
      .then((result) => {
        if (result.data) this.apply(result.data);
        return !result.error || result.gone;
      })
      .finally(() => {
        this.refreshing = null;
      });
    return this.refreshing;
  }

  async request(work) {
    try {
      return { data: await work() };
    } catch (error) {
      if (!(error instanceof BackendError)) throw error;
      if (error.code === "unknown_player") {
        await this.lost();
        return { error, gone: true };
      }
      return { error, message: describeProblem(error) };
    }
  }

  /** The database no longer knows the player: the teacher removed them or reset the round. */
  async lost() {
    if (!this.player) return;
    const room = await this.backend.fetchRoom().catch(() => this.backend.state.room);
    this.logout(room.unlocked === 0 ? "reset" : "removed");
  }

  async login(rawName) {
    const name = rawName.trim().replace(/\s+/g, " ");
    if (name.length < 2) return { error: JOIN_PROBLEMS.name_short() };
    if (name.length > 20) return { error: JOIN_PROBLEMS.name_long() };
    if (!NAME_PATTERN.test(name)) return { error: JOIN_PROBLEMS.name_chars() };
    try {
      const { token, state } = await this.backend.join(name);
      this.player = { id: state.id, name: state.name, token, session: this.backend.code };
      localStore.set(PLAYER_KEY, this.player);
      this.hints.clear();
      this.state = new PlayerState(state, LEVEL_COUNT);
      this.onChange?.("login");
      return { ok: true };
    } catch (error) {
      if (!(error instanceof BackendError)) throw error;
      return { error: JOIN_PROBLEMS[error.code]?.(name) ?? describeProblem(error) };
    }
  }

  logout(reason = "logout") {
    if (this.player) localStore.remove(this.codeKey);
    localStore.remove(PLAYER_KEY);
    this.player = null;
    this.state = null;
    this.hints.clear();
    this.onChange?.(reason);
  }

  async ticket(index) {
    const result = await this.request(() => this.backend.ticket(this.player, index + 1));
    if (result.data) this.apply(result.data.state);
    return result;
  }

  async submit(ticket, source, traces) {
    const result = await this.request(() => this.backend.submit(this.player, ticket, source, traces));
    if (result.data) this.apply(result.data.state);
    return result;
  }

  async skip(index) {
    const result = await this.request(() => this.backend.skip(this.player, index + 1));
    if (result.data) this.apply(result.data);
    return result;
  }

  /** The hint text for a level. Costs points the first time, so it is fetched only on request. */
  async hint(index) {
    if (this.hints.has(index)) return { data: this.hints.get(index) };
    const result = await this.request(() => this.backend.hint(this.player, index + 1));
    if (!result.data) return result;
    this.hints.set(index, result.data.hint);
    this.apply(result.data.state);
    return { data: result.data.hint };
  }

  knownHint(index) {
    return this.hints.get(index) ?? null;
  }

  flag(kind, ms = 0) {
    if (!this.player) return;
    this.backend.flag(this.player, kind, ms).catch(() => {});
  }

  code(index) {
    return localStore.get(this.codeKey, {})[index] ?? null;
  }

  saveCode(index, source) {
    if (!this.player) return;
    const codes = localStore.get(this.codeKey, {});
    codes[index] = source;
    localStore.set(this.codeKey, codes);
  }
}
