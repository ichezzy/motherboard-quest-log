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

/** The key of a pinned clue: its quest and its id. */
export const clueKey = (quest, clue) => `${quest}|${clue}`;

/**
 * The "Found clues" drawer: quests with their found clues, which are on the board already,
 * and how many are not yet.
 * @param {{uuid: string, name: string, clues: {id: string, text: string, name: string}[]}[]} quests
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
    groups.push({ uuid: quest.uuid, name: quest.name, clues });
  }
  return { groups, open };
}
