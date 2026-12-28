/**
 * What one quest sets off in others, end to end: the real hooks (conclusions, waiting, chronicle,
 * next quests) against a tiny stand-in for Foundry's documents (stand-in.mjs).
 */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { blankClue, blankConclusion, blankNext } from "../scripts/logic.mjs";
import { waitRef } from "../scripts/waiting-logic.mjs";
import { clearQuests, quest, settled } from "./stand-in.mjs";

const { toggleConclusion, sourceOf } = await import("../scripts/conclusions.mjs");

const kinds = page => page.system.log.map(entry => entry.kind);
const conclusion = (id, extra = {}) => ({ ...blankConclusion(id), text: `Conclusion ${id}`, ...extra });
const from = (id, under, source, other = "") => ({ ...blankClue(id, under), source, quest: other });
const objective = (id, extra = {}) => ({ id, text: id, revealed: true, done: false, optional: false, sub: false, after: [], ...extra });

beforeEach(clearQuests);

test("a conclusion figured out: logged, and found as a clue here and in another quest - and all back again", async () => {
  const a = quest("A", { conclusions: [conclusion("a1"), conclusion("a2")], clues: [from("own", "a2", "a1")] });
  const b = quest("B", { conclusions: [conclusion("b1")], clues: [from("far", "b1", "a1", "A")] });
  await toggleConclusion(a, "a1");
  await settled();
  assert.deepEqual(kinds(a), ["conclusion"], "one entry, not a second one for the clue");
  assert.deepEqual([a.system.clues[0].found, a.system.clues[0].text], [true, "Conclusion a1"]);
  assert.deepEqual([b.system.clues[0].found, b.system.clues[0].text], [true, "Conclusion a1"]);
  assert.deepEqual(kinds(b), ["clue"]);

  await toggleConclusion(a, "a1");
  await settled();
  assert.deepEqual([kinds(a), kinds(b)], [[], []]);
  assert.deepEqual([a.system.clues[0].found, a.system.clues[0].text, b.system.clues[0].found, b.system.clues[0].text], [false, "", false, ""]);
});

test("a conclusion of a hidden quest is no clue yet; linked when it is known already, it is found at once", async () => {
  const a = quest("A", { status: "hidden", conclusions: [conclusion("a1", { revealed: true })] });
  const b = quest("B", { conclusions: [conclusion("b1")] });
  await b.update({ "system.clues": [from("far", "b1", "a1", "A")] });
  assert.equal(b.system.clues[0].found, false);
  await a.update({ "system.status": "active" });
  await settled();
  assert.equal(b.system.clues[0].found, true);
  const c = quest("C", { conclusions: [conclusion("c1")] });
  await c.update({ "system.clues": [from("far", "c1", "a1", "A")] });
  assert.equal(c.system.clues[0].found, true);
  assert.deepEqual(kinds(c), ["clue"]);
});

test("a source that is gone: the clue stays, the GM is told", async () => {
  const b = quest("B", { conclusions: [conclusion("b1")], clues: [{ ...from("far", "b1", "x", "Gone"), found: true, text: "Known" }] });
  await b.update({ "system.conclusions": [conclusion("b1", { text: "New words" })] });
  assert.deepEqual([b.system.clues[0].found, b.system.clues[0].text], [true, "Known"]);
  assert.equal((await sourceOf(b, b.system.clues[0])).missing, true);
});

test("an objective waits for a quest: revealed when it ends, taken back with its entry when it is reopened", async () => {
  const a = quest("A");
  const b = quest("B", { objectives: [objective("o1", { revealed: false, after: [waitRef("quest", "completed", "A")] })] });
  await a.update({ "system.status": "completed" });
  await settled();
  assert.equal(b.system.objectives[0].revealed, true);
  assert.deepEqual(kinds(b), ["objective-revealed"]);
  await b.update({ "system.objectives": [{ ...b.system.objectives[0], done: true }] });
  await a.update({ "system.status": "active" });
  await settled();
  assert.deepEqual([b.system.objectives[0].revealed, b.system.objectives[0].done], [false, false]);
  assert.deepEqual(kinds(b), []);
  await a.update({ "system.status": "failed" });
  await settled();
  assert.equal(b.system.objectives[0].revealed, false, "failed is not completed");
});

test("the next quest with an objective that waits for the same quest: both come, both go", async () => {
  const a = quest("A", { next: [{ ...blankNext("n1"), quest: "B", when: "completed" }] });
  const b = quest("B", { status: "hidden", objectives: [objective("o1", { revealed: false, after: [waitRef("quest", "completed", "A")] })] });
  await a.update({ "system.status": "completed" });
  await settled();
  assert.equal(b.system.status, "active");
  assert.equal(b.system.objectives[0].revealed, true);
  assert.deepEqual(kinds(b), ["revealed", "objective-revealed"]);
  await a.update({ "system.status": "active" });
  await settled();
  assert.equal(b.system.status, "hidden", "nothing has happened in it but what this quest set off");
  assert.equal(b.system.objectives[0].revealed, false);
  assert.deepEqual(kinds(b), []);
});
