import { test } from "node:test";
import assert from "node:assert/strict";
import { placeCard, freeSpot, firstView } from "../scripts/group-logic.mjs";

const card = { width: 208, height: 120 };
const board = { width: 2400, height: 1600 };

test("cards snap to the grid", () => {
  assert.deepEqual(placeCard(101, 203, card, board), { x: 104, y: 200 });
});

test("cards stay on the board", () => {
  assert.deepEqual(placeCard(-50, -3, card, board), { x: 0, y: 0 });
  assert.deepEqual(placeCard(2390, 1590, card, board), { x: 2192, y: 1480 });
});

test("a new card does not land exactly on another one", () => {
  assert.deepEqual(freeSpot([], 400, 300), { x: 400, y: 300 });
  assert.deepEqual(freeSpot([{ x: 400, y: 300 }], 400, 300), { x: 424, y: 324 });
  assert.deepEqual(freeSpot([{ x: 400, y: 300 }, { x: 424, y: 324 }], 400, 300), { x: 448, y: 348 });
});

test("the board first shows where the cards are", () => {
  assert.deepEqual(firstView([]), { left: 0, top: 0 });
  assert.deepEqual(firstView([{ x: 600, y: 500 }, { x: 900, y: 420 }]), { left: 560, top: 380 });
  assert.deepEqual(firstView([{ x: 10, y: 20 }]), { left: 0, top: 0 });
});
