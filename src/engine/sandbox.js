import { execute } from "./execute.js";
import { describeError } from "./errors.js";

const send = self.postMessage.bind(self);

self.onmessage = (event) => {
  const { nonce, map, code } = event.data ?? {};
  let result;
  try {
    result = execute(map, String(code ?? ""));
  } catch (error) {
    result = { status: "error", msg: describeError(error), actions: [] };
  }
  send({ nonce, ...result });
};
