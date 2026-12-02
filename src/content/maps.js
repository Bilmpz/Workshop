import { DIRECTIONS } from "../engine/world.js";
import { randomInt, shuffle } from "../lib/random.js";

const WALL_ROW = "#".repeat(14);

function buildMap(rows, landAt, direction, cities, extra = {}) {
  const h = rows.length;
  const w = rows[0].length;
  const cells = [];
  const land = [];
  let start = null;
  let goal = null;
  let packages = 0;

  for (let y = 0; y < h; y++) {
    cells[y] = [];
    land[y] = [];
    for (let x = 0; x < w; x++) {
      let cell = rows[y][x];
      if (cell === "S") {
        start = { x, y, dir: direction };
        cell = ".";
      }
      if (cell === "G") {
        goal = { x, y };
        cell = ".";
      }
      if (cell === "P") packages += 1;
      cells[y][x] = cell;
      land[y][x] = landAt(x, y, w, h);
    }
  }

  return { w, h, cells, land, start, goal, cities, packages, ...extra };
}

const corridor = (row) => [WALL_ROW, WALL_ROW, row, WALL_ROW, WALL_ROW];

export const firstTrip = () =>
  buildMap(
    ["##########", "#S...#####", "####.#####", "####...G##", "##########"],
    (x) => (x < 5 ? "DK" : "DE"),
    1,
    { start: "København", goal: "Hamborg" },
  );

export const motorway = () =>
  buildMap(corridor("#S..........G#"), (x) => (x < 7 ? "DE" : "NL"), 1, {
    start: "Hamborg",
    goal: "Amsterdam",
  });

export const roadworks = (length) =>
  buildMap(
    corridor(`#S${".".repeat(length - 1)}G${"#".repeat(14 - 3 - (length - 1))}`),
    (x) => (x < 6 ? "NL" : "BE"),
    1,
    { start: "Amsterdam", goal: "Bruxelles" },
  );

export const SPIRALS = Object.freeze([
  [6, 9, 4, 7, 2],
  [5, 7, 3, 5, 1],
]);

export function brennerPass(legs) {
  const grid = Array.from({ length: 9 }, () => Array(12).fill("#"));
  let x = 1;
  let y = 7;
  grid[y][x] = "S";
  [0, 1, 2, 3, 0].forEach((dir, i) => {
    for (let step = 0; step < legs[i]; step++) {
      x += DIRECTIONS[dir][0];
      y += DIRECTIONS[dir][1];
      grid[y][x] = ".";
    }
  });
  grid[y][x] = "G";
  return buildMap(
    grid.map((row) => row.join("")),
    (_, row) => (row <= 4 ? "AT" : "IT"),
    0,
    { start: "Bolzano", goal: "Innsbruck" },
  );
}

function windingPath(cols, rows, minLength) {
  for (let attempt = 0; attempt < 1500; attempt++) {
    let cx = randomInt(0, cols - 1);
    let cy = randomInt(0, rows - 1);
    let heading = -1;
    const path = [[cx, cy]];
    const seen = new Set([`${cx},${cy}`]);

    for (;;) {
      const options = [];
      for (let k = 0; k < 4; k++) {
        const nx = cx + DIRECTIONS[k][0];
        const ny = cy + DIRECTIONS[k][1];
        if (nx >= 0 && ny >= 0 && nx < cols && ny < rows && !seen.has(`${nx},${ny}`)) options.push(k);
      }
      if (!options.length || path.length >= minLength + 3) break;
      const keepHeading = heading >= 0 && options.includes(heading) && Math.random() < 0.45;
      const k = keepHeading ? heading : options[Math.floor(Math.random() * options.length)];
      cx += DIRECTIONS[k][0];
      cy += DIRECTIONS[k][1];
      path.push([cx, cy]);
      seen.add(`${cx},${cy}`);
      heading = k;
    }
    if (path.length < minLength) continue;

    const headings = [];
    for (let i = 0; i + 1 < path.length; i++) {
      const dx = path[i + 1][0] - path[i][0];
      const dy = path[i + 1][1] - path[i][1];
      headings.push(DIRECTIONS.findIndex(([ex, ey]) => ex === dx && ey === dy));
    }
    let lefts = 0;
    let rights = 0;
    for (let i = 1; i < headings.length; i++) {
      const turn = (headings[i] - headings[i - 1] + 4) % 4;
      if (turn === 1) rights += 1;
      if (turn === 3) lefts += 1;
    }
    if (lefts && rights) return { path, headings };
  }
  throw new Error("Kunne ikke lave en snoet vej.");
}

export function ringRoad() {
  const cols = 6;
  const rows = 4;
  const { path, headings } = windingPath(cols, rows, 11);
  const grid = Array.from({ length: rows * 2 + 1 }, () => Array(cols * 2 + 1).fill("#"));
  path.forEach(([i, j], k) => {
    grid[2 * j + 1][2 * i + 1] = ".";
    if (k + 1 < path.length) {
      const [ni, nj] = path[k + 1];
      grid[j + nj + 1][i + ni + 1] = ".";
    }
  });
  const [sx, sy] = path[0];
  const [gx, gy] = path[path.length - 1];
  grid[2 * sy + 1][2 * sx + 1] = "S";
  grid[2 * gy + 1][2 * gx + 1] = "G";
  return buildMap(
    grid.map((row) => row.join("")),
    () => "FR",
    headings[0],
    { start: "Paris", goal: "Lyon" },
  );
}

export function packageRoad() {
  const length = randomInt(8, 11);
  const count = randomInt(2, 5);
  const spots = new Set(shuffle(Array.from({ length: length - 1 }, (_, i) => i + 2)).slice(0, count));
  let row = "#S";
  for (let x = 2; x <= length; x++) row += spots.has(x) ? "P" : ".";
  row += `G${"#".repeat(14 - row.length - 1)}`;
  return buildMap(corridor(row), () => "SE", 1, { start: "Malmö", goal: "Göteborg" }, { needReport: true });
}

export const TOLL_COUNTRIES = Object.freeze(["DE", "SE", "PL"]);

export const tollRoad = (countries) =>
  buildMap(
    corridor("#S.B..B..B..G#"),
    (x) => (x < 3 ? "DK" : x < 6 ? countries[0] : x < 9 ? countries[1] : countries[2]),
    1,
    { start: "Kolding", goal: "Lageret" },
  );

export const GDPR_ROUTES = Object.freeze([
  [["RS", "DE", "PL"], true],
  [["DE", "PL", "SE"], true],
  [["AT", "TR", "AL"], false],
  [["SE", "RS", "AL"], true],
  [["DE", "AT", "TR"], true],
]);

export const gdprRoad = (countries, carrying) =>
  buildMap(
    corridor("#S..........G#"),
    (x) => (x < 4 ? "DK" : x < 7 ? countries[0] : x < 10 ? countries[1] : countries[2]),
    1,
    { start: "Odense", goal: "Kunden" },
    { data: carrying, gdpr: true },
  );
