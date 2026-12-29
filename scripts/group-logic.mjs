/**
 * Group Board: placing cards. No Foundry globals, so the tests can import it.
 */
import { BOARD_SIZE, BOARD_GRID, CARD_WIDTH } from "./constants.mjs";

/**
 * Where a card ends up: on the grid, and fully on the board.
 * @param {number} x
 * @param {number} y
 * @param {{width: number, height: number}} card   the card's size
 * @param {{width: number, height: number}} [board]
 */
export function placeCard(x, y, card, board = BOARD_SIZE) {
  const snap = v => Math.round(v / BOARD_GRID) * BOARD_GRID;
  const clamp = (v, max) => Math.min(Math.max(0, v), Math.max(0, max));
  return {
    x: clamp(snap(x), board.width - card.width),
    y: clamp(snap(y), board.height - card.height)
  };
}

/**
 * A spot for a new card near (x, y) that no other card has taken exactly - new cards
 * fan out a little instead of hiding each other.
 * @param {{x: number, y: number}[]} taken
 */
export function freeSpot(taken, x, y, step = 3 * BOARD_GRID) {
  const used = new Set(taken.map(p => `${p.x},${p.y}`));
  let spot = { x, y };
  for (let i = 1; used.has(`${spot.x},${spot.y}`) && i < 50; i++) spot = { x: x + i * step, y: y + i * step };
  return spot;
}

/**
 * The top-left corner of everything on the board, minus a margin - where to look first.
 * @param {{x: number, y: number}[]} cards
 */
export function firstView(cards, margin = 40) {
  if (!cards.length) return { left: 0, top: 0 };
  return {
    left: Math.max(0, Math.min(...cards.map(c => c.x)) - margin),
    top: Math.max(0, Math.min(...cards.map(c => c.y)) - margin)
  };
}

/**
 * Where a card dropped at a screen point lands: centred under the pointer, on the grid.
 * @param {{left: number, top: number}} rect   the board's box on screen
 * @param {number} scale                        screen pixels per board pixel
 */
export function dropSpot(clientX, clientY, rect, scale = 1, card = { width: CARD_WIDTH, height: 96 }, board = BOARD_SIZE) {
  return placeCard((clientX - rect.left) / scale - card.width / 2, (clientY - rect.top) / scale - 24, card, board);
}

/** What a linked document is on a card: quest, person (actor), item or document (journal). */
export function linkKind(uuid = "", isQuest = false) {
  if (isQuest) return "quest";
  const types = [...String(uuid).matchAll(/(Actor|Item|JournalEntryPage|JournalEntry)\./g)].map(m => m[1]);
  const last = types.at(-1);
  if (last === "Actor") return "person";
  if (last === "Item") return "item";
  if (last) return "document";
  return "link";
}

/** A clue's text on a card: "@UUID[…]{Label}" becomes "Label", line breaks stay. */
export function cardText(text = "") {
  return String(text)
    .replace(/@\w+\[[^\]]*\]\{([^}]*)\}/g, "$1")
    .replace(/@\w+\[([^\]]*)\]/g, "$1")
    .replace(/[ \t]+/g, " ")
    .trim();
}

/** The key of a pinned clue or conclusion: its quest and its id. */
export const clueKey = (quest, clue) => `${quest}|${clue}`;

/**
 * The "Found clues" drawer: quests with their found clues (and the conclusions figured out),
 * which are on the board already, and how many are not yet. What is not on the board comes first.
 * @param {{uuid: string, name: string, clues: {id: string, kind: string, text: string, name?: string}[]}[]} quests
 * @param {Set<string>} pinned   clueKey() of every clue on the board
 */
export function clueShelf(quests, pinned = new Set()) {
  let open = 0;
  const groups = [];
  for (const quest of quests) {
    if (!quest.clues.length) continue;
    const clues = quest.clues.map(clue => {
      const isPinned = pinned.has(clueKey(quest.uuid, clue.id));
      if (!isPinned) open++;
      return { ...clue, label: cardText(clue.text) || clue.name || "", pinned: isPinned };
    });
    clues.sort((a, b) => a.pinned - b.pinned);
    groups.push({ uuid: quest.uuid, name: quest.name, personal: quest.personal ?? "", clues });
  }
  groups.sort((a, b) => a.clues[0].pinned - b.clues[0].pinned);
  return { groups, open };
}

/** The key of a string between two cards: the same both ways round. */
export const stringKey = (a, b) => [String(a), String(b)].sort().join("|");

