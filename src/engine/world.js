import { COUNTRIES, countryName, isEu } from "../content/countries.js";
import { pick } from "../lib/random.js";

export const DIRECTIONS = Object.freeze([
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
]);

export const MAX_ACTIONS = 400;

const WALL_CRASHES = [
  "Lastbilen kørte ud i en roemark. Landmanden er ikke imponeret.",
  "Bang. Det var en mur. Forsikringen ringer i morgen.",
  "Lastbilen prøvede at køre igennem et hus. Huset vandt.",
  "Det var ikke en vej. Det var en sø. GPS'en er skuffet.",
];

export const MESSAGES = Object.freeze({
  outOfDiesel: "Lastbilen kørte 400 skridt uden at nå frem og løb tør for diesel. Kører den i ring?",
  notMoved: "Lastbilen flyttede sig ikke. Har du skrevet frem(); – og står den inde i { } i løkken?",
  notThere:
    "Koden er færdig, men lastbilen er ikke i mål endnu. Skal der en løkke til, eller mangler der et sving?",
  missingReport: "Lastbilen er i mål, men chefen venter på rapporten. Kald rapport(antal) til sidst.",
});

export class Crash extends Error {
  constructor(message, cell = null) {
    super(message);
    this.name = "Crash";
    this.cell = cell;
  }
}

export class World {
  constructor(map) {
    this.map = map;
    this.x = map.start.x;
    this.y = map.start.y;
    this.dir = map.start.dir;
    this.paid = new Set();
    this.carrying = Boolean(map.data);
    this.reported = false;
  }

  inside(x, y) {
    return x >= 0 && y >= 0 && x < this.map.w && y < this.map.h;
  }

  cell(x, y) {
    return this.inside(x, y) ? this.map.cells[y][x] : null;
  }

  isRoad(x, y) {
    const cell = this.cell(x, y);
    return Boolean(cell) && cell !== "#";
  }

  landAt(x, y) {
    return this.inside(x, y) ? this.map.land[y][x] : null;
  }

  ahead() {
    return this.neighbour(0);
  }

  neighbour(turn) {
    const [dx, dy] = DIRECTIONS[(this.dir + turn + 4) % 4];
    return [this.x + dx, this.y + dy];
  }

  isClosedBoom(x, y) {
    return this.cell(x, y) === "B" && !this.paid.has(`${x},${y}`);
  }

  get atGoal() {
    return this.x === this.map.goal.x && this.y === this.map.goal.y;
  }

  wallAhead() {
    return !this.isRoad(...this.ahead());
  }

  roadRight() {
    return this.isRoad(...this.neighbour(1));
  }

  roadLeft() {
    return this.isRoad(...this.neighbour(-1));
  }

  landAhead() {
    return this.landAt(...this.ahead());
  }

  boomAhead() {
    return this.isClosedBoom(...this.ahead());
  }

  packageHere() {
    return this.cell(this.x, this.y) === "P";
  }

  euAhead() {
    const land = this.landAhead();
    return land ? isEu(land) : false;
  }

  forward() {
    const [x, y] = this.ahead();
    const cell = this.cell(x, y);
    if (!cell || cell === "#") throw new Crash(pick(WALL_CRASHES), { x, y });
    if (this.isClosedBoom(x, y)) {
      throw new Crash("Bommen var lukket. Du skal betale, før du kører igennem.", { x, y });
    }
    const land = this.landAt(x, y);
    if (this.map.gdpr && this.carrying && land && !isEu(land)) {
      throw new Crash(
        `GDPR-bøde! Du kørte persondata ud af EU til ${countryName(land)}. Aflever dem, før du krydser grænsen.`,
        { x, y },
      );
    }
    this.x = x;
    this.y = y;
    return { t: "move", x, y };
  }

  turn(direction) {
    const r = direction < 0 ? -1 : 1;
    this.dir = (this.dir + r + 4) % 4;
    return { t: "turn", r };
  }

  pay(value) {
    const [x, y] = this.ahead();
    if (!this.isClosedBoom(x, y)) {
      throw new Crash("Du betalte, men der var ingen lukket bom foran dig. Pengene er væk.");
    }
    const land = this.landAt(x, y);
    const needed = COUNTRIES[land]?.currency;
    if (String(value).trim().toUpperCase() !== needed) {
      throw new Crash(`Forkert valuta. I ${countryName(land)} betaler man med ${needed}, ikke ${value}.`, {
        x,
        y,
      });
    }
    this.paid.add(`${x},${y}`);
    return { t: "pay", x, y, v: needed, l: countryName(land) };
  }

  report(value) {
    if (!this.atGoal) {
      throw new Crash("Du sendte rapporten, før lastbilen var i mål. Kør først helt frem.");
    }
    if (Number(value) !== this.map.packages) {
      throw new Crash(
        `Forkert optælling. Der lå ${this.map.packages} pakker på vejen, men du rapporterede ${value}.`,
      );
    }
    this.reported = true;
    return { t: "report", n: Number(value) };
  }

  drop() {
    const land = this.landAhead();
    if (!this.carrying) throw new Crash("Du har ingen persondata at aflevere.");
    if (!land || isEu(land)) {
      throw new Crash(
        `Ingen grund til at aflevere her: ${countryName(land)} er i EU, så persondata må gerne køre med.`,
      );
    }
    this.carrying = false;
    return { t: "drop", l: countryName(land) };
  }

  outcome(moved) {
    if (this.atGoal) {
      return this.map.needReport && !this.reported
        ? { status: "stopped", msg: MESSAGES.missingReport }
        : { status: "goal" };
    }
    return { status: "stopped", msg: moved ? MESSAGES.notThere : MESSAGES.notMoved };
  }
}
