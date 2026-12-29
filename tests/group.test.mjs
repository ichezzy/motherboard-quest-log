import { test } from "node:test";
import assert from "node:assert/strict";
import { placeCard, freeSpot, firstView, dropSpot, linkKind, cardText, clueKey, clueShelf, stringKey, liveStrings, chamferPath, routeBetween, segmentsOf,
  ZOOM_STEPS, clampZoom, canZoom, zoomStep, wheelZoom, zoomLabel, zoomBox } from "../scripts/group-logic.mjs";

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
    { uuid: "Q1", name: "Bake", personal: "Personal", clues: [{ id: "a", text: "Oil on the door", name: "" }, { id: "b", text: "", name: "Rook's log" }] },
    { uuid: "Q2", name: "Empty", clues: [] }
  ];
  const { groups, open } = clueShelf(quests, new Set([clueKey("Q1", "a")]));
  assert.equal(open, 1);
  assert.deepEqual(groups.map(g => g.uuid), ["Q1"]);
  assert.equal(groups[0].personal, "Personal");
  assert.deepEqual(groups[0].clues.map(c => [c.id, c.label, c.pinned]), [["b", "Rook's log", false], ["a", "Oil on the door", true]], "what is not on the board yet comes first");
});

test("a string is the same both ways round", () => {
  assert.equal(stringKey("a", "b"), stringKey("b", "a"));
  assert.notEqual(stringKey("a", "b"), stringKey("a", "c"));
});

test("only strings between two cards on the board are drawn, each pair once", () => {
  const cards = new Set(["a", "b", "c"]);
  const strings = [
    { id: "1", from: "a", to: "b" },
    { id: "2", from: "b", to: "a" }, // the same pair
    { id: "3", from: "a", to: "a" }, // tied to itself
    { id: "4", from: "a", to: "gone" }, // the other card was removed
    { id: "5", from: "", to: "c" },
    { id: "6", from: "c", to: "b" }
  ];
  assert.deepEqual(liveStrings(strings, cards).map(s => s.id), ["1", "6"]);
});

/** The highest point of a path (its bridge). */
const bridgeY = d => Math.min(...[...d.matchAll(/-?\d+(?:\.\d+)?/g)].map(m => Number(m[0])).filter((v, i) => i % 2 === 1));

/** A route as the path drawn. */
const route = (...args) => chamferPath(routeBetween(...args));

/** A card for routeBetween: its pin, its lower edge and its box. */
const box = (x, y, height = 80) => ({ x: x + 104, top: y, bottom: y + height, left: x, right: x + 208 });

test("traces turn their corners at 45°", () => {
  assert.equal(chamferPath([{ x: 0, y: 0 }, { x: 0, y: 100 }, { x: 100, y: 100 }]), "M 0 0 L 0 92 L 8 100 L 100 100");
  // Short pieces get small corners; points on a straight run are left out.
  assert.equal(chamferPath([{ x: 0, y: 0 }, { x: 0, y: 6 }, { x: 50, y: 6 }]), "M 0 0 L 0 3 L 3 6 L 50 6");
  assert.equal(chamferPath([{ x: 0, y: 0 }, { x: 0, y: 50 }, { x: 0, y: 100 }]), "M 0 0 L 0 100");
});

test("cards side by side: a bridge over both pins", () => {
  const a = box(-4, 200);
  const b = box(296, 200);
  assert.equal(route(a, b), "M 100 200 L 100 172 L 108 164 L 392 164 L 400 172 L 400 200");
  // The same trace whichever card comes first.
  assert.equal(route(b, a), route(a, b));
});

test("longer bridges go higher; no bridge leaves the board", () => {
  const a = box(0, 300);
  assert.ok(bridgeY(route(a, box(800, 300))) < bridgeY(route(a, box(200, 300))));
  assert.ok(bridgeY(route(a, box(300, 260))) < 260);
  assert.equal(bridgeY(route(box(0, 10), box(300, 10))), 6);
});

