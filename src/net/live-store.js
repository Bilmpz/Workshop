import { config } from "../config.js";
import { parseTime } from "../lib/format.js";
import { EMPTY_ROOM, roomFromRows, roomKeys } from "./room.js";

const REJECTED = "Databasen afviste ændringen. Tjek PIN-koden i tabellen admin_secret.";
const POLL_MS = 15000;
const POLL_OFFLINE_MS = 4000;
const ONLINE_GRACE_MS = 15000;

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = src;
    script.onload = resolve;
    script.onerror = () => reject(new Error("Kunne ikke hente Supabase-biblioteket."));
    document.head.append(script);
  });
}

function unwrap({ data, error }) {
  if (error) throw new Error(error.message);
  return data;
}

/**
 * Supabase-backed store. Student pages only listen to the rooms table; players and
 * events are followed only while the scoreboard or panel is open, to stay well below
 * the realtime message quota with a full class.
 */
export async function openLiveStore({ code, levelCount }) {
  if (!window.supabase) await loadScript(config.supabase.library);

  const options = { auth: { persistSession: false, autoRefreshToken: false } };
  const createClient = (extra = {}) =>
    window.supabase.createClient(config.supabase.url, config.supabase.key, { ...options, ...extra });
  const client = createClient();
  const keys = roomKeys(code, levelCount);
  const state = { room: EMPTY_ROOM, players: {}, events: [], online: true };
  const listeners = new Set();
  const emit = () => listeners.forEach((listener) => listener(state));

  let roomRows = {};
  const admin = { pin: null, client: null, clientPin: null };
  let realtimeOk = false;
  let lastFetch = 0;
  let pollTimer = null;
  let board = null;
  let closed = false;

  const applyRooms = (rows, replace) => {
    if (replace) roomRows = {};
    for (const row of rows) {
      if (keys.all.includes(row.session)) roomRows[row.session] = row;
    }
    state.room = roomFromRows(code, Object.values(roomRows), levelCount);
  };

  const updateOnline = () => {
    const online = realtimeOk || Date.now() - lastFetch < ONLINE_GRACE_MS;
    if (online !== state.online) {
      state.online = online;
      emit();
    }
  };

  async function fetchRoom() {
    const rows = unwrap(
      await client.from("rooms").select("session,paused,updated_at").in("session", keys.all),
    );
    applyRooms(rows ?? [], true);
    lastFetch = Date.now();
    state.online = true;
    emit();
    return state.room;
  }

  await fetchRoom();

  const roomChannel = client
    .channel(`room-${code}`)
    .on("postgres_changes", { event: "*", schema: "public", table: "rooms" }, ({ new: row }) => {
      if (!row?.session || !keys.all.includes(row.session)) return;
      applyRooms([row], false);
      emit();
    })
    .subscribe((status) => {
      realtimeOk = status === "SUBSCRIBED";
      if (realtimeOk) fetchRoom().catch(() => {});
      updateOnline();
    });

  const poll = async () => {
    if (closed) return;
    try {
      await fetchRoom();
    } catch {
      /* next poll retries */
    }
    updateOnline();
    pollTimer = setTimeout(poll, realtimeOk ? POLL_MS : POLL_OFFLINE_MS);
  };
  pollTimer = setTimeout(poll, POLL_MS);

  const newer = (a, b) => parseTime(a.updated_at) > parseTime(b.updated_at);

  async function loadBoard() {
    const players = unwrap(await client.from("players").select("*").eq("session", code));
    const events = unwrap(
      await client
        .from("events")
        .select("*")
        .eq("session", code)
        .order("created_at", { ascending: false })
        .limit(100),
    );
    const next = {};
    for (const player of players ?? []) {
      const known = state.players[player.id];
      next[player.id] = known && newer(known, player) ? known : player;
    }
    state.players = next;
    state.events = (events ?? []).reverse();
    emit();
  }

  const putPlayer = ({ new: row }) => {
    state.players = { ...state.players, [row.id]: row };
    emit();
  };

  function watchBoard(on) {
    if (on && !board) {
      const scoped = { schema: "public", filter: `session=eq.${code}` };
      board = client
        .channel(`board-${code}`)
        .on("postgres_changes", { ...scoped, event: "INSERT", table: "players" }, putPlayer)
        .on("postgres_changes", { ...scoped, event: "UPDATE", table: "players" }, putPlayer)
        .on("postgres_changes", { event: "DELETE", schema: "public", table: "players" }, ({ old }) => {
          if (!old?.id || !state.players[old.id]) return;
          const { [old.id]: _removed, ...rest } = state.players;
          state.players = rest;
          emit();
        })
        .on("postgres_changes", { ...scoped, event: "INSERT", table: "events" }, ({ new: event }) => {
          state.events = [...state.events, event].slice(-100);
          emit();
        })
        .on("postgres_changes", { event: "DELETE", schema: "public", table: "events" }, ({ old }) => {
          const before = state.events.length;
          state.events = state.events.filter((event) => event.id !== old?.id);
          if (state.events.length !== before) emit();
        })
        .subscribe((status) => {
          if (status === "SUBSCRIBED") loadBoard().catch(() => {});
        });
    } else if (!on && board) {
      client.removeChannel(board);
      board = null;
    }
  }

  const adminClient = () => {
    if (!admin.client || admin.clientPin !== admin.pin) {
      admin.client = createClient({ global: { headers: { "x-admin-pin": admin.pin ?? "" } } });
      admin.clientPin = admin.pin;
    }
    return admin.client;
  };

  async function putRooms(rows) {
    if (!rows.length) return;
    const updatedAt = new Date().toISOString();
    const saved = unwrap(
      await adminClient()
        .from("rooms")
        .upsert(rows.map((row) => ({ ...row, updated_at: updatedAt })))
        .select("session,paused,updated_at"),
    );
    if (!saved?.length) throw new Error(REJECTED);
    applyRooms(saved, false);
    emit();
  }

  return {
    mode: "live",
    code,
    state,
    subscribe(listener) {
      listeners.add(listener);
      listener(state);
      return () => listeners.delete(listener);
    },
    watchBoard,
    fetchRoom,
    async listNames() {
      const rows = unwrap(await client.from("players").select("name").eq("session", code));
      return (rows ?? []).map((row) => row.name);
    },
    async insertPlayer(row) {
      unwrap(await client.from("players").upsert(row));
    },
    async updatePlayer(row) {
      const updated = unwrap(await client.from("players").update(row).eq("id", row.id).select("id"));
      return Boolean(updated?.length);
    },
    async playerExists(id) {
      const rows = unwrap(await client.from("players").select("id").eq("id", id).limit(1));
      return Boolean(rows?.length);
    },
    async addEvent(event) {
      const { error } = await client.from("events").insert(event);
      if (error) console.warn(error.message);
    },
    async verifyPin(pin) {
      return unwrap(await client.rpc("check_pin", { p: pin })) === true;
    },
    useAdminPin(pin) {
      admin.pin = pin;
    },
    setPaused: (paused) => putRooms([{ session: keys.pause, paused }]),
    unlockLevel: (level) => putRooms([{ session: keys.level(level), paused: false }]),
    setEnded: (ended) => putRooms([{ session: keys.end, paused: ended }]),
    async resetRound() {
      const db = adminClient();
      unwrap(await db.from("events").delete().eq("session", code));
      const removed = unwrap(await db.from("players").delete().eq("session", code).select("id"));
      if (Object.keys(state.players).length && !removed?.length) throw new Error(REJECTED);
      state.players = {};
      state.events = [];
      const changed = Object.values(roomRows)
        .filter((row) => row.session !== keys.pause)
        .filter((row) => (row.session === keys.end ? row.paused : !row.paused))
        .map((row) => ({ session: row.session, paused: row.session !== keys.end }));
      await putRooms(changed);
      emit();
    },
    async removePlayer(id) {
      const db = adminClient();
      unwrap(await db.from("events").delete().eq("player_id", id));
      const removed = unwrap(await db.from("players").delete().eq("id", id).select("id"));
      if (!removed?.length) throw new Error(REJECTED);
      const { [id]: _removed, ...rest } = state.players;
      state.players = rest;
      state.events = state.events.filter((event) => event.player_id !== id);
      emit();
    },
    close() {
      closed = true;
      clearTimeout(pollTimer);
      client.removeChannel(roomChannel);
      if (board) client.removeChannel(board);
      listeners.clear();
    },
  };
}
