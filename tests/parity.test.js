import assert from "node:assert/strict";
import { before, describe, it } from "node:test";

import { createDatabase } from "../dev/database.js";
import { execute } from "../src/engine/execute.js";
import { replay } from "../src/engine/replay.js";
import { orders } from "../src/engine/runner.js";
import { countLines } from "../src/game/scoring.js";
import { routeIntents } from "./helpers.js";

// The browser animates its own replay; the database's replay decides. They must agree.

let db;
let pool;
before(async () => {
  db = await createDatabase();
  pool = (await db.query("select level, key, map from route.maps order by level, key")).rows;
});

const sqlReplay = async (map, trace) =>
  (
    await db.query("select route.replay($1::jsonb, $2::jsonb) as status", [
      JSON.stringify(map),
      JSON.stringify(trace),
    ])
  ).rows[0].status;

function seeded(seed) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

/** Random programs in the students' language: commands, ifs and loops. They always stop. */
function randomProgram(random) {
  const pick = (list) => list[Math.floor(random() * list.length)];
  const command = () =>
    pick([
      "frem();",
      "frem();",
      "højre();",
      "venstre();",
      'betal("EUR");',
      'betal(land() === "SE" ? "SEK" : "PLN");',
      "rapport(antal);",
      "aflever();",
      'log("her", antal);',
      "antal++;",
    ]);
  const test = () =>
    pick([
      "vægForan()",
      "!vægForan()",
      "vejTilHøjre()",
      "vejTilVenstre()",
      "bomForan()",
      "pakkeHer()",
      "persondata()",
      "!iEU()",
      'land() === "DE"',
      "antal < 3",
    ]);
  const block = (depth) =>
    Array.from({ length: 1 + Math.floor(random() * 3) }, () => {
      const roll = random();
      if (depth < 2 && roll < 0.2) return `if (${test()}) {\n${block(depth + 1)}\n}`;
      if (depth < 2 && roll < 0.3) return `if (${test()}) ${command()}\nelse {\n${block(depth + 1)}\n}`;
      return command();
    }).join("\n");
  const body = block(0);
  switch (pick(["plain", "while", "for"])) {
    case "while":
      return `let antal = 0;\nwhile (!iMål()) {\n${body}\n}`;
    case "for":
      return `let antal = 0;\nfor (let i = 0; i < ${2 + Math.floor(random() * 14)}; i++) {\n${body}\n}`;
    default:
      return `let antal = 0;\n${body}`;
  }
}

const ODD_VALUES = [
  "EUR",
  " sek ",
  "pln\n",
  "DKK",
  "",
  "undefined",
  "null",
  "5",
  " 3 ",
  "0x3",
  "3e0",
  "-1",
  "1",
  "abc",
  "Infinity",
];

function mutate(actions, random) {
  const out = actions.map((step) => ({ ...step }));
  const pick = (list) => list[Math.floor(random() * list.length)];
  const edits = 1 + Math.floor(random() * 3);
  for (let i = 0; i < edits; i++) {
    const at = Math.floor(random() * (out.length + 1));
    switch (pick(["drop", "insert", "value", "swap", "junk"])) {
      case "drop":
        out.splice(at, 1);
        break;
      case "insert":
        out.splice(
          at,
          0,
          pick([
            { t: "move" },
            { t: "turn", r: 1 },
            { t: "turn", r: -1 },
            { t: "drop" },
            { t: "log", msg: "x" },
          ]),
        );
        break;
      case "value":
        if (out[at]?.t === "pay") out[at].v = pick(ODD_VALUES);
        else if (out[at]?.t === "report") out[at].n = pick(ODD_VALUES);
        else if (out[at]?.t === "turn") out[at].r = pick([-1, 1, "-1", "1", 0, null, "x"]);
        break;
      case "swap":
        if (at + 1 < out.length) [out[at], out[at + 1]] = [out[at + 1], out[at]];
        break;
      default:
        out.splice(
          at,
          0,
          pick([null, 7, "move", [], { t: "teleport" }, { t: ["move"] }, { t: "pay" }, { t: "report" }]),
        );
    }
  }
  return out;
}

