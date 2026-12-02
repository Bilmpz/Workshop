import assert from "node:assert/strict";
import { before, describe, it } from "node:test";

import { routeIntents } from "./helpers.js";
import { PIN, openGameDatabase } from "./game-db.js";

const MINUTE = 60000;
const lines = (count) => Array.from({ length: count }, (_, i) => `frem(); // ${i + 1}`).join("\n");

let game;
before(async () => {
  game = await openGameDatabase();
});

const rejects = (promise, code) =>
  assert.rejects(promise, (error) => {
    assert.equal(error.message, code);
    return true;
  });

describe("what a student can do with the publishable key", () => {
  const denied = /permission denied/;

  it("cannot write a single row directly", async () => {
    const room = await game.classroom();
    const player = await room.join("Mads");
    for (const sql of [
      "update public.players set score = 800",
      "insert into public.players (id, session, name) values (gen_random_uuid(), 'T1', 'Fake')",
      "delete from public.players",
      "insert into public.events (session, name, kind, points) values ('T1', 'x', 'solve', 100)",
      "delete from public.events",
      "update public.rooms set paused = false",
      "insert into public.rooms (session, paused) values ('X-bane-1', false)",
      "truncate public.players",
    ]) {
      await assert.rejects(game.asAnon(sql), denied, sql);
    }
    const [row] = (await game.asAnon("select score from public.players where id = $1", [player.id])).rows;
    assert.equal(row.score, 0);
  });

  it("cannot read the PIN, the player keys or the maps", async () => {
    for (const sql of [
      "select * from public.admin_secret",
      "select * from route.secrets",
      "select * from route.maps",
      "select * from route.levels",
      "select * from route.admin_sessions",
      "select public.check_pin('4242')",
      "select public.is_admin()",
      "select route.unscramble('', '')",
      "select route.replay('{}', '{}')",
    ]) {
      await assert.rejects(game.asAnon(sql), denied, sql);
    }
  });

  it("can read the scoreboard tables", async () => {
    for (const table of ["players", "events", "rooms"]) {
      await game.asAnon(`select * from public.${table} limit 1`);
    }
  });

  it("cannot act as another player", async () => {
    const room = await game.classroom();
    const victim = await room.join("Ida");
    await rejects(game.call("route_state", { p_player: victim.id, p_token: "gæt" }), "unknown_player");
    await rejects(game.call("route_state", { p_player: victim.id, p_token: null }), "unknown_player");
  });
});

describe("joining", () => {
  it("checks the name", async () => {
    const room = await game.classroom();
    await rejects(room.join(" a "), "name_short");
    await rejects(room.join("a".repeat(21)), "name_long");
    for (const name of ["Ida2", "<b>Ida</b>", "Ida​", "Ida‮", "x@y"]) {
      await rejects(room.join(name), "name_chars");
    }
    await room.join("Anne-Sofie O'Neil");
    await room.join("Øjvind Ærø");
  });

  it("keeps names unique per room, whatever the case", async () => {
    const room = await game.classroom();
    await room.join("Sofie");
    await rejects(room.join("sofie"), "name_taken");
    await rejects(room.join("  SOFIE "), "name_taken");
    const other = await game.classroom();
    await other.join("Sofie");
  });

  it("is closed when the game has ended", async () => {
    const room = await game.classroom();
    await room.admin("unlock");
    await room.admin("end");
    await rejects(room.join("Sen"), "ended");
  });
});

