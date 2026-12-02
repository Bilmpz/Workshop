import { World, Crash, MAX_ACTIONS, MESSAGES } from "./world.js";

const MAX_LOGS = 200;
const MAX_MESSAGE = 400;

const clean = (message) => String(message ?? "").slice(0, MAX_MESSAGE);

function perform(world, step) {
  switch (step.t) {
    case "move":
      return world.forward();
    case "turn":
      return world.turn(step.r);
    case "pay":
      return world.pay(step.v);
    case "report":
      return world.report(step.n);
    case "drop":
      return world.drop();
    default:
      throw new Crash("Lastbilen fik en ordre, den ikke forstod.");
  }
}

/**
 * Replays the intents a sandbox reported on a fresh world. The sandbox output is
 * untrusted: only what survives the replay counts.
 */
export function replay(map, trace) {
  const world = new World(map);
  const actions = [];
  const steps = Array.isArray(trace?.actions) ? trace.actions : [];
  let moves = 0;
  let logs = 0;

  try {
    for (const step of steps) {
      if (!step || typeof step !== "object") continue;
      if (step.t === "log") {
        logs += 1;
        if (logs <= MAX_LOGS) actions.push({ t: "log", msg: clean(step.msg) });
        continue;
      }
      if (moves >= MAX_ACTIONS) return { status: "crash", msg: MESSAGES.outOfDiesel, actions };
      moves += 1;
      actions.push(perform(world, step));
    }
  } catch (error) {
    if (!(error instanceof Crash)) throw error;
    if (error.cell) actions.push({ t: "crash", ...error.cell });
    return { status: "crash", msg: error.message, actions };
  }

  switch (trace?.status) {
    case "error":
      return { status: "error", msg: clean(trace.msg), actions };
    case "halt":
      return { status: "crash", msg: clean(trace.msg), actions };
    case "done":
      return { ...world.outcome(actions.some((a) => a.t === "move")), actions };
    default:
      return { status: "error", msg: "Koden kunne ikke køres.", actions: [] };
  }
}
