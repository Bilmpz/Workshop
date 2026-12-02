import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { describe, it } from "node:test";

import { PGlite } from "@electric-sql/pglite";
import { SUPABASE_PRELUDE } from "../dev/database.js";

// The release job applies every migration plus supabase/checks.sql in one transaction on the
// live database. Here the same happens on a copy of the database as it looked in v1.

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const migrations = readdirSync(new URL("../supabase/migrations/", import.meta.url))
  .filter((file) => file.endsWith(".sql"))
  .sort()
  .map((file) => read(`supabase/migrations/${file}`));

async function v1Database() {
  const db = new PGlite();
  await db.exec(SUPABASE_PRELUDE);
  await db.exec(read("supabase/setup.sql").replace("values ('SKIFT-MIG')", "values ('2468')"));
  await db.exec(`
    insert into public.players (id, session, name, score, solved, best)
    select gen_random_uuid(), 'AAU', 'Elev ' || g, g * 10, 1, '{"v": 1}' from generate_series(1, 16) g;
    insert into public.events (session, name, kind) values ('AAU', 'Elev 1', 'join');
    insert into public.rooms (session, paused) values ('AAU-bane-1', false), ('AAU-bane-2', false), ('AAU-slut', true)
      on conflict (session) do nothing;
    update public.rooms set paused = true where session = 'AAU';`);
  return db;
}

const release = (db) => db.exec(["begin;", ...migrations, read("supabase/checks.sql"), "commit;"].join("\n"));

describe("upgrading the live database", () => {
  it("keeps the PIN and the old results, and starts a clean round", async () => {
    const db = await v1Database();
    await release(db);
    const one = async (sql) => (await db.query(sql)).rows[0];
    assert.equal((await one("select pin from public.admin_secret")).pin, "2468");
    assert.equal((await one("select count(*)::int as n from route.v1_players")).n, 16);
    assert.equal((await one("select count(*)::int as n from public.players")).n, 0);
    assert.equal((await one("select count(*)::int as n from public.players where session = 'ZZCHECK'")).n, 0);
    const rooms = (await db.query("select session, paused from public.rooms order by session")).rows;
    assert.deepEqual(rooms, [
      { session: "AAU", paused: false },
      { session: "AAU-bane-1", paused: true },
      { session: "AAU-bane-2", paused: true },
      { session: "AAU-slut", paused: false },
    ]);
  });

  it("can run again without losing anything", async () => {
    const db = await v1Database();
    await release(db);
    await db.exec("insert into public.events (session, name, kind) values ('AAU', 'Ny', 'join')");
    await release(db);
    assert.equal((await db.query("select count(*)::int as n from public.events")).rows[0].n, 1);
    assert.equal((await db.query("select count(*)::int as n from route.v1_players")).rows[0].n, 16);
  });

  it("rolls everything back when a check fails", async () => {
    const db = await v1Database();
    await db.exec("delete from public.admin_secret");
    await assert.rejects(release(db), /admin_secret er tom/);
    await db.exec("rollback");
    const columns = await db.query(
      "select 1 from information_schema.columns where table_name = 'players' and column_name = 'clock_ms'",
    );
    assert.equal(columns.rows.length, 0);
    assert.equal((await db.query("select count(*)::int as n from public.players")).rows[0].n, 16);
  });
});
