import { createDatabase } from "../dev/database.js";
import { createApi } from "../dev/postgrest.js";
import { routeIntents } from "./helpers.js";

export const PIN = "4242";

export class RpcError extends Error {
  constructor({ code, message }) {
    super(message);
    this.code = code;
  }
}

/**
 * The real migrations in an in-memory Postgres, called the way the browser calls Supabase:
 * as the anon role, with a clock the test controls.
 */
export async function openGameDatabase() {
  const db = await createDatabase({ pin: PIN });
  const api = await createApi(db);
  let clock = Date.parse("2026-12-02T09:00:00Z");
  let sessions = 0;

  const call = async (fn, args = {}, { source = "10.0.0.1" } = {}) => {
    const { data, error } = await api.rpc(fn, args, {
      now: new Date(clock).toISOString(),
      headers: { "x-forwarded-for": source },
    });
    if (error) throw new RpcError(error);
    return data;
  };

  const asAnon = (sql, params) => api.asAnon((tx) => tx.query(sql, params));
  const advance = (ms) => {
    clock += ms;
  };

  /** A fresh classroom with its own room code, and the teacher signed in. */
  async function classroom() {
    sessions += 1;
    const code = `T${sessions}`;
    const { token: adminToken } = await call("route_admin_login", { p_pin: PIN });
    const admin = (action) => call("route_admin", { p_admin: adminToken, p_session: code, p_action: action });

    const join = async (name) => {
      const { token, state } = await call("route_join", { p_session: code, p_name: name });
      return { id: state.id, token, state };
    };
    const as = (player) => ({ p_player: player.id, p_token: player.token });
    const state = (player) => call("route_state", as(player));
    const ticket = (player, level) => call("route_ticket", { ...as(player), p_level: level });
    const submit = (player, ticketId, code, traces) =>
      call("route_submit", { ...as(player), p_ticket: ticketId, p_code: code, p_traces: traces });

    /**
     * Drives the shortest route on every map the database hands out. The source text only
     * decides the line count, so no level's solution has to live in this public repository.
     */
    const play = async (player, level, source = "frem();") => {
      const issued = await ticket(player, level);
      const traces = issued.maps.map((map) => ({ status: "done", actions: routeIntents(map) }));
      return submit(player, issued.ticket, source, traces);
    };

    /** A run that never reaches the goal. */
    const fail = async (player, level) => {
      const issued = await ticket(player, level);
      return submit(
        player,
        issued.ticket,
        "venstre();",
        issued.maps.map(() => ({ status: "done", actions: [] })),
      );
    };

    return { code, adminToken, admin, join, as, state, ticket, submit, play, fail };
  }

  return { db, api, call, asAnon, advance, now: () => clock, classroom };
}
