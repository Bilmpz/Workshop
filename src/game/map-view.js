import { COUNTRIES, isEu } from "../content/countries.js";
import { cssVar, prefersReducedMotion, restartAnimation } from "../lib/dom.js";
import { sounds } from "../lib/sound.js";
import { starPoints } from "../ui/ring.js";

const DURATION = { move: 220, turn: 170, pay: 460, crash: 560, report: 320, drop: 420 };
const BOX_PADDING = 40;

const ease = (p) => (p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2);

const freshState = () => ({
  x: 0,
  y: 0,
  angle: 0,
  trail: [],
  seen: new Set(),
  paid: new Set(),
  paying: {},
  queue: [],
  current: null,
  t: 0,
  flash: 0,
  shook: false,
  running: false,
  onDone: null,
  confetti: [],
  carrying: false,
});

/** Draws the map on a canvas and animates the truck through a list of verified actions. */
export class MapView {
  constructor({ canvas, box, cargo, isVisible, onAction }) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.box = box;
    this.cargo = cargo;
    this.isVisible = isVisible;
    this.onAction = onAction;
    this.map = null;
    this.size = 48;
    this.dpr = 1;
    this.speed = 1;
    this.frozen = false;
    this.dirty = true;
    this.theme = {};
    this.state = freshState();
    this.last = performance.now();
    this.readTheme();
    new ResizeObserver(() => this.layout()).observe(box);
    requestAnimationFrame((time) => this.frame(time));
  }

  get running() {
    return this.state.running;
  }

  readTheme() {
    const v = cssVar;
    this.theme = {
      accent: v("--accent"),
      road: v("--map-road"),
      edge: v("--map-edge"),
      hue: parseFloat(v("--map-hue")) || 40,
      landL: parseFloat(v("--map-land-l")) || 90,
      landS: parseFloat(v("--map-land-s")) || 16,
      border: v("--map-border"),
      hatch: v("--map-hatch"),
      dot: v("--map-dot"),
      label: v("--map-label"),
      trail: v("--map-trail"),
      pkg: v("--map-package"),
      strap: v("--map-strap"),
      post: v("--map-post"),
      boom: v("--map-boom"),
      red: v("--bad"),
      green: v("--ok"),
      goalMark: v("--map-goal-mark"),
      cityBg: v("--map-city-bg"),
      cityFg: v("--map-city-fg"),
      light: v("--map-light"),
      wheel: v("--map-wheel"),
      cab: v("--map-cab"),
      window: v("--map-window"),
      stripe: v("--map-stripe"),
      data: v("--map-data"),
      flash: v("--map-flash"),
      mono: v("--font-mono"),
      ui: v("--font-ui"),
    };
    this.dirty = true;
  }

  setMap(map) {
    this.map = map;
    this.layout();
    this.reset();
  }

  layout() {
    const { map, box } = this;
    if (!map || !box.clientWidth) return;
    const availableW = box.clientWidth - BOX_PADDING;
    const availableH = box.clientHeight - BOX_PADDING;
    const maxH = availableH > 120 ? availableH : Math.max(240, Math.min(480, window.innerHeight * 0.55));
    this.size = Math.max(14, Math.floor(Math.min(availableW / map.w, maxH / map.h, 72)));
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = this.size * map.w * this.dpr;
    this.canvas.height = this.size * map.h * this.dpr;
    this.canvas.style.width = `${this.size * map.w}px`;
    this.canvas.style.height = `${this.size * map.h}px`;
    this.dirty = true;
  }

  reset() {
    const { start } = this.map;
    this.state = {
      ...freshState(),
      x: start.x,
      y: start.y,
      angle: start.dir * 90,
      trail: [[start.x, start.y]],
      seen: new Set([`${start.x},${start.y}`]),
      carrying: Boolean(this.map.data),
    };
    this.dirty = true;
    this.updateCargo();
  }

  play(actions, onDone) {
    this.reset();
    this.state.queue = actions.slice();
    this.state.running = true;
    this.state.onDone = onDone;
  }

  setFrozen(frozen) {
    this.frozen = frozen;
  }

  setSpeed(speed) {
    this.speed = speed;
  }

  updateCargo() {
    const { cargo, map } = this;
    if (!map?.gdpr) {
      cargo.hidden = true;
      return;
    }
    cargo.hidden = false;
    cargo.dataset.s = this.state.carrying ? "stuck" : "";
    cargo.textContent = this.state.carrying ? "Last: persondata" : "Last: ingen persondata";
  }

  frame(time) {
    const dt = Math.min(64, time - this.last);
    this.last = time;
    const s = this.state;
    if (!this.frozen) {
      if (s.current) {
        s.t += dt * this.speed;
        const p = Math.min(1, s.t / DURATION[s.current.t]);
        this.advance(s.current, p);
        if (p >= 1) {
          this.complete(s.current);
          this.nextAction();
        }
        this.dirty = true;
      } else if (s.running) {
        this.nextAction();
        this.dirty = true;
      }
      if (s.flash > 0) {
        s.flash = Math.max(0, s.flash - dt / 450);
        this.dirty = true;
      }
      if (s.confetti.length) {
        for (const c of s.confetti) {
          c.x += (c.vx * dt) / 16;
          c.y += (c.vy * dt) / 16;
          c.vy += (0.12 * dt) / 16;
          c.rot += c.vr;
          c.life -= dt / 1700;
        }
        s.confetti = s.confetti.filter((c) => c.life > 0);
        this.dirty = true;
      }
    }
    if (this.dirty && this.map && this.isVisible()) {
      this.draw();
      this.dirty = false;
    }
    requestAnimationFrame((next) => this.frame(next));
  }

  nextAction() {
    const s = this.state;
    while (s.queue.length && s.queue[0].t === "log") this.onAction?.(s.queue.shift());
    if (!s.queue.length) {
      s.current = null;
      if (s.running) {
        s.running = false;
        const done = s.onDone;
        s.onDone = null;
        done?.();
      }
      return;
    }
    const action = s.queue.shift();
    s.current = { ...action, fromX: s.x, fromY: s.y, fromAngle: s.angle };
    s.t = 0;
    s.shook = false;
  }

  advance(action, p) {
    const s = this.state;
    const e = ease(p);
    if (action.t === "move") {
      s.x = action.fromX + (action.x - action.fromX) * e;
      s.y = action.fromY + (action.y - action.fromY) * e;
    } else if (action.t === "turn") {
      s.angle = action.fromAngle + 90 * action.r * e;
    } else if (action.t === "pay") {
      s.paying[`${action.x},${action.y}`] = e;
    } else if (action.t === "crash") {
      const k = Math.sin(Math.PI * Math.min(p * 1.4, 1)) * 0.36;
      s.x = action.fromX + (action.x - action.fromX) * k;
      s.y = action.fromY + (action.y - action.fromY) * k;
      if (p > 0.3 && !s.shook) {
        s.shook = true;
        s.flash = 1;
        sounds.crash();
        if (!prefersReducedMotion()) restartAnimation(this.box, "shake");
      }
    }
  }

  complete(action) {
    const s = this.state;
    if (action.t === "move") {
      s.x = action.x;
      s.y = action.y;
      s.trail.push([action.x, action.y]);
      s.seen.add(`${action.x},${action.y}`);
    } else if (action.t === "turn") {
      s.angle = action.fromAngle + 90 * action.r;
    } else if (action.t === "pay") {
      s.paid.add(`${action.x},${action.y}`);
    } else if (action.t === "crash") {
      s.x = action.fromX;
      s.y = action.fromY;
    } else if (action.t === "drop") {
      s.carrying = false;
      this.updateCargo();
    }
    if (["pay", "report", "drop"].includes(action.t)) this.onAction?.(action);
  }

  celebrate() {
    if (prefersReducedMotion()) return;
    const s = this.state;
    for (let i = 0; i < 70; i++) {
      const angle = Math.random() * Math.PI * 2;
      const velocity = 1.5 + Math.random() * 4.5;
      s.confetti.push({
        x: (s.x + 0.5) * this.size,
        y: (s.y + 0.5) * this.size,
        vx: Math.cos(angle) * velocity,
        vy: Math.sin(angle) * velocity - 3,
        r: 3 + Math.random() * 4,
        rot: Math.random() * 6,
        vr: (Math.random() - 0.5) * 0.3,
        life: 1,
      });
    }
  }

  starPath(cx, cy, r) {
    const { ctx } = this;
    ctx.beginPath();
    starPoints(cx, cy, r).forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  }

  draw() {
    const { ctx, map, size: cs, theme: th, state: s } = this;
    const width = map.w * cs;
    const height = map.h * cs;
    const isRoad = (x, y) => {
      const cell = map.cells[y]?.[x];
      return Boolean(cell) && cell !== "#";
    };

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    for (let y = 0; y < map.h; y++) {
      for (let x = 0; x < map.w; x++) {
        const cell = map.cells[y][x];
        const land = map.land[y][x];
        const x0 = x * cs;
        const y0 = y * cs;
        const hue = th.hue + (COUNTRIES[land]?.hue ?? 0);
        ctx.fillStyle = `hsl(${hue} ${th.landS}% ${th.landL + ((x + y) % 2) * 0.8}%)`;
        ctx.fillRect(x0, y0, cs, cs);

        if (cell === "#") {
          if (map.gdpr && !isEu(land)) {
            ctx.save();
            ctx.beginPath();
            ctx.rect(x0, y0, cs, cs);
            ctx.clip();
            ctx.strokeStyle = th.hatch;
            ctx.lineWidth = 1;
            ctx.beginPath();
            for (let k = -cs; k < cs; k += 7) {
              ctx.moveTo(x0 + k, y0 + cs);
              ctx.lineTo(x0 + k + cs, y0);
            }
            ctx.stroke();
            ctx.restore();
          } else if ((x * 7 + y * 13) % 5 < 2) {
            ctx.fillStyle = th.dot;
            ctx.beginPath();
            ctx.arc(
              x0 + (cs * (((x * 3 + y) % 4) + 1)) / 5,
              y0 + (cs * (((x + y * 5) % 4) + 1)) / 5,
              Math.max(1, cs * 0.035),
              0,
              7,
            );
            ctx.fill();
          }
        } else {
          ctx.fillStyle = th.road;
          ctx.fillRect(x0, y0, cs, cs);
          ctx.strokeStyle = th.edge;
          ctx.lineWidth = 1;
          const edge = (ax, ay, bx, by) => {
            ctx.beginPath();
            ctx.moveTo(ax, ay);
            ctx.lineTo(bx, by);
            ctx.stroke();
          };
          if (!isRoad(x, y - 1)) edge(x0, y0 + 0.5, x0 + cs, y0 + 0.5);
          if (!isRoad(x, y + 1)) edge(x0, y0 + cs - 0.5, x0 + cs, y0 + cs - 0.5);
          if (!isRoad(x - 1, y)) edge(x0 + 0.5, y0, x0 + 0.5, y0 + cs);
          if (!isRoad(x + 1, y)) edge(x0 + cs - 0.5, y0, x0 + cs - 0.5, y0 + cs);
        }
      }
    }

    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = th.border;
    ctx.lineWidth = 1.5;
    for (let y = 0; y < map.h; y++) {
      for (let x = 0; x < map.w; x++) {
        const land = map.land[y][x];
        if (x + 1 < map.w && map.land[y][x + 1] !== land) {
          ctx.beginPath();
          ctx.moveTo((x + 1) * cs, y * cs);
          ctx.lineTo((x + 1) * cs, (y + 1) * cs);
          ctx.stroke();
        }
        if (y + 1 < map.h && map.land[y + 1][x] !== land) {
          ctx.beginPath();
          ctx.moveTo(x * cs, (y + 1) * cs);
          ctx.lineTo((x + 1) * cs, (y + 1) * cs);
          ctx.stroke();
        }
      }
    }
    ctx.setLineDash([]);

    const labelled = new Set();
    const fontSize = Math.max(9, Math.round(cs * 0.21));
    ctx.font = `700 ${fontSize}px ${th.mono}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    for (let y = 0; y < map.h; y++) {
      for (let x = 0; x < map.w; x++) {
        const land = map.land[y][x];
        if (labelled.has(land) || map.cells[y][x] !== "#") continue;
        labelled.add(land);
        let tx = x * cs + 5;
        if (isEu(land)) {
          ctx.fillStyle = th.accent;
          this.starPath(tx + fontSize * 0.45, y * cs + 4 + fontSize * 0.5, fontSize * 0.45);
          ctx.fill();
          tx += fontSize * 1.05;
        }
        ctx.fillStyle = th.label;
        ctx.fillText(land, tx, y * cs + 5);
      }
    }

    ctx.fillStyle = th.trail;
    for (const [x, y] of s.trail) {
      ctx.beginPath();
      ctx.arc((x + 0.5) * cs, (y + 0.5) * cs, cs * 0.06, 0, 7);
      ctx.fill();
    }

    for (let y = 0; y < map.h; y++) {
      for (let x = 0; x < map.w; x++) {
        const cell = map.cells[y][x];
        if (cell === "P") {
          const cx = (x + 0.5) * cs;
          const cy = (y + 0.5) * cs;
          const box = cs * 0.36;
          ctx.globalAlpha = s.seen.has(`${x},${y}`) ? 0.45 : 1;
          ctx.fillStyle = th.pkg;
          ctx.fillRect(cx - box / 2, cy - box / 2, box, box);
          ctx.fillStyle = th.strap;
          ctx.fillRect(cx - box * 0.08, cy - box / 2, box * 0.16, box);
          ctx.globalAlpha = 1;
        }
        if (cell === "B") {
          const key = `${x},${y}`;
          const open = s.paid.has(key) ? 1 : s.paying[key] || 0;
          const horizontal = isRoad(x - 1, y) || isRoad(x + 1, y);
          ctx.save();
          ctx.translate((x + 0.5) * cs, (y + 0.5) * cs);
          if (!horizontal) ctx.rotate(Math.PI / 2);
          ctx.fillStyle = th.post;
          ctx.fillRect(-cs * 0.16, -cs * 0.86, cs * 0.32, cs * 0.3);
          ctx.fillStyle = open >= 1 ? th.green : th.red;
          ctx.fillRect(-cs * 0.05, -cs * 0.76, cs * 0.1, cs * 0.1);
          ctx.translate(0, -cs * 0.42);
          ctx.rotate(((-open * Math.PI) / 2) * 0.92);
          const segment = (cs * 0.84) / 6;
          for (let i = 0; i < 6; i++) {
            ctx.fillStyle = i % 2 ? th.boom : th.red;
            ctx.fillRect(-cs * 0.05, i * segment, cs * 0.1, segment);
          }
          ctx.restore();
        }
      }
    }

    const gx = (map.goal.x + 0.5) * cs;
    const gy = (map.goal.y + 0.5) * cs;
    const gs = cs * 0.62;
    ctx.fillStyle = th.accent;
    ctx.fillRect(gx - gs / 2, gy - gs / 2, gs, gs);
    ctx.strokeStyle = th.goalMark;
    ctx.lineWidth = Math.max(1.2, cs * 0.03);
    ctx.strokeRect(gx - gs / 2 + cs * 0.05, gy - gs / 2 + cs * 0.05, gs - cs * 0.1, gs - cs * 0.1);
    ctx.fillStyle = th.goalMark;
    this.starPath(gx, gy, cs * 0.17);
    ctx.fill();

    ctx.font = `800 ${Math.max(10, Math.round(cs * 0.22))}px ${th.ui}`;
    ctx.textBaseline = "middle";
    ctx.textAlign = "center";
    for (const [point, name] of [
      [map.start, map.cities.start],
      [map.goal, map.cities.goal],
    ]) {
      const text = name.toUpperCase();
      const textWidth = ctx.measureText(text).width;
      const ty = point.y > 0 ? (point.y - 0.5) * cs : (point.y + 1.5) * cs;
      const tx = Math.min(width - textWidth / 2 - 6, Math.max(textWidth / 2 + 6, (point.x + 0.5) * cs));
      ctx.fillStyle = th.cityBg;
      ctx.fillRect(tx - textWidth / 2 - 6, ty - cs * 0.17, textWidth + 12, cs * 0.34);
      ctx.fillStyle = th.cityFg;
      ctx.fillText(text, tx, ty + cs * 0.02);
    }

    ctx.save();
    ctx.translate((s.x + 0.5) * cs, (s.y + 0.5) * cs);
    ctx.rotate((s.angle * Math.PI) / 180);
    const length = cs * 0.74;
    const breadth = cs * 0.42;
    const cab = length * 0.3;
    ctx.fillStyle = th.light;
    ctx.beginPath();
    ctx.moveTo(-breadth * 0.4, -length / 2);
    ctx.lineTo(breadth * 0.4, -length / 2);
    ctx.lineTo(breadth * 0.9, -length / 2 - cs * 0.5);
    ctx.lineTo(-breadth * 0.9, -length / 2 - cs * 0.5);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = th.wheel;
    for (const [sx, sy] of [
      [-1, -0.2],
      [1, -0.2],
      [-1, 0.3],
      [1, 0.3],
    ]) {
      ctx.fillRect(
        (sx * breadth) / 2 - (sx > 0 ? 0 : cs * 0.06),
        sy * length - cs * 0.07,
        cs * 0.06,
        cs * 0.14,
      );
    }
    ctx.fillStyle = th.accent;
    ctx.fillRect(-breadth / 2, -length / 2 + cab + cs * 0.03, breadth, length - cab - cs * 0.03);
    if (s.carrying) {
      ctx.fillStyle = th.data;
      ctx.fillRect(-breadth * 0.22, -length / 2 + cab + cs * 0.12, breadth * 0.44, breadth * 0.44);
    } else {
      ctx.fillStyle = th.stripe;
      ctx.fillRect(-breadth / 2 + cs * 0.05, -length / 2 + cab + cs * 0.1, breadth - cs * 0.1, cs * 0.05);
    }
    ctx.fillStyle = th.cab;
    ctx.fillRect(-breadth * 0.46, -length / 2, breadth * 0.92, cab);
    ctx.fillStyle = th.window;
    ctx.fillRect(-breadth * 0.36, -length / 2 + cs * 0.04, breadth * 0.72, cab * 0.38);
    ctx.restore();

    for (const c of s.confetti) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, c.life);
      ctx.translate(c.x, c.y);
      ctx.rotate(c.rot);
      ctx.fillStyle = th.accent;
      this.starPath(0, 0, c.r);
      ctx.fill();
      ctx.restore();
    }

    if (s.flash > 0) {
      ctx.fillStyle = `rgba(${th.flash},${s.flash * 0.28})`;
      ctx.fillRect(0, 0, width, height);
    }
  }
}