describe("replay in the database", () => {
  it("agrees with the browser on correct routes", async () => {
    for (const { level, key, map } of pool) {
      const trace = { status: "done", actions: routeIntents(map) };
      assert.equal(await sqlReplay(map, trace), "goal", `${level}/${key}`);
      assert.equal(replay(map, trace).status, "goal", `${level}/${key}`);
    }
  });

  it("agrees with the browser on programs run in the sandbox", async () => {
    const random = seeded(99);
    for (const { level, key, map } of pool) {
      for (let i = 0; i < 6; i++) {
        const code = randomProgram(random);
        const trace = orders(execute(map, code));
        assert.equal(await sqlReplay(map, trace), replay(map, trace).status, `${level}/${key}:\n${code}`);
      }
    }
  });

  it("agrees with the browser on broken and forged routes", async () => {
    const random = seeded(2026);
    for (const { level, key, map } of pool) {
      const base = routeIntents(map);
      for (let i = 0; i < 12; i++) {
        const trace = {
          status: ["done", "done", "done", "halt", "error", "goal", undefined][Math.floor(random() * 7)],
          actions: mutate(base, random),
        };
        const browser = replay(map, trace).status;
        assert.equal(
          await sqlReplay(map, trace),
          browser,
          `${level}/${key} #${i}: ${JSON.stringify(trace).slice(0, 300)}`,
        );
      }
    }
  });

  it("runs out of diesel at the same step", async () => {
    const { map } = pool[0];
    for (const count of [399, 400, 401]) {
      const trace = { status: "done", actions: Array(count).fill({ t: "turn", r: 1 }) };
      assert.equal(await sqlReplay(map, trace), replay(map, trace).status, `${count} turns`);
    }
  });
});

describe("helpers in the database", () => {
  it("count lines like the editor", async () => {
    const random = seeded(7);
    const parts = [
      "frem();",
      "  ",
      "\t",
      "{",
      "}",
      ";",
      "// note",
      "/* a",
      "b */",
      "\n",
      "\n",
      "\n",
      "\r\n",
      " ",
      "if (x)",
      "*/",
      "/*",
      "//",
      "x",
      " ",
    ];
    const programs = seeded(3);
    const samples = ["", "\n\n", "/* only\n a comment */", "frem(); // done\n// skip", "{\n}\n;"];
    for (let i = 0; i < 50; i++) samples.push(randomProgram(programs));
    for (let i = 0; i < 400; i++) {
      samples.push(
        Array.from(
          { length: 1 + Math.floor(random() * 14) },
          () => parts[Math.floor(random() * parts.length)],
        ).join(""),
      );
    }
    for (const code of samples) {
      const { rows } = await db.query("select route.count_lines($1) as n", [code]);
      assert.equal(rows[0].n, countLines(code), JSON.stringify(code));
    }
  });

  it("read numbers like Number()", async () => {
    const samples = [
      "",
      " ",
      "5",
      " 5 ",
      "5.",
      ".5",
      "+5",
      "-5",
      "5e0",
      "5E+0",
      "1e400",
      "-1e400",
      "1e-400",
      "0x5",
      "0X1f",
      "0o17",
      "0b101",
      "-0x5",
      "0x",
      "0b2",
      "Infinity",
      "-Infinity",
      "infinity",
      "NaN",
      "5a",
      "\t5\n",
      " 5　",
      "1_000",
      "١",
      "00005",
      "0.1",
      "1e",
      "--1",
      "+-1",
      ".",
      "5.0000000000000001",
    ];
    for (const text of samples) {
      const { rows } = await db.query("select route.js_number($1) as n", [text]);
      const expected = Number(text);
      if (Number.isNaN(expected)) assert.equal(rows[0].n, null, JSON.stringify(text));
      else assert.equal(rows[0].n, expected, JSON.stringify(text));
    }
  });
});
