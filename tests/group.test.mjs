import { test } from "node:test";
import assert from "node:assert/strict";
import { placeCard, freeSpot, firstView, dropSpot, linkKind, cardText, clueKey, clueShelf } from "../scripts/group-logic.mjs";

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


test("a dropped card lands centred under the pointer", () => {
  // Board at (100, 50) on screen, not scaled: pointer at board (500, 300) → card corner (396, 276) → grid
  assert.deepEqual(dropSpot(600, 350, { left: 100, top: 50 }, 1), { x: 400, y: 280 });
  // Window scaled to 50 %: the same screen distance is twice as far on the board
  assert.deepEqual(dropSpot(350, 200, { left: 100, top: 50 }, 0.5), { x: 400, y: 280 });
  assert.deepEqual(dropSpot(0, 0, { left: 100, top: 50 }, 1), { x: 0, y: 0 });
});

test("what a linked document is", () => {
  assert.equal(linkKind("Actor.abc"), "person");
  assert.equal(linkKind("Item.abc"), "item");
  assert.equal(linkKind("JournalEntry.abc"), "document");
  assert.equal(linkKind("JournalEntry.abc.JournalEntryPage.def"), "document");
  assert.equal(linkKind("Compendium.world.npcs.Actor.abc"), "person");
  assert.equal(linkKind("JournalEntry.abc.JournalEntryPage.def", true), "quest");
  assert.equal(linkKind(""), "link");
});

test("clue text on a card: links become their label, line breaks stay", () => {
  assert.equal(cardText("Seen near @UUID[Actor.x]{Rook}\nat night"), "Seen near Rook\nat night");
  assert.equal(cardText("  @Check[agility]  "), "agility");
});

test("the drawer: found clues per quest, pinned ones marked, the rest counted", () => {
  const quests = [
    { uuid: "Q1", name: "Bake", clues: [{ id: "a", text: "Oil on the door", name: "" }, { id: "b", text: "", name: "Rook's log" }] },
    { uuid: "Q2", name: "Empty", clues: [] }
  ];
  const { groups, open } = clueShelf(quests, new Set([clueKey("Q1", "a")]));
  assert.equal(open, 1);
  assert.deepEqual(groups.map(g => g.uuid), ["Q1"]);
  assert.deepEqual(groups[0].clues.map(c => [c.id, c.label, c.pinned]), [["a", "Oil on the door", true], ["b", "Rook's log", false]]);
});
