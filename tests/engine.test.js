import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { LEVELS } from "../src/content/levels.js";
import { execute } from "../src/engine/execute.js";
import { replay } from "../src/engine/replay.js";
import { MAX_ACTIONS } from "../src/engine/world.js";
import { routeIntents } from "./helpers.js";

const mapsOf = (level) => [level.createMap(), ...level.testMaps()];

describe("maps", () => {
  it("can always be driven from start to goal", () => {
    for (let round = 0; round < 25; round++) {
      for (const level of LEVELS) {
        for (const map of mapsOf(level)) {
          const result = replay(map, { status: "done", actions: routeIntents(map) });
          assert.equal(result.status, "goal", `bane ${level.id}: ${result.msg}`);
        }
      }
    }
  });
});

describe("replay", () => {
  const firstTrip = LEVELS[0].createMap();

  it("ignores a status the sandbox claims for itself", () => {
    assert.equal(replay(firstTrip, { status: "goal", actions: [] }).status, "error");
    assert.equal(replay(firstTrip, { status: "done", actions: [] }).status, "stopped");
    assert.equal(replay(firstTrip, null).status, "error");
  });

  it("rejects a route through walls", () => {
    const result = replay(firstTrip, { status: "done", actions: Array(9).fill({ t: "move" }) });
    assert.equal(result.status, "crash");
    assert.equal(result.actions.at(-1).t, "crash");
  });

  it("rejects unknown orders", () => {
    assert.equal(replay(firstTrip, { status: "done", actions: [{ t: "teleport" }] }).status, "crash");
  });

  it("runs out of diesel after the action limit", () => {
    const spin = Array(MAX_ACTIONS + 1).fill({ t: "turn", r: 1 });
    const result = replay(firstTrip, { status: "done", actions: spin });
    assert.equal(result.status, "crash");
    assert.match(result.msg, /diesel/);
  });

  it("needs the right currency at a toll booth", () => {
    const map = LEVELS[6].testMaps()[0];
    const wrong = routeIntents(map).map((step) => (step.t === "pay" ? { ...step, v: "DKK" } : step));
    assert.equal(replay(map, { status: "done", actions: wrong }).status, "crash");
  });

  it("needs a correct package report", () => {
    const map = LEVELS[5].createMap();
    const intents = routeIntents(map);
    intents.at(-1).n = String(map.packages + 1);
    assert.equal(replay(map, { status: "done", actions: intents }).status, "crash");
    assert.equal(replay(map, { status: "done", actions: intents.slice(0, -1) }).status, "stopped");
  });

  it("fines personal data that leaves the EU", () => {
    const map = LEVELS[7].testMaps().find((candidate) => candidate.data);
    const withoutDrop = routeIntents(map).filter((step) => step.t !== "drop");
    const result = replay(map, { status: "done", actions: withoutDrop });
    assert.equal(result.status, "crash");
    assert.match(result.msg, /GDPR/);
  });
});

describe("execute", () => {
  const firstTrip = LEVELS[0].createMap();

  it("records intents, not outcomes", () => {
    const trace = execute(firstTrip, "frem();\nhøjre();\nlog('hej', 2);");
    assert.equal(trace.status, "done");
    assert.deepEqual(trace.actions, [{ t: "move" }, { t: "turn", r: 1 }, { t: "log", msg: "hej 2" }]);
  });

  it("stops at the first crash even if the program catches it", () => {
    const trace = execute(firstTrip, "try { venstre(); frem(); } catch (e) {}\nfrem(); frem();");
    assert.equal(trace.actions.filter((step) => step.t === "move").length, 1);
    assert.equal(replay(firstTrip, trace).status, "crash");
  });

  it("explains syntax errors and unknown commands in Danish", () => {
    assert.match(execute(firstTrip, "frem(;").msg, /Koden kan ikke læses/);
    assert.match(execute(firstTrip, "kørFrem();").msg, /"kørFrem" findes ikke/);
  });

  it("halts a loop that only asks questions", () => {
    const trace = execute(firstTrip, "while (true) { vægForan(); }");
    assert.equal(trace.status, "halt");
    assert.equal(replay(firstTrip, trace).status, "crash");
  });

  it("accepts the Danish aliases without special letters", () => {
    const trace = execute(firstTrip, "hojre(); vaegForan(); iMaal(); vejTilHojre();");
    assert.equal(trace.status, "done");
    assert.deepEqual(trace.actions, [{ t: "turn", r: 1 }]);
  });
});
