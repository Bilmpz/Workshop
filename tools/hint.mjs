#!/usr/bin/env node
// Encodes or decodes a level hint so it never appears as plain text in the source.
//
//   node tools/hint.mjs lock 4 "while (!iMål()) { ... }"
//   node tools/hint.mjs unlock 4 "<encoded>"
//   node tools/hint.mjs list

import { lock, unlock } from "../src/security/vault.js";
import { LEVELS } from "../src/content/levels.js";

const [command, id, text] = process.argv.slice(2);
const salt = (levelId) => `hint/${levelId}`;

switch (command) {
  case "lock":
    console.log(lock(text.replace(/\\n/g, "\n"), salt(id)));
    break;
  case "unlock":
    console.log(unlock(text, salt(id)));
    break;
  case "list":
    for (const level of LEVELS) {
      console.log(`--- Bane ${level.id}: ${level.title}\n${unlock(level.hint, salt(level.id))}\n`);
    }
    break;
  default:
    console.log("Brug: node tools/hint.mjs lock|unlock <bane> <tekst> eller node tools/hint.mjs list");
    process.exitCode = 1;
}
