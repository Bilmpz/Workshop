#!/usr/bin/env node
// Builds supabase/migrations/*_levels_and_maps.sql: the countries, the levels with their hints
// (supabase/hints.json) and the pool of maps the database hands out. Seeded, so the output
// only changes when the map builders or the hints change.
//
//   node tools/build-maps.mjs

import { readFileSync, writeFileSync } from "node:fs";

const POOL_SIZE = 48;
const OUTPUT = new URL("../supabase/migrations/20261203000100_levels_and_maps.sql", import.meta.url);

function mulberry32(seed) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

Math.random = mulberry32(2026);

const { COUNTRIES } = await import("../src/content/countries.js");
const { LEVELS } = await import("../src/content/levels.js");
const maps = await import("../src/content/maps.js");

const permutations = (items) =>
  items.length <= 1
    ? [items]
    : items.flatMap((item, i) =>
        permutations([...items.slice(0, i), ...items.slice(i + 1)]).map((rest) => [item, ...rest]),
      );

function pool(build, prefix) {
  const seen = new Set();
  const out = [];
  for (let attempt = 0; out.length < POOL_SIZE && attempt < POOL_SIZE * 50; attempt++) {
    const map = build();
    const signature = JSON.stringify(map.cells);
    if (seen.has(signature)) continue;
    seen.add(signature);
    out.push([`${prefix}-${String(out.length + 1).padStart(2, "0")}`, map]);
  }
  return out;
}

const gdpr = maps.GDPR_ROUTES.flatMap(([countries, carrying], i) => {
  const own = [`gdpr-${i + 1}`, maps.gdprRoad(countries, carrying)];
  return carrying ? [own] : [own, [`gdpr-${i + 1}-data`, maps.gdprRoad(countries, true)]];
});

const levelMaps = {
  1: [["first", maps.firstTrip()]],
  2: [["motorway", maps.motorway()]],
  3: Array.from({ length: 8 }, (_, i) => [`length-${i + 4}`, maps.roadworks(i + 4)]),
  4: maps.SPIRALS.map((legs, i) => [`spiral-${i + 1}`, maps.brennerPass(legs)]),
  5: pool(maps.ringRoad, "ring"),
  6: pool(maps.packageRoad, "packages"),
  7: permutations(maps.TOLL_COUNTRIES).map((order) => [`toll-${order.join("-")}`, maps.tollRoad(order)]),
  8: gdpr,
};

const tests = {
  3: { keys: ["length-4", "length-7", "length-11"] },
  4: { keys: ["spiral-1", "spiral-2"] },
  5: { random: 4 },
  6: { random: 4 },
  7: { keys: ["toll-DE-SE-PL", "toll-SE-PL-DE", "toll-PL-DE-SE"] },
  8: { keys: maps.GDPR_ROUTES.map((_, i) => `gdpr-${i + 1}`) },
};

const hints = JSON.parse(readFileSync(new URL("../supabase/hints.json", import.meta.url), "utf8"));

const quote = (value) => `'${String(value).replaceAll("'", "''")}'`;
const textArray = (values) => quote(`{${values.join(",")}}`);

const countries = Object.entries(COUNTRIES)
  .map(([code, c]) => `  (${quote(code)}, ${quote(c.name)}, ${quote(c.currency)}, ${c.eu})`)
  .join(",\n");

const levels = LEVELS.map((level) => {
  const t = tests[level.id] ?? {};
  const hint = quote(hints[level.id] ?? "");
  return `  (${level.id}, ${quote(level.title)}, ${level.par}, ${textArray(t.keys ?? [])}, ${t.random ?? 0}, ${hint})`;
}).join(",\n");

const mapRows = Object.entries(levelMaps)
  .flatMap(([level, entries]) =>
    entries.map(([key, map]) => `  (${level}, ${quote(key)}, ${quote(JSON.stringify(map))})`),
  )
  .join(",\n");

const sql = `-- ROUTE//EU v2 · Baner, lande og kort
-- Genereret af tools/build-maps.mjs. Ret kortbyggerne i src/content/maps.js og kør værktøjet igen.

insert into route.countries (code, name, currency, eu) values
${countries}
on conflict (code) do update set name = excluded.name, currency = excluded.currency, eu = excluded.eu;

insert into route.levels (id, title, par, test_keys, random_tests, hint_enc) values
${levels}
on conflict (id) do update set
  title = excluded.title, par = excluded.par, test_keys = excluded.test_keys,
  random_tests = excluded.random_tests, hint_enc = excluded.hint_enc;
delete from route.levels where id > ${LEVELS.length};

delete from route.maps;
insert into route.maps (level, key, map) values
${mapRows};
`;

writeFileSync(OUTPUT, sql);
const counts = Object.fromEntries(
  Object.entries(levelMaps).map(([level, entries]) => [level, entries.length]),
);
console.log(`Skrev ${OUTPUT.pathname} (${Math.round(sql.length / 1024)} KB)`, counts);
