import { test } from "node:test";
import assert from "node:assert/strict";
import { tracePath, freeLane } from "../scripts/board.mjs";

test("board: a circuit trace runs down, along the bus and down with 45 degree corners", () => {
  assert.equal(
    tracePath({ x: 100, y: 0 }, { x: 40, y: 60 }, 30),
    "M 100 0 L 100 22 L 92 30 L 48 30 L 40 38 L 40 60"
  );
  assert.equal(tracePath({ x: 50, y: 0 }, { x: 50, y: 60 }, 30), "M 50 0 L 50 30 L 50 30 L 50 60", "straight down");
  assert.match(tracePath({ x: 0, y: 0 }, { x: 4, y: 60 }, 30), /^M 0 0 L 0 28 L 2 30 L 2 30 L 4 32 L 4 60$/, "small corners when close");
});

test("board: a trace to a lower row runs down between the cards above", () => {
  const above = [{ left: 20, right: 120 }, { left: 138, right: 238 }, { left: 256, right: 356 }];
  assert.equal(freeLane(129, above, 376), 129, "free already");
  assert.equal(freeLane(180, above, 376), 129, "the nearer gap");
  assert.equal(freeLane(200, above, 376), 247);
  assert.equal(freeLane(30, above, 376), 11, "beside the first card");
  assert.equal(freeLane(50, [{ left: 0, right: 100 }], 100), 50, "no way round: straight down");
});
