export const MAX_LEVEL_SCORE = 100;
export const MIN_LEVEL_SCORE = 20;
export const HINT_PENALTY = 30;
export const LINE_PENALTY = 10;

export function countLines(code) {
  return code
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .map((line) => line.replace(/\/\/.*$/, "").replace(/[{}\s;]/g, ""))
    .filter(Boolean).length;
}

export function levelScore({ lines, par, hinted }) {
  const overPar = Math.max(0, lines - par);
  return Math.max(MIN_LEVEL_SCORE, MAX_LEVEL_SCORE - LINE_PENALTY * overPar - (hinted ? HINT_PENALTY : 0));
}

export function isPossibleScore(score, hinted) {
  const ceiling = hinted ? MAX_LEVEL_SCORE - HINT_PENALTY : MAX_LEVEL_SCORE;
  return Number.isInteger(score) && score % 10 === 0 && score >= MIN_LEVEL_SCORE && score <= ceiling;
}

/** Most points first; on a tie, whoever reached their points with the least active time. */
export function compareStandings(a, b) {
  return (
    b.score - a.score ||
    a.time - b.time ||
    a.joined - b.joined ||
    String(a.name).localeCompare(String(b.name), "da")
  );
}
