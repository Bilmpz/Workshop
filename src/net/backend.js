import { config } from "../config.js";
import { parseTime } from "../lib/format.js";
import { EMPTY_ROOM, roomFromRows, roomKeys } from "./room.js";

export const BACKEND_VERSION = 2;

const POLL_MS = 15000;
const POLL_OFFLINE_MS = 4000;
const ONLINE_GRACE_MS = 15000;
const FEED_SIZE = 100;

export class BackendError extends Error {
  constructor(code, detail = code) {
    super(detail);
    this.name = "BackendError";
    this.code = code;
  }
}

function toError(error) {
  if (error?.code === "P0001") return new BackendError(error.message);
  if (error?.code === "PGRST202") return new BackendError("outdated", error.message);
  if (!error?.code) return new BackendError("network", error?.message ?? "");
  return new BackendError("server", `${error.code}: ${error.message}`);
}

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = src;
    script.onload = resolve;
    script.onerror = () => reject(new BackendError("network", "Kunne ikke hente Supabase-biblioteket."));
    document.head.append(script);
  });
}

/**
 * The connection to the game database. Pages only read tables; every change goes through
 * the route_* functions, which decide what is allowed. Players and events are followed only
 * while the scoreboard or panel is open, to stay well below the realtime quota.
 */
export async function openBackend({ code, levelCount }) {
  if (!window.supabase) await loadScript(config.supabase.library);
  const client = window.supabase.createClient(config.supabase.url, config.supabase.key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const keys = roomKeys(code, levelCount);
  const state = { room: EMPTY_ROOM, players: {}, events: [], online: true };
  const listeners = new Set();
  const emit = () => listeners.forEach((listener) => listener(state));

  let offset = 0;
  let lastContact = 0;
  let realtimeOk = false;
  let roomRows = {};
  let pollTimer = null;
  let board = null;

  const noteServerTime = (serverNow, sentAt) => {
    if (!Number.isFinite(serverNow)) return;
    offset = serverNow - (sentAt + Date.now()) / 2;
  };

  async function call(fn, args = {}) {
    const sentAt = Date.now();
    let response;
    try {
      response = await client.rpc(fn, args);
    } catch (error) {
      throw new BackendError("network", error?.message);
    }
    if (response.error) throw toError(response.error);
    lastContact = Date.now();
    const { data } = response;
    noteServerTime(data?.now ?? data?.state?.now, sentAt);
    return data;
  }

  async function select(query) {
    const { data, error } = await query;
    if (error) throw toError(error);
    lastContact = Date.now();
    return data ?? [];
  }

  const hello = await call("route_hello");
  if (hello?.version !== BACKEND_VERSION) {
    throw new BackendError(hello?.version > BACKEND_VERSION ? "client-outdated" : "outdated");
  }

  const applyRooms = (rows, replace) => {
    if (replace) roomRows = {};
    for (const row of rows) {
      if (keys.all.includes(row.session)) roomRows[row.session] = row;
    }
    state.room = roomFromRows(code, Object.values(roomRows), levelCount);
  };

  const updateOnline = () => {
    const online = realtimeOk || Date.now() - lastContact < ONLINE_GRACE_MS;
    if (online !== state.online) {
      state.online = online;
      emit();
    }
  };

  async function fetchRoom() {
    const rows = await select(
      client.from("rooms").select("session,paused,updated_at").in("session", keys.all),
    );
    applyRooms(rows, true);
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
    try {
      await fetchRoom();
    } catch {
      /* the next poll retries */
    }
    updateOnline();
    pollTimer = setTimeout(poll, realtimeOk ? POLL_MS : POLL_OFFLINE_MS);
  };
  pollTimer = setTimeout(poll, POLL_MS);

  const newer = (a, b) => parseTime(a.updated_at) > parseTime(b.updated_at);

  async function loadBoard() {
    const [players, events] = await Promise.all([
      select(client.from("players").select("*").eq("session", code)),
      select(
        client
          .from("events")
          .select("*")
          .eq("session", code)
          .order("created_at", { ascending: false })
          .limit(FEED_SIZE),
      ),
    ]);
    const next = {};
    for (const player of players) {
      const known = state.players[player.id];
      next[player.id] = known && newer(known, player) ? known : player;
    }
    state.players = next;
    state.events = events.reverse();
    emit();
  }

  const putPlayer = ({ new: row }) => {
    if (!row?.id) return;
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
          state.events = [...state.events, event].slice(-FEED_SIZE);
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

  const asPlayer = (player) => ({ p_player: player.id, p_token: player.token });

  async function admin(token, action) {
    const result = await call("route_admin", { p_admin: token, p_session: code, p_action: action });
    if (!result?.ok) throw new BackendError(result?.error ?? "server");
    if (action !== "check" && action !== "logout") await fetchRoom().catch(() => {});
    if (action === "reset") await loadBoard().catch(() => {});
    return result;
  }

  return {
    code,
    state,
    hello,
    now: () => Date.now() + offset,
    subscribe(listener) {
      listeners.add(listener);
      listener(state);
      return () => listeners.delete(listener);
    },
    fetchRoom,
    watchBoard,
    loadBoard,
    join: (name) => call("route_join", { p_session: code, p_name: name }),
    playerState: (player) => call("route_state", asPlayer(player)),
    ticket: (player, level) => call("route_ticket", { ...asPlayer(player), p_level: level }),
    submit: (player, ticket, source, traces) =>
      call("route_submit", { ...asPlayer(player), p_ticket: ticket, p_code: source, p_traces: traces }),
    hint: (player, level) => call("route_hint", { ...asPlayer(player), p_level: level }),
    skip: (player, level) => call("route_skip", { ...asPlayer(player), p_level: level }),
    flag: (player, kind, ms = 0) =>
      call("route_flag", { ...asPlayer(player), p_kind: kind, p_ms: Math.round(Math.min(ms, 3600000)) }),
    adminLogin: (pin) => call("route_admin_login", { p_pin: pin }),
    admin,
    async removePlayer(token, playerId) {
      const result = await call("route_admin_remove", { p_admin: token, p_player: playerId });
      if (!result?.ok) throw new BackendError(result?.error ?? "server");
      const { [playerId]: _removed, ...rest } = state.players;
      state.players = rest;
      state.events = state.events.filter((event) => event.player_id !== playerId);
      emit();
    },
    close() {
      clearTimeout(pollTimer);
      client.removeChannel(roomChannel);
      if (board) client.removeChannel(board);
      listeners.clear();
    },
  };
}
