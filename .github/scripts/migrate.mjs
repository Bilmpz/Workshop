// Applies the migrations in supabase/migrations that the database has not seen, in one
// transaction together with supabase/checks.sql. If anything fails, nothing changes.
//
// Needs SUPABASE_ACCESS_TOKEN (Supabase → Account → Access tokens) and PROJECT_REF,
// or SUPABASE_DB_URL (Supabase → Connect → connection string with the database password).

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";

const { SUPABASE_ACCESS_TOKEN: token, SUPABASE_DB_URL: dbUrl, PROJECT_REF: ref } = process.env;
const MIGRATIONS = "supabase/migrations";
const quote = (value) => `'${String(value).replaceAll("'", "''")}'`;

async function query(sql) {
  if (token) {
    const response = await fetch(`https://api.supabase.com/v1/projects/${ref}/database/query`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ query: sql }),
    });
    const body = await response.text();
    if (!response.ok) throw new Error(`Supabase svarede ${response.status}: ${body.slice(0, 2000)}`);
    return body ? JSON.parse(body) : [];
  }
  if (dbUrl) {
    const out = execFileSync("psql", [dbUrl, "-v", "ON_ERROR_STOP=1", "-X", "-q", "-t", "-A", "-F", "\t"], {
      input: sql,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    });
    return out
      .split("\n")
      .filter(Boolean)
      .map((line) => ({ version: line.split("\t")[0] }));
  }
  throw new Error("Mangler SUPABASE_ACCESS_TOKEN eller SUPABASE_DB_URL.");
}

if (!existsSync(MIGRATIONS)) {
  console.log("Ingen migrationer i denne version.");
  process.exit(0);
}

const files = readdirSync(MIGRATIONS)
  .filter((file) => /^\d+_[\w-]+\.sql$/.test(file))
  .sort();

const LEDGER = `create schema if not exists supabase_migrations;
create table if not exists supabase_migrations.schema_migrations (version text primary key, statements text[], name text);`;

await query(LEDGER);
const applied = new Set(
  (await query("select version from supabase_migrations.schema_migrations;")).map((row) => row.version),
);

const pending = files
  .map((file) => {
    const [version, ...name] = file.replace(/\.sql$/, "").split("_");
    return { file, version, name: name.join("_") };
  })
  .filter(({ version }) => !applied.has(version));

if (!pending.length) {
  console.log("Databasen er allerede opdateret.");
  process.exit(0);
}

const sql = [
  "begin;",
  ...pending.map(
    ({ file, version, name }) => `-- ${file}
${readFileSync(`${MIGRATIONS}/${file}`, "utf8")}
insert into supabase_migrations.schema_migrations (version, name) values (${quote(version)}, ${quote(name)})
  on conflict (version) do nothing;`,
  ),
  readFileSync("supabase/checks.sql", "utf8"),
  "commit;",
].join("\n");

console.log(`Lægger ${pending.length} migration(er) i databasen: ${pending.map((m) => m.file).join(", ")}`);
await query(sql);
console.log("Færdig. Tjekkene i supabase/checks.sql bestod.");
