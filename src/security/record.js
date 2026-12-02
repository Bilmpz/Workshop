import { isSealed, seal } from "./seal.js";

export const RECORD_VERSION = 1;

/** The fields of a `players` row that the scoreboard trusts, bound together by one signature. */
function signedFields(row) {
  const best = row.best ?? {};
  return {
    id: row.id,
    name: row.name,
    session: row.session,
    score: row.score,
    solved: row.solved,
    round: best.round ?? null,
    lv: best.lv ?? {},
    sk: best.sk ?? [],
    h: best.h ?? [],
    st: best.st ?? 0,
    t: best.t ?? {},
    f: best.f ?? {},
  };
}

export const signRow = (row) => ({ ...row, best: { ...row.best, sig: seal(signedFields(row)) } });

export const isSignedRow = (row) => isSealed(signedFields(row), row.best?.sig);
