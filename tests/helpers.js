import { COUNTRIES } from "../src/content/countries.js";
import { DIRECTIONS } from "../src/engine/world.js";

/** Shortest route through a map as a list of truck intents, following the rules of the game. */
export function routeIntents(map) {
  const key = (x, y) => `${x},${y}`;
  const open = (x, y) => x >= 0 && y >= 0 && x < map.w && y < map.h && map.cells[y][x] !== "#";
  const previous = new Map([[key(map.start.x, map.start.y), null]]);
  const queue = [[map.start.x, map.start.y]];
  while (queue.length) {
    const [x, y] = queue.shift();
    if (x === map.goal.x && y === map.goal.y) break;
    for (const [dx, dy] of DIRECTIONS) {
      const next = key(x + dx, y + dy);
      if (open(x + dx, y + dy) && !previous.has(next)) {
        previous.set(next, [x, y]);
        queue.push([x + dx, y + dy]);
      }
    }
  }

  const path = [];
  for (let at = [map.goal.x, map.goal.y]; at; at = previous.get(key(...at))) path.unshift(at);

  const intents = [];
  let dir = map.start.dir;
  let carrying = Boolean(map.data);
  let packages = 0;
  for (let i = 1; i < path.length; i++) {
    const [x, y] = path[i];
    const heading = DIRECTIONS.findIndex(
      ([dx, dy]) => dx === x - path[i - 1][0] && dy === y - path[i - 1][1],
    );
    const turn = (heading - dir + 4) % 4;
    if (turn === 1) intents.push({ t: "turn", r: 1 });
    if (turn === 3) intents.push({ t: "turn", r: -1 });
    if (turn === 2) intents.push({ t: "turn", r: 1 }, { t: "turn", r: 1 });
    dir = heading;
    const land = map.land[y][x];
    if (map.gdpr && carrying && !COUNTRIES[land].eu) {
      intents.push({ t: "drop" });
      carrying = false;
    }
    if (map.cells[y][x] === "B") intents.push({ t: "pay", v: COUNTRIES[land].currency });
    intents.push({ t: "move" });
    if (map.cells[y][x] === "P") packages += 1;
  }
  if (map.needReport) intents.push({ t: "report", n: String(packages) });
  return intents;
}
