import { parseTime } from "../lib/format.js";

/**
 * The room state lives in the existing `rooms` table, one row per switch:
 *   AAU          paused = pause on/off
 *   AAU-bane-N   paused = false when level N is unlocked
 *   AAU-slut     paused = true when the game has ended
 * Keys avoid PostgREST's reserved characters so they can be used in `in.(…)` filters.
 */
export function roomKeys(code, levelCount) {
  const level = (n) => `${code}-bane-${n}`;
  return {
    pause: code,
    end: `${code}-slut`,
    level,
    all: [code, `${code}-slut`, ...Array.from({ length: levelCount }, (_, i) => level(i + 1))],
  };
}

export const EMPTY_ROOM = Object.freeze({
  known: false,
  paused: false,
  ended: false,
  unlocked: 0,
  unlockedAt: [],
  startedAt: null,
  round: null,
});

export function roomFromRows(code, rows, levelCount) {
  const keys = roomKeys(code, levelCount);
  const byKey = new Map(rows.map((row) => [row.session, row]));
  const unlockedAt = [];
  for (let n = 1; n <= levelCount; n++) {
    const row = byKey.get(keys.level(n));
    if (!row || row.paused) break;
    unlockedAt.push(parseTime(row.updated_at));
  }
  const startedAt = unlockedAt.length ? unlockedAt[0] : null;
  return {
    known: true,
    paused: Boolean(byKey.get(keys.pause)?.paused),
    ended: Boolean(byKey.get(keys.end)?.paused),
    unlocked: unlockedAt.length,
    unlockedAt,
    startedAt,
    round: Number.isFinite(startedAt) ? String(Math.floor(startedAt / 1000)) : null,
  };
}

export const isRoomActive = (room) => room.known && room.unlocked > 0 && !room.paused && !room.ended;
