import { createClient } from "@supabase/supabase-js";

const url = "https://azgwfkevijzrvgrheqeb.supabase.co";
const key = "sb_publishable_x2YSt8MfjV1FRwaOdEiUAw_cfPMoAK7";
const code = "CI-SMOKE";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const show = (label, value) => console.log(`## ${label}: ${typeof value === "string" ? value : JSON.stringify(value)}`);
const sb = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

show("rooms in-filter", await sb.from("rooms").select("session,paused,updated_at").in("session", ["AAU", "AAU-slut", "AAU-bane-1"]));
const cols = await sb.from("players").select("id,session,name,level,score,solved,best,attempts,hints,last_result,level_started_at,updated_at,joined_at").limit(1);
show("players columns", cols.error ?? `ok (${cols.data.length} rows sampled)`);
const ev = await sb.from("events").select("*").limit(1);
show("events keys", ev.error ?? Object.keys(ev.data[0] ?? {}));
show("player count per session", (await sb.from("players").select("session")).data?.reduce((a, p) => ((a[p.session] = (a[p.session] ?? 0) + 1), a), {}));

const seen = [];
const channel = sb
  .channel("smoke")
  .on("postgres_changes", { event: "*", schema: "public", table: "players", filter: `session=eq.${code}` }, (p) => seen.push(p))
  .subscribe((status) => show("realtime status", status));
await sleep(4000);

const id = crypto.randomUUID();
const now = new Date().toISOString();
show("insert", (await sb.from("players").upsert({ id, session: code, name: "Smoke", level: 1, score: 0, solved: 0, best: {}, attempts: 0, hints: 0, joined_at: now, updated_at: now, level_started_at: now })).error ?? "ok");
const upd = await sb.from("players").update({ score: 10, best: { v: 1 } }).eq("id", id).select("id");
show("update returning rows", upd.error ?? upd.data.length);
const gone = await sb.from("players").update({ score: 10 }).eq("id", crypto.randomUUID()).select("id");
show("update missing row", gone.error ?? gone.data.length);
show("event insert", (await sb.from("events").insert({ session: code, player_id: id, name: "Smoke", kind: "join", created_at: now })).error ?? "ok");
show("check_pin wrong", await sb.rpc("check_pin", { p: "definitely-not-the-pin" }));
show("unknown rpc", (await sb.rpc("route_version")).error);
await sleep(4000);
show("realtime payloads", seen.length);
if (seen[0]) show("first payload", { eventType: seen[0].eventType, commit_timestamp: seen[0].commit_timestamp, updated_at: seen[0].new?.updated_at, keys: Object.keys(seen[0]) });
const openapi = await fetch(`${url}/rest/v1/`, { headers: { apikey: key } });
show("openapi status", openapi.status);
if (openapi.ok) {
  const spec = await openapi.json();
  show("rpc paths", Object.keys(spec.paths ?? {}).filter((p) => p.startsWith("/rpc/")));
}
const mgmt = await fetch("https://api.supabase.com/v1/projects", { headers: { Authorization: "Bearer invalid" } });
show("management api reachable", mgmt.status);
await sb.removeChannel(channel);
process.exit(0);
