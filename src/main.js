import { config } from "./config.js";
import { LEVEL_COUNT } from "./content/levels.js";
import { GameView } from "./game/game-view.js";
import { Session } from "./game/session.js";
import { $ } from "./lib/dom.js";
import { BackendError, openBackend } from "./net/backend.js";
import { LockScreen } from "./security/lock.js";
import { trackPresence } from "./security/presence.js";
import { Header } from "./ui/header.js";
import { LoginForm } from "./ui/login.js";
import { Panel } from "./ui/panel.js";
import { paintRings } from "./ui/ring.js";
import { bindTabs, currentRoute, navigate, showRoute } from "./ui/router.js";
import { Scoreboard } from "./ui/scoreboard.js";
import { chooseLock } from "./ui/screens.js";

const REFRESH_MS = 5000;
const ROOM_SETTLE_MS = 400;

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function connect(lock) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await openBackend({ code: config.room, levelCount: LEVEL_COUNT });
    } catch (error) {
      console.warn(error);
      if (error instanceof BackendError && error.code === "client-outdated") {
        lock.show({
          kind: "connecting",
          title: "Ny version",
          text: "Henter den nyeste version af spillet …",
        });
        await wait(1500);
        location.reload();
        return new Promise(() => {});
      }
      const updating = error instanceof BackendError && error.code === "outdated";
      lock.show({
        kind: "connecting",
        title: updating ? "Spillet opdateres" : "Ingen forbindelse",
        text: updating
          ? "Databasen er ved at blive opdateret. Prøver igen …"
          : "Kunne ikke kontakte spillet. Prøver igen …",
      });
      await wait(Math.min(15000, 2000 * attempt));
    }
  }
}

async function main() {
  document.documentElement.removeAttribute("data-booting");
  paintRings();

  let session = null;
  const lock = new LockScreen({ onTamper: () => session?.flag("lock") });
  lock.show({ kind: "connecting", title: "Forbinder", text: "Henter spillet …" });
  const backend = await connect(lock);
  lock.hide();

  let route = currentRoute();
  let roomKey = "";
  let roomTimer = null;

  session = new Session({ backend, onChange: (reason) => onSessionChange(reason) });
  const game = new GameView({
    session,
    isHardLocked: () => lock.hard,
    getRoom: () => backend.state.room,
    onChange: () => update(),
  });
  const header = new Header({ session });
  const login = new LoginForm({ session });
  const scoreboard = new Scoreboard({ getPlayerId: () => session.player?.id });
  const panel = new Panel({ backend, onChange: () => update() });

  function onSessionChange(reason) {
    if (reason === "state") {
      header.render();
      if (route === "spil") game.sync();
      update();
      return;
    }
    game.reset();
    login.showNotice(reason === "login" ? null : reason);
    if (reason === "login") navigate("spil");
    else render();
  }

  function render() {
    route = currentRoute();
    backend.watchBoard(route === "scoreboard" || route === "panel");
    const showLogin = route === "spil" && !session.signedIn;
    $("#login").hidden = !showLogin;
    $("#app").hidden = showLogin;
    if (showLogin) login.focus();
    else showRoute(route);
    if (route === "spil" && session.ready) game.enter();
    header.render();
    update();
  }

  function update() {
    const { state } = backend;
    const spec = chooseLock({
      route,
      room: state.room,
      online: state.online,
      session,
      game,
      isAdmin: panel.isAdmin,
      toPanel: () => navigate("panel"),
      onImprove: () => game.startImproving(),
    });
    if (spec) lock.show(spec);
    else lock.hide();
    game.setFrozen(lock.hard);
    if (route === "scoreboard") scoreboard.render(state);
    if (route === "panel") panel.render(state);
  }

  backend.subscribe((state) => {
    const key = JSON.stringify(state.room);
    if (key !== roomKey) {
      roomKey = key;
      // The database starts and stops the clock when the room changes; fetch the result.
      clearTimeout(roomTimer);
      roomTimer = setTimeout(() => session.refresh(), ROOM_SETTLE_MS + Math.random() * 600);
      if (route === "spil") game.onRoomChange();
    }
    update();
  });

  trackPresence({
    isPlaying: () => route === "spil" && session.clockRunning && !lock.active,
    onReturn: (ms) => session.flag("away", ms),
  });

  bindTabs();
  window.addEventListener("hashchange", render);
  window.addEventListener("storage", (event) => session.onStorage(event.key));
  window.addEventListener("resize", () => {
    if (route === "scoreboard") scoreboard.render(backend.state);
  });
  document.fonts?.ready.then(() => game.mapView.readTheme());
  setInterval(() => header.tick(), 1000);
  setInterval(() => {
    if (route !== "spil") update();
  }, REFRESH_MS);

  render();
  while (session.signedIn && !(await session.refresh())) await wait(3000);
}

main();