test("a card well below another: out of the upper card's lower edge, across halfway", () => {
  const upper = { x: 168, top: 56, bottom: 140 };
  const lower = { x: 400, top: 300, bottom: 380 };
  assert.equal(route(upper, lower), "M 168 138 L 168 212 L 176 220 L 392 220 L 400 228 L 400 300");
  assert.equal(route(lower, upper), route(upper, lower));
  // Right below: a straight line.
  assert.equal(route({ x: 50, top: 0, bottom: 80 }, { x: 50, top: 200, bottom: 280 }), "M 50 78 L 50 200");
});

test("traces go round other cards", () => {
  const upper = box(64, 56, 84);
  const lower = box(456, 400);
  // A card halfway between them: the trace runs across higher up.
  const inTheWay = { left: 300, top: 240, right: 508, bottom: 300 };
  const d = route(upper, lower, [upper, lower, inTheWay]);
  assert.equal(d, chamferPath([{ x: 168, y: 138 }, { x: 168, y: 204 }, { x: 560, y: 204 }, { x: 560, y: 400 }]));
  // Side by side with a card in the way of the bridge: a higher bridge clears it.
  const blocked = route(box(0, 300), box(600, 300), [box(0, 300), box(600, 300), { left: 250, top: 230, right: 458, bottom: 290 }]);
  assert.ok(bridgeY(blocked) < 230);
});

test("traces don't run on top of each other", () => {
  const upper = { x: 168, top: 56, bottom: 140 };
  const lower = { x: 400, top: 300, bottom: 380 };
  const first = routeBetween({ x: 440, top: 96, bottom: 140 }, { x: 200, top: 300, bottom: 380 });
  // Alone, this trace would run across halfway (220) - right on top of the first one.
  assert.equal(route(upper, lower), "M 168 138 L 168 212 L 176 220 L 392 220 L 400 228 L 400 300");
  const second = routeBetween(upper, lower, [], segmentsOf(first));
  assert.notEqual(second[1].y, 220);
  // Traces into the same pin share their last stretch, and that is fine.
  const third = routeBetween({ x: 700, top: 96, bottom: 140 }, lower, [], segmentsOf(second));
  assert.equal(third[1].y, 220);
});

test("zoom stays between 30 % and 150 %; odd values mean 100 %", () => {
  assert.equal(clampZoom(0.1), 0.3);
  assert.equal(clampZoom(4), 1.5);
  assert.equal(clampZoom("0.8"), 0.8);
  assert.equal(clampZoom(null), 1);
  assert.equal(clampZoom("nonsense"), 1);
  assert.equal(clampZoom(-2), 1);
});

test("zoom buttons go step by step, also from a wheel zoom in between", () => {
  assert.equal(zoomStep(1, 1), 1.25);
  assert.equal(zoomStep(1, -1), 0.8);
  assert.equal(zoomStep(0.9, 1), 1);
  assert.equal(zoomStep(0.9, -1), 0.8);
  assert.equal(zoomStep(1.5, 1), 1.5);
  assert.equal(zoomStep(0.3, -1), 0.3);
  assert.ok(ZOOM_STEPS.includes(1));
  assert.equal(canZoom(1.5, 1), false);
  assert.equal(canZoom(1.5, -1), true);
  assert.equal(canZoom(0.3, -1), false);
});

test("the mouse wheel zooms smoothly, a notch at a time", () => {
  assert.ok(Math.abs(wheelZoom(1, -100) - 1.15) < 1e-9); // up: in
  assert.ok(Math.abs(wheelZoom(1, 100) - 1 / 1.15) < 1e-9); // down: out
  assert.equal(wheelZoom(1, 1000), wheelZoom(1, 100)); // a fast spin counts as one notch
  assert.ok(wheelZoom(1, 2) < 1); // a touchpad's small steps still move
  assert.equal(wheelZoom(0.3, 100), 0.3);
  assert.equal(wheelZoom(1, 0), 1);
});

test("the zoomed board's size and label", () => {
  assert.deepEqual(zoomBox(0.5, { width: 2400, height: 1600 }), { scale: 0.5, width: 1200, height: 800, label: "50%" });
  assert.equal(zoomLabel(0.8696), "87%");
  assert.equal(zoomBox("x").scale, 1);
});