/**
 * The strings to draw: both ends on the board, no card tied to itself, each pair once.
 * @param {{id: string, from: string, to: string}[]} strings
 * @param {Set<string>} cards   ids of the cards on the board
 */
export function liveStrings(strings, cards) {
  const seen = new Set();
  return strings.filter(s => {
    if (!s.from || !s.to || s.from === s.to || !cards.has(s.from) || !cards.has(s.to)) return false;
    const key = stringKey(s.from, s.to);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * A line through these points (straight lines, right angles) with its corners cut at 45°,
 * like a trace on a circuit board: at most `size` pixels, never more than half a segment.
 * @param {{x: number, y: number}[]} points
 */
export function chamferPath(points, size = 8) {
  const n = v => Math.round(v * 10) / 10;
  const at = p => `${n(p.x)} ${n(p.y)}`;
  // Without repeated points and points in the middle of a straight run.
  const pts = points.filter((p, i) => i === 0 || p.x !== points[i - 1].x || p.y !== points[i - 1].y)
    .filter((p, i, all) => {
      if (i === 0 || i === all.length - 1) return true;
      const [a, b] = [all[i - 1], all[i + 1]];
      return (b.x - a.x) * (p.y - a.y) !== (b.y - a.y) * (p.x - a.x);
    });
  const parts = [`M ${at(pts[0])}`];
  for (let i = 1; i < pts.length - 1; i++) {
    const [p, q, r] = [pts[i - 1], pts[i], pts[i + 1]];
    const lenIn = Math.hypot(q.x - p.x, q.y - p.y);
    const lenOut = Math.hypot(r.x - q.x, r.y - q.y);
    const c = Math.min(size, lenIn / 2, lenOut / 2);
    parts.push(`L ${at({ x: q.x - ((q.x - p.x) / lenIn) * c, y: q.y - ((q.y - p.y) / lenIn) * c })}`);
    parts.push(`L ${at({ x: q.x + ((r.x - q.x) / lenOut) * c, y: q.y + ((r.y - q.y) / lenOut) * c })}`);
  }
  parts.push(`L ${at(pts.at(-1))}`);
  return parts.join(" ");
}

/** How much room there must be between two cards for a trace to run between them. */
const ROUTE_GAP = 32;

/** Traces keep this far inside a card's edge before they count as running under it. */
const CARD_MARGIN = 4;

const round4 = v => Math.round(v / 4) * 4;

/** Two traces closer than this, side by side, look like one. */
const TRACE_SPACING = 6;

/** The straight pieces of a route. */
export function segmentsOf(points) {
  return points.slice(1).map((q, i) => ({ a: points[i], b: q }));
}

/** Do two straight pieces run on top of each other (parallel, close, sharing a stretch)? */
function runTogether(s, t) {
  const along = (u, v, axis) => Math.min(Math.max(u.a[axis], u.b[axis]), Math.max(v.a[axis], v.b[axis]))
    - Math.max(Math.min(u.a[axis], u.b[axis]), Math.min(v.a[axis], v.b[axis]));
  if (s.a.y === s.b.y && t.a.y === t.b.y) return Math.abs(s.a.y - t.a.y) < TRACE_SPACING && along(s, t, "x") > CARD_MARGIN;
  if (s.a.x === s.b.x && t.a.x === t.b.x) return Math.abs(s.a.x - t.a.x) < TRACE_SPACING && along(s, t, "y") > CARD_MARGIN;
  return false;
}

/**
 * How bad a route is: how many cards it runs under, and how often it runs on top of a trace
 * that is already there (except into the same pin - traces of one card meet there anyway).
 */
function badness(points, rects, taken, pins) {
  let count = 0;
  for (const seg of segmentsOf(points)) {
    const { a: p, b: q } = seg;
    const box = { left: Math.min(p.x, q.x), right: Math.max(p.x, q.x), top: Math.min(p.y, q.y), bottom: Math.max(p.y, q.y) };
    for (const r of rects) {
      if (box.right > r.left + CARD_MARGIN && box.left < r.right - CARD_MARGIN
        && box.bottom > r.top + CARD_MARGIN && box.top < r.bottom - CARD_MARGIN) count++;
    }
    const isLeg = p.x === q.x && pins.includes(p.x);
    if (!isLeg) count += taken.filter(t => runTogether(seg, t)).length;
  }
  return count;
}

/**
 * The trace between two cards, as a path. The ways it may take, best first:
 *   one card well below the other - out of the upper card's lower edge, across between the two
 *     cards (halfway, or higher or lower), down into the lower card's pin, like the quest view's board;
 *   always - up from both pins and across on a bridge above the higher one (longer traces bridge
 *     higher, so they don't hide shorter ones), or a higher bridge still.
 * It takes the first way that runs under the fewest cards and on top of the fewest traces.
 * @param {{x: number, top: number, bottom: number}} a   a card: its pin (x, top) and its lower edge
 * @param {{x: number, top: number, bottom: number}} b
 * @param {{left: number, top: number, right: number, bottom: number}[]} [cards]   every card on the board
 * @param {{a: {x: number, y: number}, b: {x: number, y: number}}[]} [taken]   traces drawn already (segmentsOf)
 * @param {number} [edge]   no bridge goes higher than this (the board's edge)
 * @returns {{x: number, y: number}[]}   the route's corners - chamferPath() draws it
 */
export function routeBetween(a, b, cards = [], taken = [], edge = 6) {
  // Always from the upper (or left) card: the same trace whichever way round it was tied.
  if (a.top > b.top || (a.top === b.top && a.x > b.x)) [a, b] = [b, a];
  const ways = [];
  const gap = b.top - a.bottom;
  if (gap >= ROUTE_GAP) {
    for (const t of [0.5, 0.25, 0.75]) {
      const busY = round4(a.bottom + gap * t);
      ways.push([{ x: a.x, y: a.bottom - 2 }, { x: a.x, y: busY }, { x: b.x, y: busY }, { x: b.x, y: b.top }]);
    }
  }
  if (Math.abs(b.x - a.x) < 1) {
    ways.push([{ x: a.x, y: a.top }, { x: b.x, y: b.top }]);
  } else {
    const lift = Math.min(120, 20 + Math.abs(b.x - a.x) * 0.06);
    for (const higher of [0, 32, 64]) {
      const busY = Math.max(edge, round4(Math.min(a.top, b.top) - lift - higher));
      ways.push([{ x: a.x, y: a.top }, { x: a.x, y: busY }, { x: b.x, y: busY }, { x: b.x, y: b.top }]);
    }
  }
  let best = ways[0];
  let fewest = Infinity;
  for (const way of ways) {
    const count = badness(way, cards, taken, [a.x, b.x]);
    if (count < fewest) [best, fewest] = [way, count];
    if (!count) break;
  }
  return best;
}

/* ---------- Zoom ---------- */

/** The zoom buttons' steps (1 = 100 %); the mouse wheel zooms freely in between. */
export const ZOOM_STEPS = [0.3, 0.4, 0.5, 0.65, 0.8, 1, 1.25, 1.5];
const ZOOM_MIN = ZOOM_STEPS[0];
const ZOOM_MAX = ZOOM_STEPS.at(-1);

/** One notch of a mouse wheel (about 100 pixels) zooms by 15 %. */
const WHEEL_RATE = Math.log(1.15) / 100;

/** A zoom the board can show: between the smallest and the largest step; 1 for anything odd. */
export function clampZoom(zoom) {
  const z = Number(zoom);
  if (!Number.isFinite(z) || z <= 0) return 1;
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z));
}

/** Can the board zoom further in (+1) or out (-1)? */
export function canZoom(zoom, direction) {
  const z = clampZoom(zoom);
  return direction > 0 ? z < ZOOM_MAX - 0.001 : z > ZOOM_MIN + 0.001;
}

/** The next button step from a zoom: in (+1) or out (-1). */
export function zoomStep(zoom, direction) {
  const z = clampZoom(zoom);
  if (direction > 0) return ZOOM_STEPS.find(step => step > z + 0.001) ?? ZOOM_MAX;
  return ZOOM_STEPS.findLast(step => step < z - 0.001) ?? ZOOM_MIN;
}

/** The zoom after the mouse wheel turned by deltaY pixels (down zooms out). */
export function wheelZoom(zoom, deltaY) {
  const delta = Math.max(-100, Math.min(100, Number(deltaY) || 0));
  return clampZoom(clampZoom(zoom) * Math.exp(-delta * WHEEL_RATE));
}

/** The zoom as the bar shows it. */
export const zoomLabel = zoom => `${Math.round(clampZoom(zoom) * 100)}%`;

/** The board at a zoom: its scale, and the size it takes up in the view. */
export function zoomBox(zoom, board = BOARD_SIZE) {
  const scale = clampZoom(zoom);
  return { scale, width: board.width * scale, height: board.height * scale, label: zoomLabel(scale) };
}
