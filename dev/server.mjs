#!/usr/bin/env node
// Runs the whole game on this machine: the site, and a Postgres (PGlite) with supabase/setup.sql
// and every migration applied, behind a small stand-in for the Supabase API.
//
//   npm run dev            → http://localhost:8787  (underviser-PIN: 1234)
//   PORT=9000 PIN=4242 npm run dev

import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { createDatabase, watchChanges } from "./database.js";
import { createApi } from "./postgrest.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const PORT = Number(process.env.PORT ?? 8787);
const PIN = process.env.PIN ?? "1234";
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

const db = await createDatabase({ pin: PIN });
const api = await createApi(db);
const streams = new Set();
await watchChanges(db, (change) => {
  for (const stream of streams) stream.write(`data: ${JSON.stringify(change)}\n\n`);
});

const devConfig = (origin) => `export const config = Object.freeze({
  version: "v2.0-dev",
  room: "AAU",
  supabase: Object.freeze({ url: ${JSON.stringify(origin)}, key: "dev", library: "/dev/shim.js" }),
});
`;

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const text = Buffer.concat(chunks).toString("utf8");
  return text ? JSON.parse(text) : {};
}

const send = (res, status, body, type = "application/json") => {
  res.writeHead(status, { "content-type": type, "cache-control": "no-store" });
  res.end(typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body));
};

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const headers = {
    "x-forwarded-for": req.headers["x-forwarded-for"] ?? req.socket.remoteAddress ?? "local",
  };
  try {
    if (req.method === "POST" && url.pathname.startsWith("/rpc/")) {
      return send(res, 200, await api.rpc(url.pathname.slice(5), await readBody(req), { headers }));
    }
    if (req.method === "POST" && url.pathname === "/select") {
      return send(res, 200, await api.select(await readBody(req), { headers }));
    }
    if (url.pathname === "/realtime") {
      res.writeHead(200, {
        "content-type": "text/event-stream",
        "cache-control": "no-store",
        connection: "keep-alive",
      });
      res.write(": connected\n\n");
      streams.add(res);
      req.on("close", () => streams.delete(res));
      return;
    }
    if (url.pathname === "/src/config.js") {
      return send(res, 200, devConfig(`http://${req.headers.host}`), TYPES[".js"]);
    }
    const path = normalize(
      join(ROOT, url.pathname === "/" ? "index.html" : decodeURIComponent(url.pathname)),
    );
    if (!path.startsWith(ROOT) || path.includes("node_modules") || path.includes(`${ROOT}.git`)) {
      return send(res, 404, "Not found", "text/plain");
    }
    return send(res, 200, await readFile(path), TYPES[extname(path)] ?? "application/octet-stream");
  } catch (error) {
    if (error.code === "ENOENT" || error.code === "EISDIR") return send(res, 404, "Not found", "text/plain");
    console.error(error);
    return send(res, 500, { data: null, error: { code: "XX000", message: error.message } });
  }
});

server.listen(PORT, () => {
  console.log(`ROUTE//EU kører på http://localhost:${PORT}  (underviser-PIN: ${PIN})`);
});
