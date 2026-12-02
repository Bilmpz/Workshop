const MIN_AWAY_MS = 3000;

/**
 * Reports when a player leaves the game tab or window while their clock is running,
 * e.g. to look something up. Short glances (under 3 s) are ignored.
 */
export function trackPresence({ isPlaying, onReturn }) {
  let awaySince = null;

  const leave = () => {
    if (awaySince == null && isPlaying()) awaySince = Date.now();
  };

  const back = () => {
    if (awaySince == null || document.hidden || !document.hasFocus()) return;
    const away = Date.now() - awaySince;
    awaySince = null;
    if (away >= MIN_AWAY_MS) onReturn(away);
  };

  document.addEventListener("visibilitychange", () => (document.hidden ? leave() : back()));
  window.addEventListener("blur", leave);
  window.addEventListener("focus", back);
}
