// Tells the release job whether a class is playing right now, so the site never changes
// under the students. Writes idle=true|false to $GITHUB_OUTPUT.

import { appendFileSync } from "node:fs";

const QUIET_MS = 45 * 60 * 1000;
const { SUPABASE_URL: url, SUPABASE_KEY: key, FORCE, GITHUB_OUTPUT } = process.env;

let idle = true;
if (FORCE === "true") {
  console.log("Tvunget udgivelse.");
} else {
  const response = await fetch(`${url}/rest/v1/players?select=updated_at&order=updated_at.desc&limit=1`, {
    headers: { apikey: key, authorization: `Bearer ${key}` },
  });
  const rows = response.ok ? await response.json() : [];
  const last = Date.parse(rows[0]?.updated_at ?? "");
  idle = !Number.isFinite(last) || Date.now() - last > QUIET_MS;
  console.log(
    idle
      ? "Ingen elever har spillet de sidste 45 minutter."
      : `Der spilles lige nu (seneste aktivitet ${new Date(last).toISOString()}). Prøver igen om en time.`,
  );
}
if (GITHUB_OUTPUT) appendFileSync(GITHUB_OUTPUT, `idle=${idle}\n`);
