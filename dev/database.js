import { readFileSync, readdirSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

const ROOT = new URL("../supabase/", import.meta.url);

/** The roles and publication Supabase provides, so the real SQL files run unchanged. */
export const SUPABASE_PRELUDE = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin;
  grant usage on schema public to anon, authenticated, service_role;
  create publication supabase_realtime;
`;

export const migrationFiles = () =>
  readdirSync(new URL("migrations/", ROOT))
    .filter((file) => file.endsWith(".sql"))
    .sort()
    .map((file) => ({ name: file, sql: readFileSync(new URL(`migrations/${file}`, ROOT), "utf8") }));

/** A Postgres with supabase/setup.sql and every migration applied, as on the real project. */
export async function createDatabase({ pin = "4242", migrations = true } = {}) {
  const db = new PGlite();
  await db.exec(SUPABASE_PRELUDE);
  await db.exec(
    readFileSync(new URL("setup.sql", ROOT), "utf8").replace("values ('SKIFT-MIG')", `values ('${pin}')`),
  );
  if (migrations) await migrate(db);
  return db;
}

export async function migrate(db) {
  for (const { sql } of migrationFiles()) {
    await db.transaction((tx) => tx.exec(sql));
  }
}

/** Supabase Realtime stand-in: every change to the game tables is passed to `onChange`. */
export async function watchChanges(db, onChange) {
  await db.exec(`
    create or replace function public.dev_realtime() returns trigger language plpgsql as $$
    declare
      keys jsonb := case when tg_op = 'DELETE' then jsonb_build_object('id', to_jsonb(old) -> 'id', 'session', to_jsonb(old) -> 'session') end;
    begin
      perform pg_notify('realtime', jsonb_build_object(
        'schema', 'public',
        'table', tg_table_name,
        'eventType', tg_op,
        'commit_timestamp', now(),
        'new', case when tg_op = 'DELETE' then '{}'::jsonb else to_jsonb(new) end,
        'old', coalesce(keys, '{}'::jsonb),
        'errors', null)::text);
      return null;
    end $$;
    drop trigger if exists dev_realtime on public.players;
    drop trigger if exists dev_realtime on public.events;
    drop trigger if exists dev_realtime on public.rooms;
    create trigger dev_realtime after insert or update or delete on public.players for each row execute function public.dev_realtime();
    create trigger dev_realtime after insert or update or delete on public.events for each row execute function public.dev_realtime();
    create trigger dev_realtime after insert or update or delete on public.rooms for each row execute function public.dev_realtime();
    revoke execute on function public.dev_realtime() from public, anon, authenticated;
  `);
  return db.listen("realtime", (payload) => onChange(JSON.parse(payload)));
}
