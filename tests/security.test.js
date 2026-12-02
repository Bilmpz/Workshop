import assert from "node:assert/strict";
import { createHash, createHmac, randomBytes } from "node:crypto";
import { describe, it } from "node:test";

import { LEVELS, hintSalt } from "../src/content/levels.js";
import { roomFromRows } from "../src/net/room.js";
import { auditPlayer } from "../src/security/audit.js";
import { isSignedRow, signRow } from "../src/security/record.js";
import { canonical, isSealed, seal } from "../src/security/seal.js";
import { hmacSha256, sha256, toHex } from "../src/security/sha256.js";
import { lock, unlock } from "../src/security/vault.js";

describe("sha256", () => {
  it("matches node:crypto", () => {
    for (let size = 0; size < 200; size += 7) {
      const message = randomBytes(size);
      const key = randomBytes(size % 90);
      assert.equal(toHex(sha256(message)), createHash("sha256").update(message).digest("hex"));
      assert.equal(toHex(hmacSha256(key, message)), createHmac("sha256", key).update(message).digest("hex"));
    }
  });
});

describe("seal", () => {
  it("does not depend on key order", () => {
    assert.equal(canonical({ b: 1, a: [2, { d: 3, c: 4 }] }), canonical({ a: [2, { c: 4, d: 3 }], b: 1 }));
    assert.equal(isSealed({ b: 1, a: 2 }, seal({ a: 2, b: 1 })), true);
  });

  it("breaks when anything changes", () => {
    const signature = seal({ score: 300 });
    assert.equal(isSealed({ score: 301 }, signature), false);
    assert.equal(isSealed({ score: 300 }, "nope"), false);
  });
});

describe("hints", () => {
  it("are not stored as plain text but decode for every level", () => {
    for (const level of LEVELS) {
      assert.doesNotMatch(level.hint, /while|frem|for \(/);
      const text = unlock(level.hint, hintSalt(level));
      assert.match(text, /___/, `bane ${level.id} skal være et skelet`);
    }
    assert.equal(unlock(lock("æøå ✓", "x"), "x"), "æøå ✓");
  });
});

describe("audit", () => {
  const room = roomFromRows(
    "AAU",
    [
      { session: "AAU-bane-1", paused: false, updated_at: "2026-12-02T13:00:00.000Z" },
      { session: "AAU-bane-2", paused: false, updated_at: "2026-12-02T13:10:00.000Z" },
    ],
    8,
  );

  const honest = () =>
    signRow({
      id: "1d6f7c2e-6b0a-4d2f-9a51-3c8e1b2a4f60",
      session: "AAU",
      name: "Sofie",
      level: 2,
      score: 190,
      solved: 2,
      best: {
        v: 1,
        round: room.round,
        lv: { 1: 100, 2: 90 },
        sk: [],
        h: [],
        st: 245000,
        t: { ms: 250000, run: false },
        f: { lock: 0, away: 0, awayMs: 0, edit: 0 },
      },
    });

  it("accepts an untouched row", () => {
    const row = honest();
    assert.equal(isSignedRow(row), true);
    assert.deepEqual(auditPlayer(row, room, 8).problems, []);
  });

  it("catches points written straight to the database", () => {
    const row = { ...honest(), score: 1000 };
    const { ok, problems } = auditPlayer(row, room, 8);
    assert.equal(ok, false);
    assert.ok(problems.includes("Pointene er ændret uden om spillet"));
    assert.ok(problems.includes("Point passer ikke med banerne"));
  });

  it("catches levels solved before they were unlocked, even when re-signed", () => {
    const base = honest();
    const row = signRow({
      ...base,
      score: 290,
      solved: 3,
      best: { ...base.best, lv: { 1: 100, 2: 90, 3: 100 } },
    });
    assert.ok(auditPlayer(row, room, 8).problems.some((text) => text.includes("bane 3")));
  });

  it("catches impossible scores and times", () => {
    const base = honest();
    const row = signRow({ ...base, score: 175, best: { ...base.best, lv: { 1: 100, 2: 75 }, st: 1000 } });
    const { problems } = auditPlayer(row, room, 8);
    assert.ok(problems.some((text) => text.includes("75 point")));
    assert.ok(problems.includes("Umuligt hurtig tid"));
  });

  it("reports behaviour without hiding the player", () => {
    const base = honest();
    const row = signRow({ ...base, best: { ...base.best, f: { lock: 2, away: 1, awayMs: 64000, edit: 0 } } });
    const { ok, flags } = auditPlayer(row, room, 8);
    assert.equal(ok, true);
    assert.deepEqual(
      flags.map((flag) => flag.text),
      ["Prøvede at omgå pausen ×2", "Forlod spillet ×1 (1:04)"],
    );
  });

  it("rejects rows from the old version", () => {
    assert.equal(auditPlayer({ id: "x", score: 0, solved: 0, best: { 0: 100 } }, room, 8).ok, false);
  });
});
