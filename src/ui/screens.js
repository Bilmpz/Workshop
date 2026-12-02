import { LEVEL_COUNT } from "../content/levels.js";
import { formatDuration } from "../lib/format.js";

const standing = (state) => [`${state.total} point`, formatDuration(state.scoreTime)];

export function roomStatus(room) {
  if (room.ended) return "Spillet er slut";
  if (room.paused) return "Pause";
  if (!room.unlocked) return "Venter på start";
  if (room.unlocked >= LEVEL_COUNT) return "Alle baner er åbne";
  return `Bane ${room.unlocked} af ${LEVEL_COUNT} er åben`;
}

/** Decides which full-screen lock, if any, the current view should show. */
export function chooseLock({ route, room, online, session, game, isAdmin, toPanel, onImprove }) {
  // The panel only shows a PIN field until the teacher signs in, so it must stay reachable,
  // or a paused game could never be resumed from a new browser.
  if (route === "panel") return null;

  if (room.paused) {
    return {
      kind: "paused",
      tone: "accent",
      hard: !isAdmin,
      title: "PAUSE",
      text: "Kig op",
      action: isAdmin ? { label: "Gå til panelet", run: toPanel } : null,
    };
  }

  if (route !== "spil" || !session.signedIn) return null;

  if (!online || !session.ready) {
    return {
      kind: "offline",
      hard: true,
      title: online ? "Henter dit spil" : "Ingen forbindelse",
      text: online ? "Et øjeblik …" : "Spillet kan ikke nå serveren lige nu. Det prøver igen af sig selv.",
    };
  }

  const { state } = session;

  if (room.ended) {
    return {
      kind: "ended",
      tone: "accent",
      hard: true,
      title: "Spillet er slut",
      text: "Kig op på scoreboardet.",
      meta: standing(state),
    };
  }

  if (!room.unlocked) {
    return {
      kind: "waiting-start",
      title: "Vent",
      text: `Hej ${state.name}. Spillet starter, når underviseren siger til.`,
    };
  }

  if (state.isWaiting(room.unlocked) && !game.holdsWaitingScreen) {
    return {
      kind: "waiting",
      title: "Godt klaret",
      text: `Vent på, at bane ${state.frontier() + 1} bliver låst op. Uret står stille imens.`,
      meta: standing(state),
      action: state.solvedCount ? { label: "Forbedr dine point imens", run: onImprove } : null,
    };
  }

  return null;
}
