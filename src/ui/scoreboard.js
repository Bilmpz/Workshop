import { LEVELS, LEVEL_COUNT } from "../content/levels.js";
import { compareStandings } from "../game/scoring.js";
import { $, html, prefersReducedMotion, restartAnimation } from "../lib/dom.js";
import { formatDuration, parseTime, plural, timeAgo } from "../lib/format.js";
import { auditPlayer } from "../security/audit.js";
import { roomStatus } from "./screens.js";

const ROW_HEIGHT = 61;
const FEED_SIZE = 14;

const levelAt = (number) => LEVELS[Math.min(LEVEL_COUNT - 1, Math.max(0, (number || 1) - 1))];

/** Ranks the players whose rows pass the audit. Rows that do not are left out. */
export function rankPlayers(players, room) {
  return Object.values(players)
    .filter((row) => auditPlayer(row, room, LEVEL_COUNT).ok)
    .map((row) => ({
      id: row.id,
      name: row.name,
      score: row.score ?? 0,
      solved: row.solved ?? 0,
      time: row.score > 0 ? (row.best?.st ?? 0) : 0,
      joined: parseTime(row.joined_at) || 0,
    }))
    .sort(compareStandings);
}

function describeEvent(event) {
  const level = levelAt(event.level);
  switch (event.kind) {
    case "solve":
      return { what: html`<b>${event.name}</b> klarede ${level.title}`, gain: `+${event.points}` };
    case "improve":
      return { what: html`<b>${event.name}</b> forbedrede ${level.title}`, gain: `+${event.points}` };
    case "finish":
      return {
        what: html`<b>${event.name}</b> har klaret alle ${LEVEL_COUNT} baner`,
        gain: `${LEVEL_COUNT}/${LEVEL_COUNT}`,
      };
    default:
      return { what: html`<b>${event.name}</b> er med`, gain: "" };
  }
}

export class Scoreboard {
  constructor({ getPlayerId }) {
    this.getPlayerId = getPlayerId;
    this.rows = new Map();
    this.lastScore = new Map();
    this.el = {
      view: $("#view-scoreboard"),
      sub: $("#sb-sub"),
      url: $("#sb-url"),
      join: $("#sb-join"),
      podium: $("#podium"),
      box: $("#rank-box"),
      head: $("#rank-box .rank-head"),
      rank: $("#rank"),
      more: $("#more"),
      empty: $("#rank-empty"),
      feed: $("#feed"),
      feedEmpty: $("#feed-empty"),
    };
  }

  render({ players, events, room }) {
    const standings = rankPlayers(players, room);
    this.el.url.textContent = location.href.split("#")[0].replace(/^https?:\/\//, "");
    this.el.sub.textContent = [
      plural(standings.length, "spiller", "spillere"),
      `${LEVEL_COUNT} baner`,
      roomStatus(room),
      "ved lige point vinder den hurtigste",
    ].join(" · ");
    this.renderPodium(room.ended ? standings.filter((player) => player.score > 0).slice(0, 3) : []);
    this.renderRank(standings);
    this.renderFeed(events, new Set(standings.map((player) => player.id)));
  }

  renderPodium(top) {
    const { podium, join } = this.el;
    podium.hidden = top.length === 0;
    join.hidden = top.length > 0;
    podium.innerHTML = String(
      html`${top.map(
        (player, i) =>
          html`<div class="podium-place" data-place="${i + 1}">
            <span class="lbl">${i + 1}. plads</span>
            <span class="nm">${player.name}</span>
            <span class="res"
              >${player.score} point<span>${formatDuration(player.time, { tenths: true })}</span></span
            >
          </div>`,
      )}`,
    );
  }

  capacity() {
    if (!window.matchMedia("(min-width: 1000px)").matches) return 20;
    const { box, head, podium } = this.el;
    const used = head.offsetHeight + (podium.hidden ? 0 : podium.offsetHeight) + 44;
    return Math.max(3, Math.floor((box.clientHeight - used) / ROW_HEIGHT));
  }

  renderRank(standings) {
    const top = standings.slice(0, this.capacity());
    const before = new Map([...this.rows].map(([id, el]) => [id, el.getBoundingClientRect().top]));
    const created = new Set();
    const kept = new Set();
    const me = this.getPlayerId();

    top.forEach((player, i) => {
      let el = this.rows.get(player.id);
      if (!el) {
        el = document.createElement("li");
        el.className = "rrow";
        el.innerHTML =
          '<span class="rk"></span><span class="nm"></span><span class="prog"></span><span class="pts"></span><span class="tm"></span>';
        this.rows.set(player.id, el);
        created.add(player.id);
      }
      el.classList.toggle("lead", i === 0 && player.score > 0);
      el.querySelector(".rk").textContent = i + 1;
      el.querySelector(".nm").innerHTML = String(
        html`${player.name}${player.id === me ? html`<small>dig</small>` : ""}`,
      );
      el.querySelector(".prog").innerHTML = Array.from(
        { length: LEVEL_COUNT },
        (_, k) => `<i class="${k < player.solved ? "on" : ""}"></i>`,
      ).join("");
      el.querySelector(".pts").textContent = player.score;
      el.querySelector(".tm").textContent =
        player.score > 0 ? formatDuration(player.time, { tenths: true }) : "–";
      const previous = this.lastScore.get(player.id);
      if (previous != null && previous !== player.score && !prefersReducedMotion())
        restartAnimation(el, "flash");
      this.lastScore.set(player.id, player.score);
      this.el.rank.append(el);
      kept.add(player.id);
    });

    for (const [id, el] of this.rows) {
      if (kept.has(id)) continue;
      el.remove();
      this.rows.delete(id);
    }

    if (!prefersReducedMotion() && !this.el.view.hidden) {
      for (const [id, el] of this.rows) {
        const from = before.get(id);
        if (from == null || created.has(id)) {
          el.animate(
            [
              { opacity: 0, transform: "translateY(8px)" },
              { opacity: 1, transform: "none" },
            ],
            {
              duration: 300,
              easing: "ease-out",
            },
          );
          continue;
        }
        const delta = from - el.getBoundingClientRect().top;
        if (Math.abs(delta) > 1) {
          el.animate([{ transform: `translateY(${delta}px)` }, { transform: "none" }], {
            duration: 500,
            easing: "cubic-bezier(.2,.8,.2,1)",
          });
        }
      }
    }

    this.el.empty.hidden = standings.length > 0;
    this.el.more.hidden = standings.length <= top.length;
    this.el.more.textContent = `+ ${standings.length - top.length} flere spillere`;
  }

  renderFeed(events, validPlayers) {
    const recent = events
      .filter((event) => validPlayers.has(event.player_id))
      .slice()
      .sort((a, b) => parseTime(a.created_at) - parseTime(b.created_at))
      .slice(-FEED_SIZE)
      .reverse();
    this.el.feedEmpty.hidden = recent.length > 0;
    this.el.feed.innerHTML = String(
      html`${recent.map((event) => {
        const { what, gain } = describeEvent(event);
        return html`<li>
          <span class="what">${what}</span><span class="gain">${gain}</span
          ><span class="when">${timeAgo(event.created_at)}</span>
        </li>`;
      })}`,
    );
  }

  clear() {
    this.rows.forEach((el) => el.remove());
    this.rows.clear();
    this.lastScore.clear();
  }
}
