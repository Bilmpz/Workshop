import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { isRoomActive, roomFromRows, roomKeys } from "../src/net/room.js";

const row = (session, paused, updated = "2026-12-02T13:05:00.000+00:00") => ({
  session,
  paused,
  updated_at: updated,
});

describe("room state", () => {
  it("is not started when only the pause row exists", () => {
    const room = roomFromRows("AAU", [row("AAU", false)], 8);
    assert.equal(room.unlocked, 0);
    assert.equal(room.round, null);
    assert.equal(isRoomActive(room), false);
  });

  it("counts unlocked levels from level 1 without gaps", () => {
    const rows = [
      row("AAU", false),
      row("AAU-bane-1", false),
      row("AAU-bane-2", false),
      row("AAU-bane-4", false),
    ];
    assert.equal(roomFromRows("AAU", rows, 8).unlocked, 2);
  });

  it("treats a locked level row as locked", () => {
    const rows = [row("AAU-bane-1", false), row("AAU-bane-2", true)];
    assert.equal(roomFromRows("AAU", rows, 8).unlocked, 1);
  });

  it("derives the round from when level 1 was unlocked", () => {
    const a = roomFromRows("AAU", [row("AAU-bane-1", false, "2026-12-02T13:05:00.123+00:00")], 8);
    const b = roomFromRows("AAU", [row("AAU-bane-1", false, "2026-12-02 13:05:00.123456+00")], 8);
    assert.equal(a.round, b.round);
    assert.ok(a.round);
  });

  it("reads pause and end", () => {
    const room = roomFromRows("AAU", [row("AAU", true), row("AAU-bane-1", false), row("AAU-slut", true)], 8);
    assert.equal(room.paused, true);
    assert.equal(room.ended, true);
    assert.equal(isRoomActive(room), false);
  });

  it("ignores rows from other rooms", () => {
    const room = roomFromRows("AAU", [row("AAU", false), row("XYZ-bane-1", false)], 8);
    assert.equal(room.unlocked, 0);
  });

  it("lists every key the room uses", () => {
    const keys = roomKeys("AAU", 3);
    assert.deepEqual(keys.all, ["AAU", "AAU-slut", "AAU-bane-1", "AAU-bane-2", "AAU-bane-3"]);
  });
});
