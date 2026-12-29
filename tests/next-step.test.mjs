import { test } from "node:test";
import assert from "node:assert/strict";
import { nextStep, todoList, progressBoxes } from "../scripts/next-step.mjs";

const at = (done, total) => ({ done, total });
const active = (progress, seen = progress, extra = {}) => nextStep({ status: "active", progress, seen, ...extra });

test("a hidden quest is revealed next", () => {
  assert.deepEqual(nextStep({ status: "hidden", progress: at(0, 2), seen: at(0, 0) }), { action: "reveal", text: "Reveal" });
});

test("an active quest is completed once every required objective is done", () => {
  assert.equal(active(at(3, 3)).action, "complete");
  assert.deepEqual(active(at(1, 3), at(1, 3)), { action: null, text: "OpenMany", n: 2 });
  assert.deepEqual(active(at(2, 3), at(1, 2)), { action: null, text: "OpenOne", n: 1 });
});

test("objectives only the GM sees hold the quest open, and the bar says so", () => {
  assert.deepEqual(active(at(2, 3), at(2, 2)), { action: null, text: "HiddenOne", n: 1 });
  assert.deepEqual(active(at(2, 4), at(2, 2)), { action: null, text: "HiddenMany", n: 2 });
  assert.equal(active(at(0, 1), at(0, 0)).text, "OpenOne");
});

test("without objectives nothing says that the quest is done", () => {
  assert.deepEqual(active(at(0, 0)), { action: null, text: "NoObjectives" });
});

test("rewards are handed out after a completed quest, once", () => {
  const closed = (status, extra) => nextStep({ status, progress: at(1, 1), seen: at(1, 1), ...extra });
  assert.equal(closed("completed", { rewards: true }).action, "hand-out");
  assert.deepEqual(closed("completed", { rewards: true, handedOut: true }), { action: null, text: "Settled" });
  assert.deepEqual(closed("completed", {}), { action: null, text: "Settled" });
  assert.deepEqual(closed("failed", { rewards: true }), { action: null, text: "RewardsKept" });
});

test("the to-do list: open first, done below, sub-objectives stay with theirs", () => {
  const list = [
    { id: "a", done: true }, { id: "b" }, { id: "b1", sub: true, done: true }, { id: "b2", sub: true },
    { id: "c", done: true }, { id: "c1", sub: true, done: true }, { id: "d" }
  ];
  const { open, done } = todoList(list);
  assert.deepEqual(open.map(o => o.id), ["b", "b1", "b2", "d"]);
  assert.deepEqual(done.map(o => o.id), ["a", "c", "c1"]);
  assert.deepEqual(todoList([]), { open: [], done: [] });
});

test("progress as boxes, unless there are too many", () => {
  assert.deepEqual(progressBoxes(at(1, 3)), [true, false, false]);
  assert.deepEqual(progressBoxes(at(0, 0)), []);
  assert.deepEqual(progressBoxes(at(4, 12)), []);
});
