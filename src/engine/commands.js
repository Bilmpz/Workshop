export const COMMANDS = Object.freeze([
  "frem",
  "venstre",
  "højre",
  "vægForan",
  "vejTilHøjre",
  "vejTilVenstre",
  "iMål",
  "land",
  "bomForan",
  "betal",
  "pakkeHer",
  "rapport",
  "persondata",
  "iEU",
  "aflever",
  "log",
]);

export const COMMAND_ALIASES = Object.freeze({
  hojre: "højre",
  vaegForan: "vægForan",
  vejTilHojre: "vejTilHøjre",
  iMaal: "iMål",
});

export const COMMAND_NAMES = new Set([...COMMANDS, ...Object.keys(COMMAND_ALIASES)]);