describe("levels open one at a time", () => {
  it("waits for the teacher to start", async () => {
    const room = await game.classroom();
    const player = await room.join("Emil");
    await rejects(room.ticket(player, 1), "not_started");
    await room.admin("unlock");
    const issued = await room.ticket(player, 1);
    assert.equal(issued.maps.length, 1);
    await rejects(room.ticket(player, 2), "locked");
  });

  it("only opens the next level after the teacher unlocks it", async () => {
    const room = await game.classroom();
    const player = await room.join("Freja");
    await room.admin("unlock");
    const result = await room.play(player, 1);
    assert.equal(result.outcome.kind, "solved");
    await rejects(room.ticket(player, 2), "locked");
    await room.admin("unlock");
    assert.equal((await room.play(player, 2)).outcome.kind, "solved");
  });

  it("needs the previous level passed", async () => {
    const room = await game.classroom();
    const player = await room.join("Karl");
    await room.admin("unlock");
    await room.admin("unlock");
    await rejects(room.ticket(player, 2), "locked");
  });

  it("refuses everything while paused and after the end", async () => {
    const room = await game.classroom();
    const player = await room.join("Liva");
    await room.admin("unlock");
    const issued = await room.ticket(player, 1);
    await room.admin("pause");
    await rejects(room.ticket(player, 1), "paused");
    await rejects(room.submit(player, issued.ticket, "", [{ status: "done", actions: [] }]), "paused");
    await rejects(game.call("route_hint", { ...room.as(player), p_level: 1 }), "paused");
    await room.admin("resume");
    await room.ticket(player, 1);
    await room.admin("end");
    await rejects(room.ticket(player, 1), "ended");
  });
});

describe("the database judges every run", () => {
  it("scores by lines over par and the hint", async () => {
    const room = await game.classroom();
    const player = await room.join("Noah");
    await room.admin("unlock");
    await room.admin("unlock");
    const first = await room.play(player, 1, `${lines(10)}\n// slut\n/* ${lines(3)} */`);
    assert.deepEqual([first.outcome.score, first.outcome.lines], [100, 10]);
    await game.call("route_hint", { ...room.as(player), p_level: 2 });
    const second = await room.play(player, 2, "{\n  frem();\n}\n;\n\nhøjre();");
    assert.deepEqual([second.outcome.score, second.outcome.lines, second.outcome.hinted], [70, 2, true]);
    const state = second.state;
    assert.equal(state.score, 170);
    assert.equal(state.solved, 2);
  });

  it("rejects orders the program could not have produced", async () => {
    const room = await game.classroom();
    const player = await room.join("Alma");
    await room.admin("unlock");
    const issued = await room.ticket(player, 1);
    const through = { status: "done", actions: Array(9).fill({ t: "move" }) };
    const result = await room.submit(player, issued.ticket, "frem();", [through]);
    assert.deepEqual(result.results, ["crash"]);
    assert.equal(result.outcome.kind, "failed");
    assert.equal(result.state.score, 0);
  });

  it("does not trust a status the browser claims", async () => {
    const room = await game.classroom();
    const player = await room.join("Oscar");
    await room.admin("unlock");
    const issued = await room.ticket(player, 1);
    const result = await room.submit(player, issued.ticket, "", [{ status: "goal", actions: [] }]);
    assert.deepEqual(result.results, ["error"]);
  });

  it("tests random levels on maps the browser did not choose", async () => {
    const room = await game.classroom();
    const player = await room.join("Ella");
    for (let i = 0; i < 5; i++) await room.admin("unlock");
    for (let level = 1; level <= 4; level++) await room.play(player, level);
    const issued = await room.ticket(player, 5);
    assert.equal(issued.maps.length, 5);
    assert.equal(new Set(issued.maps.map((map) => JSON.stringify(map.cells))).size, 5);
    const onlyFirst = routeIntents(issued.maps[0]);
    const traces = issued.maps.map(() => ({ status: "done", actions: onlyFirst }));
    const result = await room.submit(player, issued.ticket, "hardcoded", traces);
    assert.equal(result.results[0], "goal");
    assert.equal(result.outcome.kind, "unstable");
  });

  it("uses each ticket once, for 15 minutes", async () => {
    const room = await game.classroom();
    const player = await room.join("Vigga");
    await room.admin("unlock");
    const issued = await room.ticket(player, 1);
    const traces = [{ status: "done", actions: routeIntents(issued.maps[0]) }];
    await room.submit(player, issued.ticket, "", traces);
    await rejects(room.submit(player, issued.ticket, "", traces), "ticket");
    const late = await room.ticket(player, 1);
    game.advance(16 * MINUTE);
    await rejects(room.submit(player, late.ticket, "", traces), "ticket");
  });

  it("needs one result per map, and not another player's ticket", async () => {
    const room = await game.classroom();
    const one = await room.join("Asta");
    const two = await room.join("Bertil");
    await room.admin("unlock");
    const issued = await room.ticket(one, 1);
    await rejects(room.submit(one, issued.ticket, "", []), "bad_traces");
    const again = await room.ticket(one, 1);
    await rejects(room.submit(two, again.ticket, "", [{ status: "done", actions: [] }]), "ticket");
  });

  it("only raises a score, and logs solve, improve and finish", async () => {
    const room = await game.classroom();
    const player = await room.join("Holger");
    for (let i = 0; i < 8; i++) await room.admin("unlock");
    assert.equal((await room.play(player, 1)).outcome.score, 100);
    assert.equal((await room.play(player, 2, lines(3))).outcome.score, 90);
    const worse = await room.play(player, 2, lines(4));
    assert.deepEqual([worse.outcome.score, worse.outcome.improved, worse.state.best["2"]], [80, false, 90]);
    const better = await room.play(player, 2);
    assert.deepEqual([better.outcome.improved, better.outcome.previous, better.state.score], [true, 90, 200]);
    for (let level = 3; level <= 8; level++) await room.play(player, level);
    const { rows } = await game.asAnon(
      "select kind, level, points from public.events where player_id = $1 order by id",
      [player.id],
    );
    assert.deepEqual(
      rows.map((row) => row.kind),
      ["join", "solve", "solve", "improve", ...Array(6).fill("solve"), "finish"],
    );
    assert.equal(rows[3].points, 10);
  });
});

