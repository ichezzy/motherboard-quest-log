/**
 * Group Board: placing cards. No Foundry globals, so the tests can import it.
 */
import { BOARD_SIZE, BOARD_GRID } from "./constants.mjs";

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
