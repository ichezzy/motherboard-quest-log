/**
 * Clue board: the clues of a conclusion below its card, tied to it with traces.
 *
 * Plain DOM, no Foundry - the preview page in tools/preview uses this file too.
 *
 * Markup (see templates/quest-view.hbs):
 *   .mql-board-set
 *     svg.mql-board-strings          drawn here, below the cards
 *     .mql-card.mql-card-conclusion  the strings start at its lower edge
 *     .mql-board-clues
 *       .mql-card.mql-card-clue > .mql-pin   ... and end at these pins
 */

import { chamferPath } from "./group-logic.mjs";

const SVG = "http://www.w3.org/2000/svg";
const SEEN_KEY = "motherboard-quest-log.seenClues";

/**
 * A circuit trace: straight down, along a bus line, straight down to the pin - with 45° corners.
 * @param {{x: number, y: number}} a
 * @param {{x: number, y: number}} b
 * @param {number} busY   height of the shared bus line between a and b
 */
export function tracePath(a, b, busY) {
  const n = v => Math.round(v * 10) / 10;
  const dx = b.x - a.x;
  const corner = Math.min(8, Math.abs(dx) / 2, busY - a.y, b.y - busY);
  if (Math.abs(dx) < 1 || corner <= 0) return `M ${n(a.x)} ${n(a.y)} L ${n(a.x)} ${n(busY)} L ${n(b.x)} ${n(busY)} L ${n(b.x)} ${n(b.y)}`;
  const s = Math.sign(dx);
  return [
    `M ${n(a.x)} ${n(a.y)}`,
    `L ${n(a.x)} ${n(busY - corner)}`,
    `L ${n(a.x + s * corner)} ${n(busY)}`,
    `L ${n(b.x - s * corner)} ${n(busY)}`,
    `L ${n(b.x)} ${n(busY + corner)}`,
    `L ${n(b.x)} ${n(b.y)}`
  ].join(" ");
}

/** How far beside a card a trace runs down to the next row, in pixels. */
const LANE = 9;

/**
 * Where a trace on its way to a lower row can run straight down: at `x`, or in the lane beside
 * the cards above that is nearest to it.
 * @param {number} x
 * @param {{left: number, right: number}[]} cards   the cards above
 * @param {number} width   the board's width
 */
export function freeLane(x, cards, width) {
  const free = at => cards.every(c => at <= c.left - LANE / 2 || at >= c.right + LANE / 2);
  if (free(x)) return x;
  const lanes = cards.flatMap(c => [c.left - LANE, c.right + LANE])
    .filter(at => at > LANE / 2 && at < width - LANE / 2 && free(at))
    .sort((a, b) => Math.abs(a - x) - Math.abs(b - x));
  return lanes[0] ?? x;
}

