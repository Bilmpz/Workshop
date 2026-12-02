import { config } from "./config.js";
import { LEVEL_COUNT } from "./content/levels.js";
import { GameView } from "./game/game-view.js";
import { Session } from "./game/session.js";
import { $ } from "./lib/dom.js";
import { openStore } from "./net/store.js";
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
const PRESENCE_CHECK_MS = 20000;

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function connect(lock) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await openStore({ code: config.room, levelCount: LEVEL_COUNT });
    } catch (error) {
      console.warn(error);
      lock.show({
        kind: "connecting",
        title: "Ingen forbindelse",
        text: "Kunne ikke kontakte spillet. Prøver igen …",
      });
      await wait(Math.min(10000, 2000 * attempt));
    }
  }
}

async function main() {
  document.documentElement.removeAttribute("data-booting");
  paintRings();

  let session = null;
  const lock = new LockScreen({ onTamper: () => session?.flag("lock") });
  lock.show({ kind: "connecting", title: "Forbinder", text: "Henter spillet …" });
  const store = await connect(lock);
  lock.hide();

  let route = currentRoute();
  let roomKey = "";

  session = new Session({ store, onChange: (reason) => onSessionChange(reason) });
  const game = new GameView({
    session,
    isHardLocked: () => lock.hard,
    getRoom: () => store.state.room,
    onChange: () => update(),
  });
  const header = new Header({ session });
  const login = new LoginForm({ session });
  const scoreboard = new Scoreboard({ getPlayerId: () => session.player?.id });
  const panel = new Panel({ store, onChange: () => update() });

  function onSessionChange(reason) {
    if (reason === "clock" || reason === "storage") {
      header.tick();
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
    store.watchBoard(route === "scoreboard" || route === "panel");
    const showLogin = route === "spil" && !session.signedIn;
    $("#login").hidden = !showLogin;
    $("#app").hidden = showLogin;
    if (showLogin) login.focus();
    else showRoute(route);
    if (route === "spil" && session.signedIn) {
      if (session.holding) game.enter();
      else session.claim().then((held) => held && render());
    }
    update();
  }

  async function takeOver() {
    if (await session.claim({ steal: true })) render();
  }

  function update() {
    const { state } = store;
    const spec = chooseLock({
      route,
      room: state.room,
      online: state.online,
      session,
      game,
      isAdmin: panel.isAdmin,
      toPanel: () => navigate("panel"),
      onImprove: () => game.startImproving(),
      onTakeOver: takeOver,
    });
    if (spec) lock.show(spec);
    else lock.hide();
    game.setFrozen(lock.hard);
    header.render();
    if (route === "scoreboard") scoreboard.render(state);
    if (route === "panel") panel.render(state);
  }

  store.subscribe((state) => {
    const key = JSON.stringify(state.room);
    if (key !== roomKey) {
      roomKey = key;
      session.applyRoom(state.room);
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
    if (route === "scoreboard") scoreboard.render(store.state);
  });
  document.fonts?.ready.then(() => game.mapView.readTheme());
  setInterval(() => header.tick(), 1000);
  setInterval(() => session.checkStillPlaying(), PRESENCE_CHECK_MS);
  setInterval(() => {
    if (route !== "spil") update();
  }, REFRESH_MS);

  render();
}

main();
