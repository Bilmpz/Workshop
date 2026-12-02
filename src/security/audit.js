import { formatDuration } from "../lib/format.js";
import { isPossibleScore } from "../game/scoring.js";
import { RECORD_VERSION, isSignedRow } from "./record.js";

const MIN_MS_PER_LEVEL = 1500;

/**
 * Checks a `players` row against the rules of the game. Rows with `problems` are kept off
 * the scoreboard; `flags` are behaviour the teacher should know about.
 */
export function auditPlayer(row, room, levelCount) {
  const best = row.best ?? {};
  const problems = [];
  const flags = [];

  if (best.v !== RECORD_VERSION) {
    return { ok: false, problems: ["Ikke skrevet af spillet (eller fra en gammel version)"], flags };
  }
  if (!isSignedRow(row)) problems.push("Pointene er ændret uden om spillet");

  const scores = Object.entries(best.lv ?? {}).map(([level, score]) => [Number(level), score]);
  const hinted = new Set(best.h ?? []);
  const total = scores.reduce((sum, [, score]) => sum + (Number(score) || 0), 0);
  if (total !== row.score) problems.push("Point passer ikke med banerne");
  if (scores.length !== row.solved) problems.push("Antal løste baner passer ikke");

  for (const [level, score] of scores) {
    if (!Number.isInteger(level) || level < 1 || level > levelCount) {
      problems.push(`Ukendt bane ${level}`);
    } else if (room.known && level > room.unlocked) {
      problems.push(`Løste bane ${level}, før den var låst op`);
    } else if (!isPossibleScore(score, hinted.has(level))) {
      problems.push(`${score} point er umuligt på bane ${level}`);
    }
  }
  for (const level of best.sk ?? []) {
    if (room.known && level > room.unlocked) problems.push(`Sprang bane ${level} over, før den var låst op`);
  }

  if (row.score > 0 && room.round && best.round !== room.round) problems.push("Point fra en anden runde");
  if ((best.st ?? 0) > (best.t?.ms ?? 0) + 2000) problems.push("Tiden passer ikke");
  if (row.solved > 0 && (best.st ?? 0) < row.solved * MIN_MS_PER_LEVEL) problems.push("Umuligt hurtig tid");

  const f = best.f ?? {};
  if (f.lock) flags.push({ text: `Prøvede at omgå pausen ×${f.lock}`, level: "bad" });
  if (f.edit) flags.push({ text: "Ændrede i gemte data", level: "bad" });
  if (f.away)
    flags.push({ text: `Forlod spillet ×${f.away} (${formatDuration(f.awayMs ?? 0)})`, level: "warn" });

  return { ok: problems.length === 0, problems, flags };
}
