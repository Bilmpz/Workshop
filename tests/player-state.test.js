import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { PlayerState } from "../src/game/player-state.js";
import { rankPlayers } from "../src/ui/scoreboard.js";

const row = (extra = {}) => ({
  id: "p",
  name: "Sofie",
  level: 1,
  score: 0,
  solved: 0,
  best: {},
  skipped: [],
  hinted: [],
  tries: {},
  score_time_ms: 0,
  clock_ms: 0,
  clock_since: null,
  ...extra,
});

describe("PlayerState", () => {
  it("maps database levels (from 1) to indexes (from 0)", () => {
    const state = new PlayerState(
      row({ best: { 1: 100, 2: 70 }, skipped: [3], hinted: [2], tries: { 4: 5 } }),
      8,
    );
    assert.equal(state.bestOf(1), 70);
    assert.equal(state.isHinted(1), true);
    assert.equal(state.isPassed(2), true);
    assert.equal(state.isSolved(2), false);
    assert.equal(state.triesOf(3), 5);
    assert.equal(state.frontier(), 3);
  });

  it("knows what is open and when the player waits", () => {
    const state = new PlayerState(row({ best: { 1: 100 } }), 8);
    assert.equal(state.canOpen(0, 1), true);
    assert.equal(state.canOpen(1, 1), false);
    assert.equal(state.isWaiting(1), true);
    assert.equal(state.hasOpenWork(1), false);
    assert.equal(state.canOpen(1, 2), true);
    assert.equal(state.canOpen(2, 3), false);
    assert.equal(state.isWaiting(2), false);
  });

  it("counts the clock from the database's start time", () => {
    const since = "2026-12-02T09:00:00.000+00:00";
    const state = new PlayerState(row({ clock_ms: 60000, clock_since: since }), 8);
    assert.equal(state.clockRunning, true);
    assert.equal(state.clockAt(Date.parse(since) + 2500), 62500);
    assert.equal(new PlayerState(row({ clock_ms: 5 }), 8).clockAt(Date.now()), 5);
  });
});

describe("rankPlayers", () => {
  it("ranks by points, then by the time the points were reached", () => {
    const players = {
      a: row({ id: "a", name: "A", score: 200, score_time_ms: 90000, joined_at: "2026-12-02T09:00:00Z" }),
      b: row({ id: "b", name: "B", score: 200, score_time_ms: 60000, joined_at: "2026-12-02T09:01:00Z" }),
      c: row({ id: "c", name: "C", score: 300, score_time_ms: 99000, joined_at: "2026-12-02T09:02:00Z" }),
      d: row({ id: "d", name: "D", score: 0, joined_at: "2026-12-02T08:00:00Z" }),
    };
    assert.deepEqual(
      rankPlayers(players).map((player) => player.id),
      ["c", "b", "a", "d"],
    );
  });
});