describe("time", () => {
  it("runs only while there is an open level, and never during pause", async () => {
    const room = await game.classroom();
    const player = await room.join("Clara");
    game.advance(5 * MINUTE);
    assert.equal((await room.state(player)).clock_since, null);

    await room.admin("unlock");
    game.advance(2 * MINUTE);
    await room.admin("pause");
    game.advance(10 * MINUTE);
    await room.admin("resume");
    game.advance(1 * MINUTE);
    const solved = await room.play(player, 1);
    assert.equal(solved.state.score_time_ms, 3 * MINUTE);
    assert.equal(solved.state.clock_since, null, "stopped while waiting for level 2");

    game.advance(7 * MINUTE);
    await room.admin("unlock");
    game.advance(30000);
    const state = await room.state(player);
    assert.equal(state.clock_ms, 3 * MINUTE);
    assert.notEqual(state.clock_since, null);
  });

  it("keeps the time a score was reached when the player improves later", async () => {
    const room = await game.classroom();
    const player = await room.join("Bodil");
    await room.admin("unlock");
    game.advance(MINUTE);
    await room.play(player, 1, lines(11));
    game.advance(MINUTE);
    const again = await room.play(player, 1);
    assert.equal(again.state.score_time_ms, MINUTE, "waiting: the clock stood still");
  });

  it("stops when the game ends", async () => {
    const room = await game.classroom();
    const player = await room.join("Otto");
    await room.admin("unlock");
    game.advance(MINUTE);
    await room.admin("end");
    game.advance(10 * MINUTE);
    const state = await room.state(player);
    assert.deepEqual([state.clock_ms, state.clock_since], [MINUTE, null]);
  });
});

describe("hints and skipping", () => {
  it("hands out the hint only through the database, and only for open levels", async () => {
    const room = await game.classroom();
    const player = await room.join("Lærke");
    await room.admin("unlock");
    await rejects(game.call("route_hint", { ...room.as(player), p_level: 2 }), "locked");
    const { hint, state } = await game.call("route_hint", { ...room.as(player), p_level: 1 });
    assert.match(hint, /frem\(\)/);
    assert.deepEqual([state.hinted, state.hints], [[1], 1]);
    const again = await game.call("route_hint", { ...room.as(player), p_level: 1 });
    assert.equal(again.state.hints, 1);
  });

  it("lets a stuck player skip after four failed runs, but not the last level", async () => {
    const room = await game.classroom();
    const player = await room.join("Viggo");
    await room.admin("unlock");
    const skip = (level) => game.call("route_skip", { ...room.as(player), p_level: level });
    for (let i = 0; i < 3; i++) await room.fail(player, 1);
    await rejects(skip(1), "too_early");
    await room.fail(player, 1);
    const state = await skip(1);
    assert.deepEqual(state.skipped, [1]);
    await rejects(skip(1), "already_passed");
  });
});