/** Draw the traces of one conclusion. */
export function drawStrings(set) {
  const svg = set.querySelector(":scope > .mql-board-strings");
  const from = set.querySelector(":scope > .mql-card-conclusion");
  if (!svg || !from) return;
  const box = set.getBoundingClientRect();
  if (!box.width || !set.offsetWidth) return; // not on screen (closed tab, collapsed)
  // Foundry can scale a whole window - measure in screen pixels, draw in the set's own pixels.
  const scale = box.width / set.offsetWidth;
  const point = (rect, y) => ({
    x: (rect.left + rect.width / 2 - box.left) / scale,
    y: (rect.top + rect.height * y - box.top) / scale
  });
  // From the lower edge of the conclusion card, so no string shows through a see-through card.
  const start = point(from.getBoundingClientRect(), 0.97);

  svg.setAttribute("viewBox", `0 0 ${set.offsetWidth} ${set.offsetHeight}`);
  svg.setAttribute("width", set.offsetWidth);
  svg.setAttribute("height", set.offsetHeight);
  const ends = [...set.querySelectorAll(".mql-card-clue > .mql-pin")].map(pin => {
    const card = pin.parentElement.getBoundingClientRect();
    return {
      pin,
      at: point(pin.getBoundingClientRect(), 0.5),
      card: {
        left: (card.left - box.left) / scale, right: (card.right - box.left) / scale,
        top: (card.top - box.top) / scale, bottom: (card.bottom - box.top) / scale
      }
    };
  });
  const busY = start.y + (Math.min(...ends.map(e => e.at.y)) - start.y) / 2;
  const paths = [];
  const trace = ({ at, card }) => {
    // A lower row: down between the cards above, then along a bus of its own.
    const above = ends.map(e => e.card).filter(c => c.bottom <= card.top + 1);
    const lane = freeLane(at.x, above, set.offsetWidth);
    if (lane === at.x) return tracePath(start, at, busY);
    const rowBus = (Math.max(...above.map(c => c.bottom)) + at.y) / 2;
    return chamferPath([start, { x: start.x, y: busY }, { x: lane, y: busY }, { x: lane, y: rowBus }, { x: at.x, y: rowBus }, at]);
  };
  for (const end of ends) {
    const d = trace(end);
    const { classList } = end.pin.parentElement;
    const parts = classList.contains("mql-unfound") ? ["mql-string mql-string-unfound"] : ["mql-string-glow", "mql-string"];
    if (classList.contains("mql-new")) parts.push("mql-string-shine is-new"); // its light runs to the conclusion once
    for (const part of parts) {
      const path = document.createElementNS(SVG, "path");
      path.setAttribute("d", d);
      path.setAttribute("class", part);
      path.setAttribute("pathLength", 100);
      paths.push(path);
    }
  }
  svg.replaceChildren(...paths);
}

// One observer for all boards: redraw when a board changes size; forget boards that are gone.
let observer = null;
function watch(set) {
  observer ??= new ResizeObserver(entries => {
    for (const { target } of entries) {
      if (target.isConnected) drawStrings(target);
      else observer.unobserve(target);
    }
  });
  observer.observe(set);
}

/**
 * Draw every board below `root` and keep the strings in place when the window changes size.
 * @param {HTMLElement} root
 */
export function showBoards(root) {
  const sets = [...root.querySelectorAll(".mql-board-set")];
  for (const set of sets) {
    drawStrings(set);
    watch(set);
  }
  // Fonts change the size of the cards once they have loaded.
  document.fonts?.ready.then(() => sets.forEach(set => set.isConnected && drawStrings(set)));
}

/**
 * Let clues (and conclusions the group has figured out) this browser hasn't seen yet light up for a moment.
 * With `peek` nothing lights up and new clues stay unseen - they wait in a closed tab.
 * @param {HTMLElement} root
 * @param {string} key   one quest, e.g. its uuid
 * @param {{peek?: boolean}} [options]
 * @returns {number} how many clues are new
 */
export function markNewClues(root, key, { peek = false } = {}) {
  const cards = [...root.querySelectorAll(".mql-card-clue[data-id]:not(.mql-unfound), .mql-card-conclusion.is-clear[data-id]")];
  if (!cards.length) return 0;
  let seen = {};
  try {
    seen = JSON.parse(localStorage.getItem(SEEN_KEY) ?? "{}") ?? {};
  } catch { /* private window or blocked storage: nothing lights up */
    return 0;
  }
  const known = new Set(seen[key] ?? []);
  const first = !(key in seen); // first look at this quest: everything is "known" already
  const fresh = first ? [] : cards.filter(card => !known.has(card.dataset.id));
  // Peeking leaves new clues unseen; a first look still notes what is there, so later clues count as new.
  if (peek && fresh.length) return fresh.length;
  if (!peek && fresh.length) {
    for (const card of fresh) {
      card.classList.add("mql-new");
      card.addEventListener("animationend", () => card.classList.remove("mql-new"), { once: true });
    }
    for (const set of new Set(fresh.map(card => card.closest(".mql-board-set")))) if (set) drawStrings(set);
  }
  for (const card of cards) known.add(card.dataset.id);
  seen[key] = [...known];
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify(seen));
  } catch { /* see above */ }
  return fresh.length;
}
