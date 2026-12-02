import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { PlayerState } from "../src/game/player-state.js";
import { chooseLock } from "../src/ui/screens.js";

const room = (extra = {}) => ({ known: true, paused: false, ended: false, unlocked: 1, startedAt: 0, ...extra });
const student = {
  signedIn: true,
  ready: true,
  state: new PlayerState({ id: "p", name: "Sofie", best: {}, skipped: [], hinted: [], tries: {} }, 8),
};
const lockFor = (route, roomState, extra = {}) =>
  chooseLock({ route, room: roomState, online: true, session: student, game: {}, isAdmin: false, ...extra });

describe("chooseLock", () => {
  it("keeps the panel reachable during a pause, so the teacher can sign in and resume", () => {
    assert.equal(lockFor("panel", room({ paused: true })), null);
    assert.equal(lockFor("panel", room({ paused: true }), { isAdmin: true }), null);
  });

  it("locks the game and the scoreboard hard for students during a pause", () => {
    for (const route of ["spil", "scoreboard"]) {
      const lock = lockFor(route, room({ paused: true }));
      assert.equal(lock.kind, "paused");
      assert.equal(lock.hard, true);
    }
  });

  it("lets a signed-in teacher step past the pause to the panel", () => {
    const lock = lockFor("scoreboard", room({ paused: true }), { isAdmin: true, toPanel: () => {} });
    assert.equal(lock.hard, false);
    assert.equal(lock.action.label, "Gå til panelet");
  });

  it("makes a student wait for the start and for the next level", () => {
    assert.equal(lockFor("spil", room({ unlocked: 0 })).kind, "waiting-start");
    const solved = {
      ...student,
      state: new PlayerState({ id: "p", name: "Sofie", best: { 1: 100 }, skipped: [], hinted: [], tries: {}, solved: 1 }, 8),
    };
    assert.equal(lockFor("spil", room(), { session: solved }).kind, "waiting");
    assert.equal(lockFor("spil", room({ unlocked: 2 }), { session: solved }), null);
  });
});