describe("the teacher", () => {
  it("signs in with the PIN and gets a key that expires", async () => {
    const login = await game.call("route_admin_login", { p_pin: PIN }, { source: "10.9.9.9" });
    assert.equal(login.ok, true);
    const check = () =>
      game.call("route_admin", { p_admin: login.token, p_session: "TX", p_action: "check" });
    assert.equal((await check()).ok, true);
    game.advance(13 * 60 * MINUTE);
    assert.deepEqual(await check(), { ok: false, error: "forbidden" });
  });

  it("cannot be locked out by students guessing the PIN", async () => {
    const school = "192.0.2.7";
    const { token } = await game.call("route_admin_login", { p_pin: PIN }, { source: school });
    for (let i = 0; i < 20; i++) {
      assert.equal(
        (await game.call("route_admin_login", { p_pin: `${i}` }, { source: school })).error,
        "forbidden",
      );
    }
    assert.equal((await game.call("route_admin_login", { p_pin: PIN }, { source: school })).error, "locked");
    const still = await game.call(
      "route_admin",
      { p_admin: token, p_session: "TY", p_action: "check" },
      { source: school },
    );
    assert.equal(still.ok, true);
    assert.equal((await game.call("route_admin_login", { p_pin: PIN }, { source: "198.51.100.1" })).ok, true);
    game.advance(11 * MINUTE);
    assert.equal((await game.call("route_admin_login", { p_pin: PIN }, { source: school })).ok, true);
  });

  it("resets a round and removes players", async () => {
    const room = await game.classroom();
    const keep = await room.join("Ingrid");
    const gone = await room.join("Troels");
    await room.admin("unlock");
    await room.play(keep, 1);
    const removed = await game.call("route_admin_remove", { p_admin: room.adminToken, p_player: gone.id });
    assert.equal(removed.ok, true);
    await rejects(room.state(gone), "unknown_player");
    const reset = await room.admin("reset");
    assert.equal(reset.room.unlocked, 0);
    await rejects(room.state(keep), "unknown_player");
    const { rows } = await game.asAnon("select count(*)::int as n from public.events where session = $1", [
      room.code,
    ]);
    assert.equal(rows[0].n, 0);
  });

  it("unlocks levels in order and refuses bad actions", async () => {
    const room = await game.classroom();
    for (let i = 1; i <= 8; i++) assert.equal((await room.admin("unlock")).room.unlocked, i);
    assert.deepEqual(await room.admin("unlock"), { ok: false, error: "all_open" });
    assert.deepEqual(await room.admin("drop table"), { ok: false, error: "bad_action" });
    const fake = await game.call("route_admin", { p_admin: "x", p_session: room.code, p_action: "pause" });
    assert.deepEqual(fake, { ok: false, error: "forbidden" });
  });
});

describe("limits", () => {
  it("slows down a player who asks for tickets in a loop", async () => {
    const room = await game.classroom();
    const player = await room.join("Spam");
    await room.admin("unlock");
    for (let i = 0; i < 40; i++) await room.ticket(player, 1);
    await rejects(room.ticket(player, 1), "slow_down");
    game.advance(MINUTE + 1000);
    await room.ticket(player, 1);
  });

  it("caps the size of a submission and the time away", async () => {
    const room = await game.classroom();
    const player = await room.join("Stor");
    await room.admin("unlock");
    const issued = await room.ticket(player, 1);
    await rejects(
      room.submit(player, issued.ticket, "x".repeat(20001), [{ status: "done", actions: [] }]),
      "too_large",
    );
    await game.call("route_flag", { ...room.as(player), p_kind: "away", p_ms: 99999999 });
    await rejects(game.call("route_flag", { ...room.as(player), p_kind: "score", p_ms: 0 }), "bad_flag");
    const state = await room.state(player);
    assert.deepEqual(state.flags, { away: 1, awayMs: 3600000 });
  });
});
