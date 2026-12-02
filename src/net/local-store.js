import { config } from "../config.js";
import { localStore } from "../lib/storage.js";
import { uuid } from "../lib/random.js";
import { EMPTY_ROOM, roomFromRows, roomKeys } from "./room.js";

/** Same interface as the live store, backed by localStorage. Only shares data between tabs. */
export function openLocalStore({ code, levelCount }) {
  const storageKey = `route-eu.v1.local.room.${code}`;
  const keys = roomKeys(code, levelCount);
  const state = { room: EMPTY_ROOM, players: {}, events: [], online: true };
  const listeners = new Set();
  let memory = { rooms: {}, players: {}, events: [] };
  let channel = null;

  const read = () => localStore.get(storageKey, null) ?? memory;

  const refresh = () => {
    const data = read();
    state.room = roomFromRows(code, Object.values(data.rooms ?? {}), levelCount);
    state.players = { ...data.players };
    state.events = [...(data.events ?? [])];
    listeners.forEach((listener) => listener(state));
  };

  const write = (mutate) => {
    const data = read();
    mutate(data);
    memory = data;
    localStore.set(storageKey, data);
    channel?.postMessage("change");
    refresh();
  };

  const putRoom = (session, paused) =>
    write((data) => {
      data.rooms[session] = { session, paused, updated_at: new Date().toISOString() };
    });

  const onStorage = (event) => {
    if (event.key === storageKey) refresh();
  };

  try {
    channel = new BroadcastChannel(storageKey);
    channel.onmessage = refresh;
  } catch {
    channel = null;
  }
  window.addEventListener("storage", onStorage);
  refresh();

  return {
    mode: "local",
    code,
    state,
    subscribe(listener) {
      listeners.add(listener);
      listener(state);
      return () => listeners.delete(listener);
    },
    watchBoard() {},
    async fetchRoom() {
      refresh();
      return state.room;
    },
    async listNames() {
      return Object.values(read().players).map((player) => player.name);
    },
    async insertPlayer(row) {
      write((data) => {
        data.players[row.id] = { ...data.players[row.id], ...row };
      });
    },
    async updatePlayer(row) {
      if (!read().players[row.id]) return false;
      write((data) => {
        data.players[row.id] = { ...data.players[row.id], ...row };
      });
      return true;
    },
    async playerExists(id) {
      return Boolean(read().players[id]);
    },
    async addEvent(event) {
      write((data) => {
        data.events = [...data.events, { id: uuid(), ...event }].slice(-100);
      });
    },
    async verifyPin(pin) {
      return pin === config.localPin;
    },
    useAdminPin() {},
    setPaused: async (paused) => putRoom(keys.pause, paused),
    unlockLevel: async (level) => putRoom(keys.level(level), false),
    setEnded: async (ended) => putRoom(keys.end, ended),
    async resetRound() {
      write((data) => {
        const now = new Date().toISOString();
        for (const row of Object.values(data.rooms)) {
          if (row.session !== keys.pause) {
            row.paused = row.session !== keys.end;
            row.updated_at = now;
          }
        }
        data.players = {};
        data.events = [];
      });
    },
    async removePlayer(id) {
      write((data) => {
        delete data.players[id];
        data.events = data.events.filter((event) => event.player_id !== id);
      });
    },
    close() {
      listeners.clear();
      window.removeEventListener("storage", onStorage);
      channel?.close();
    },
  };
}
