#!/usr/bin/env node
// Reads or changes the level hints in supabase/hints.json. They are stored scrambled, so the
// answer skeletons cannot be read straight out of the repository, and only the database hands
// them out (and takes the points for it).
//
//   node tools/hint.mjs list
//   node tools/hint.mjs set 4 "while (!iMål()) {\n  ...\n}"
//
// Run `npm run maps` afterwards to rebuild the migration with the new hint.

import { readFileSync, writeFileSync } from "node:fs";
import { hintSalt, scramble, unscramble } from "./scramble.mjs";

const FILE = new URL("../supabase/hints.json", import.meta.url);
const hints = JSON.parse(readFileSync(FILE, "utf8"));
const [command, id, text] = process.argv.slice(2);

switch (command) {
  case "list":
    for (const [level, data] of Object.entries(hints)) {
      console.log(`--- Bane ${level}\n${unscramble(data, hintSalt(level))}\n`);
    }
    break;
  case "set":
    hints[id] = scramble(text.replace(/\\n/g, "\n"), hintSalt(id));
    writeFileSync(FILE, `${JSON.stringify(hints, null, 2)}\n`);
    console.log(`Hint til bane ${id} er gemt. Kør npm run maps.`);
    break;
  default:
    console.log('Brug: node tools/hint.mjs list | set <bane> "<tekst>"');
    process.exitCode = 1;
}
