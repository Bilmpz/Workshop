import { World, Crash, MAX_ACTIONS, MESSAGES } from "./world.js";
import { COMMANDS, COMMAND_ALIASES } from "./commands.js";
import { describeError } from "./errors.js";

const MAX_QUESTIONS = 20000;
const MAX_LOGS = 200;

class Stop extends Error {}

/** Runs a student program against a map and records what it asked the truck to do. */
export function execute(map, code) {
  const world = new World(map);
  const actions = [];
  let moves = 0;
  let questions = 0;
  let logs = 0;
  let halted = null;

  const stop = (status, msg) => {
    halted = { status, msg };
    throw new Stop();
  };

  const guard = () => {
    if (halted) throw new Stop();
  };

  const act = (intent, perform) => {
    guard();
    if (moves >= MAX_ACTIONS) stop("halt", MESSAGES.outOfDiesel);
    moves += 1;
    actions.push(intent);
    try {
      perform();
    } catch (error) {
      if (error instanceof Crash) stop("done", null);
      throw error;
    }
  };

  const ask = (read) => {
    guard();
    questions += 1;
    if (questions > MAX_QUESTIONS) {
      stop(
        "halt",
        moves
          ? "Koden spurgte 20.000 gange uden at flytte lastbilen. Der er sikkert en uendelig løkke."
          : "Løkken kører, men lastbilen gør ingenting. Skriv frem(); inde mellem { og }.",
      );
    }
    return read();
  };

  const api = {
    frem: () => act({ t: "move" }, () => world.forward()),
    venstre: () => act({ t: "turn", r: -1 }, () => world.turn(-1)),
    højre: () => act({ t: "turn", r: 1 }, () => world.turn(1)),
    vægForan: () => ask(() => world.wallAhead()),
    vejTilHøjre: () => ask(() => world.roadRight()),
    vejTilVenstre: () => ask(() => world.roadLeft()),
    iMål: () => ask(() => world.atGoal),
    land: () => ask(() => world.landAhead()),
    bomForan: () => ask(() => world.boomAhead()),
    betal: (value) => act({ t: "pay", v: String(value) }, () => world.pay(value)),
    pakkeHer: () => ask(() => world.packageHere()),
    rapport: (value) => act({ t: "report", n: String(value) }, () => world.report(value)),
    persondata: () => ask(() => world.carrying),
    iEU: () => ask(() => world.euAhead()),
    aflever: () => act({ t: "drop" }, () => world.drop()),
    log: (...parts) => {
      guard();
      logs += 1;
      if (logs <= MAX_LOGS) actions.push({ t: "log", msg: parts.map(String).join(" ") });
    },
  };

  const names = [...COMMANDS, ...Object.keys(COMMAND_ALIASES)];
  const bindings = names.map((name) => api[COMMAND_ALIASES[name] ?? name]);

  let program;
  try {
    program = new Function(...names, code);
  } catch (error) {
    return { status: "error", msg: describeError(error), actions: [] };
  }

  try {
    program(...bindings);
  } catch (error) {
    if (!(error instanceof Stop) && !halted) {
      return { status: "error", msg: describeError(error), actions };
    }
  }

  if (halted?.status === "halt") return { status: "halt", msg: halted.msg, actions };
  return { status: "done", actions };
}
