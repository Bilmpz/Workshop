import { replay } from "./replay.js";
import { uuid } from "../lib/random.js";

const TIMEOUT_MS = 3000;
const SANDBOX_URL = new URL("./sandbox.js", import.meta.url);

const TIMEOUT_MESSAGE =
  "Koden kørte i over 2 sekunder uden at blive færdig. Der er sikkert en uendelig løkke, fx en while, hvis betingelse aldrig bliver falsk.";

function runInSandbox(map, code) {
  return new Promise((resolve) => {
    const nonce = uuid();
    let worker;
    try {
      worker = new Worker(SANDBOX_URL, { type: "module", name: "route-eu-sandbox" });
    } catch {
      resolve({ status: "error", msg: "Din browser kan ikke køre koden. Prøv Chrome, Edge eller Firefox." });
      return;
    }

    const finish = (trace) => {
      clearTimeout(timer);
      worker.terminate();
      resolve(trace);
    };
    const timer = setTimeout(() => finish({ status: "error", msg: TIMEOUT_MESSAGE }), TIMEOUT_MS);

    worker.onmessage = (event) => {
      if (event.data?.nonce === nonce) finish(event.data);
    };
    worker.onerror = (event) => {
      event.preventDefault?.();
      finish({ status: "error", msg: "Koden kunne ikke køres." });
    };
    worker.postMessage({ nonce, map, code });
  });
}

/** Runs the code against every map, each in its own worker, and returns what it asked the truck to do. */
export const runTraces = (code, maps) => Promise.all(maps.map((map) => runInSandbox(map, code)));

/** Runs the code against every map and judges the results locally. */
export async function runProgram(code, maps) {
  const traces = await runTraces(code, maps);
  return maps.map((map, i) => replay(map, traces[i]));
}

/** The part of a trace the database judges: the orders, without the student's log lines. */
export const orders = (trace) => ({
  status: trace?.status ?? "error",
  actions: (Array.isArray(trace?.actions) ? trace.actions : []).filter((step) => step?.t !== "log"),
});
