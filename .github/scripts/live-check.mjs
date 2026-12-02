// Plays the published site as a student. The route for level 1 is worked out from the map at
// run time, so no solution is stored here.
import { chromium } from "playwright";

const SITE = process.env.SITE;
const NAME = "Robot Kontrol";
const failures = [];
const log = (text) => console.log(`[${new Date().toISOString().slice(11, 19)}] ${text}`);
const check = (ok, label) => {
  log(`${ok ? "ok  " : "FEJL"} ${label}`);
  if (!ok) failures.push(label);
};

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));
page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
const waitFor = (fn, arg, timeout) => page.waitForFunction(fn, arg, { timeout, polling: 500 });
const bodyHas = (text) => document.body.innerText.includes(text);

await page.goto(SITE, { waitUntil: "networkidle" });
await page.waitForSelector("#name", { state: "visible", timeout: 60000 });
check(await page.evaluate(() => document.title), `siden er oppe: ${await page.title()}`);
await page.fill("#name", NAME);
await page.click("#login-button");
await waitFor(bodyHas, "Spillet starter, når underviseren siger til", 30000);
check(true, "eleven venter på start");

await waitFor(() => document.querySelector(".ticket h2") && !document.body.innerText.includes("Spillet starter"), null, 300000);
check(true, `bane 1 er åben: ${await page.textContent(".ticket h2")}`);

const code = await page.evaluate(async () => {
  const base = new URL("src/", document.baseURI).href;
  const { firstTrip } = await import(`${base}content/maps.js`);
  const { DIRECTIONS } = await import(`${base}engine/world.js`);
  const map = firstTrip();
  const key = (x, y) => `${x},${y}`;
  const previous = new Map([[key(map.start.x, map.start.y), null]]);
  const queue = [[map.start.x, map.start.y]];
  while (queue.length) {
    const [x, y] = queue.shift();
    for (const [dx, dy] of DIRECTIONS) {
      const [nx, ny] = [x + dx, y + dy];
      if (nx < 0 || ny < 0 || nx >= map.w || ny >= map.h || map.cells[ny][nx] === "#" || previous.has(key(nx, ny))) continue;
      previous.set(key(nx, ny), [x, y]);
      queue.push([nx, ny]);
    }
  }
  const path = [];
  for (let at = [map.goal.x, map.goal.y]; at; at = previous.get(key(...at))) path.unshift(at);
  const lines = [];
  let dir = map.start.dir;
  for (let i = 1; i < path.length; i++) {
    const heading = DIRECTIONS.findIndex(([dx, dy]) => dx === path[i][0] - path[i - 1][0] && dy === path[i][1] - path[i - 1][1]);
    const turn = (heading - dir + 4) % 4;
    if (turn === 1) lines.push("højre();");
    if (turn === 3) lines.push("venstre();");
    dir = heading;
    lines.push("frem();");
  }
  return lines.join(" ");
});
await page.evaluate((source) => {
  const editor = document.querySelector("#code");
  editor.value = source;
  editor.dispatchEvent(new Event("input"));
}, code);
await page.click("#run");
await waitFor(() => ["Leveret", "Crash", "Fejl", "Ikke i mål"].includes(document.querySelector("#status")?.textContent) && !document.querySelector("#run").disabled, null, 60000);
check((await page.textContent("#status")) === "Leveret", `kørslen blev godkendt af databasen: ${await page.textContent("#status")}`);
await page.waitForTimeout(1500);
check((await page.textContent("#me")).includes("100 p"), `point i topbjælken: ${(await page.textContent("#me")).replace(/\s+/g, " ").trim()}`);

await waitFor(bodyHas, "PAUSE", 300000);
check(true, "pausen vises (via realtime)");
const refused = await page.evaluate(async () => {
  const { config } = await import(new URL("src/config.js", document.baseURI).href);
  const player = JSON.parse(localStorage.getItem("route-eu.v2.player"));
  const headers = { apikey: config.supabase.key, authorization: `Bearer ${config.supabase.key}`, "content-type": "application/json" };
  const call = (fn, body) =>
    fetch(`${config.supabase.url}/rest/v1/rpc/${fn}`, { method: "POST", headers, body: JSON.stringify(body) }).then((r) => r.json());
  const write = await fetch(`${config.supabase.url}/rest/v1/players?id=eq.${player.id}`, {
    method: "PATCH",
    headers,
    body: JSON.stringify({ score: 800 }),
  }).then((r) => r.status);
  const ticket = await call("route_ticket", { p_player: player.id, p_token: player.token, p_level: 1 });
  return { write, ticket: ticket.message };
});
check(refused.ticket === "paused", `kørsel under pause afvises af databasen (${refused.ticket})`);
check(refused.write >= 400, `direkte ændring af egne point afvises (${refused.write})`);
await page.evaluate(() => document.querySelectorAll(".lock, [data-lock]").forEach((el) => el.remove()));
await page.waitForTimeout(1500);
check(await page.evaluate(bodyHas, "PAUSE"), "pauseskærmen kommer igen, når den slettes");

await page.goto(`${SITE}#scoreboard`, { waitUntil: "networkidle" });
await waitFor((name) => document.querySelector("#rank")?.textContent.includes(name), NAME, 30000).catch(() => {});
check(await page.evaluate((name) => document.querySelector("#rank")?.textContent.includes(name), NAME), "scoreboardet viser eleven");
await page.screenshot({ path: "scoreboard.png" });

check(errors.length === 0, `ingen fejl i browseren ${errors.length ? JSON.stringify(errors.slice(0, 5)) : ""}`);
await browser.close();
if (failures.length) process.exit(1);
