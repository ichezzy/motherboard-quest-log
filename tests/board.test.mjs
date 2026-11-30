import { test } from "node:test";
import assert from "node:assert/strict";
import { tiltFor, stringPath } from "../scripts/board.mjs";

test("board: every card gets the same small tilt every time", () => {
  for (const id of ["a", "k1", "E163S65WZViEwrGy", ""]) {
    const tilt = tiltFor(id);
    assert.equal(tilt, tiltFor(id));
    assert.ok(tilt >= -2 && tilt <= 2, `${id}: ${tilt}`);
    assert.equal(tilt * 2, Math.round(tilt * 2), "half degrees");
  }
  const tilts = new Set(["k1", "k2", "k3", "k4", "k5", "k6"].map(tiltFor));
  assert.ok(tilts.size > 1, "not all cards look the same");
});

test("board: a string sags between its ends", () => {
  assert.equal(stringPath({ x: 0, y: 0 }, { x: 100, y: 0 }), "M 0 0 Q 50 14 100 0");
  const d = stringPath({ x: 10.04, y: 5 }, { x: 10.04, y: 105 });
  assert.match(d, /^M 10 5 Q 10 69 10 105$/);
});
