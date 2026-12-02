import { LEVEL_COUNT } from "../content/levels.js";
import { formatDuration } from "../lib/format.js";

const standing = (progress) => [`${progress.total} point`, formatDuration(progress.scoreTime)];

export function roomStatus(room) {
  if (room.ended) return "Spillet er slut";
  if (room.paused) return "Pause";
  if (!room.unlocked) return "Venter på start";
  if (room.unlocked >= LEVEL_COUNT) return "Alle baner er åbne";
  return `Bane ${room.unlocked} af ${LEVEL_COUNT} er åben`;
}

/** Decides which full-screen lock, if any, the current view should show. */
export function chooseLock({ route, room, online, session, game, isAdmin, toPanel, onImprove, onTakeOver }) {
  const teacherOnPanel = isAdmin && route === "panel";

  if (room.paused && !teacherOnPanel) {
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
  const { progress, player } = session;

  if (!session.holding) {
    return {
      kind: "other-tab",
      title: "Åben i en anden fane",
      text: "Spillet kører allerede i en anden fane eller et andet vindue.",
      action: { label: "Spil i denne fane", run: onTakeOver },
    };
  }

  if (!online) {
    return {
      kind: "offline",
      hard: true,
      title: "Ingen forbindelse",
      text: "Spillet kan ikke nå serveren lige nu. Det prøver igen af sig selv.",
    };
  }

  if (room.ended) {
    return {
      kind: "ended",
      tone: "accent",
      hard: true,
      title: "Spillet er slut",
      text: "Kig op på scoreboardet.",
      meta: standing(progress),
    };
  }

  if (!room.unlocked) {
    return {
      kind: "waiting-start",
      title: "Vent",
      text: `Hej ${player.name}. Spillet starter, når underviseren siger til.`,
    };
  }

  if (progress.isWaiting(room.unlocked, LEVEL_COUNT) && !game.holdsWaitingScreen) {
    const next = progress.frontier(LEVEL_COUNT) + 1;
    return {
      kind: "waiting",
      title: "Godt klaret",
      text: `Vent på, at bane ${next} bliver låst op. Uret står stille imens.`,
      meta: standing(progress),
      action: progress.solvedCount ? { label: "Forbedr dine point imens", run: onImprove } : null,
    };
  }

  return null;
}
