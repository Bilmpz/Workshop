import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { Clock } from "../src/game/clock.js";
import { Progress } from "../src/game/progress.js";
import { compareStandings, countLines, isPossibleScore, levelScore } from "../src/game/scoring.js";

describe("clock", () => {
  it("only counts time while running", () => {
    const clock = new Clock();
    clock.start(1000);
    assert.equal(clock.elapsed(4000), 3000);
    clock.stop(5000);
    assert.equal(clock.elapsed(99000), 4000);
    clock.start(100000);
    clock.stop(101500);
    assert.equal(clock.ms, 5500);
  });

  it("ignores a running span that is days old", () => {
    const clock = new Clock({ ms: 1000, since: 0 });
    assert.equal(clock.elapsed(7 * 24 * 3600 * 1000), 1000);
  });
});

describe("progress", () => {
  it("opens levels in order and only when unlocked", () => {
    const progress = new Progress("p");
    assert.equal(progress.canOpen(0, 0), false);
    assert.equal(progress.canOpen(0, 1), true);
    assert.equal(progress.canOpen(1, 3), false);
    progress.recordSolve(0, 100, 0);
    assert.equal(progress.canOpen(1, 3), true);
    assert.equal(progress.canOpen(1, 1), false);
  });

  it("knows when a player is waiting for the teacher", () => {
    const progress = new Progress("p");
    progress.recordSolve(0, 100, 0);
    assert.equal(progress.isWaiting(1, 8), true);
    assert.equal(progress.hasOpenWork(1, 8), false);
    assert.equal(progress.hasOpenWork(2, 8), true);
    progress.skipped[1] = true;
    assert.equal(progress.frontier(8), 2);
  });

  it("stamps the time at which the score was reached", () => {
    const progress = new Progress("p");
    progress.clock.start(0);
    progress.recordSolve(0, 80, 30000);
    assert.equal(progress.scoreTime, 30000);
    progress.clock.stop(40000);
    progress.recordSolve(0, 100, 90000);
    assert.equal(progress.total, 100);
    assert.equal(progress.scoreTime, 40000, "improving while the clock is stopped costs no time");
    progress.recordSolve(0, 90, 95000);
    assert.equal(progress.best[0], 100, "a worse run never lowers the best score");
  });

  it("counts failed attempts until the level is solved", () => {
    const progress = new Progress("p");
    progress.recordFailure(0);
    progress.recordFailure(0);
    progress.recordSolve(0, 100, 0);
    progress.recordFailure(0);
    assert.equal(progress.attempts[0], 2);
  });
});

describe("format", () => {
  it("formats durations for the clock and the scoreboard", async () => {
    const { formatDuration } = await import("../src/lib/format.js");
    assert.equal(formatDuration(65400), "1:05");
    assert.equal(formatDuration(65400, { tenths: true }), "1:05,4");
    assert.equal(formatDuration(3723000), "1:02:03");
  });
});

describe("scoring", () => {
  it("counts lines without comments, braces or blank lines", () => {
    assert.equal(countLines("// start\nwhile (!iMål()) {\n  frem();\n}\n\n/* slut */"), 2);
  });

  it("subtracts for lines over par and for hints, never below 20", () => {
    assert.equal(levelScore({ lines: 4, par: 4, hinted: false }), 100);
    assert.equal(levelScore({ lines: 6, par: 4, hinted: false }), 80);
    assert.equal(levelScore({ lines: 4, par: 4, hinted: true }), 70);
    assert.equal(levelScore({ lines: 40, par: 4, hinted: true }), 20);
  });

  it("knows which level scores are possible", () => {
    assert.equal(isPossibleScore(100, false), true);
    assert.equal(isPossibleScore(100, true), false);
    assert.equal(isPossibleScore(75, false), false);
    assert.equal(isPossibleScore(10, false), false);
  });

  it("ranks by points, then by the time the points were reached", () => {
    const players = [
      { name: "Ali", score: 300, time: 90000, joined: 1 },
      { name: "Bo", score: 400, time: 200000, joined: 2 },
      { name: "Cai", score: 300, time: 60000, joined: 3 },
    ];
    assert.deepEqual(
      players.sort(compareStandings).map((p) => p.name),
      ["Bo", "Cai", "Ali"],
    );
  });
});
