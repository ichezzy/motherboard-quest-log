/** What clues wait for: the rules (waiting-logic.mjs), and end to end from quest to quest (stand-in.mjs). */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { blankClue, blankConclusion, blankNext, questRef } from "../scripts/logic.mjs";
import { waitRef, parseWait, waitsOn, addWait, removeWait, isMet, wakeClues } from "../scripts/waiting-logic.mjs";
import { clearQuests, quest, settled } from "./stand-in.mjs";

const { waitLabels, waitChoices } = await import("../scripts/waiting.mjs");
const { toggleConclusion } = await import("../scripts/conclusions.mjs");

const objective = (id, extra = {}) => ({ id, text: id, revealed: true, done: false, optional: false, sub: false, after: [], ...extra });
const clue = (id, after = [], extra = {}) => ({ ...blankClue(id, "c"), text: id, after, ...extra });
const conclusion = (id, extra = {}) => ({ ...blankConclusion(id), text: `Conclusion ${id}`, ...extra });
const state = (extra = {}) => ({ status: "active", objectives: [], conclusions: [conclusion("c")], clues: [], ...extra });

const kinds = page => page.system.log.map(entry => entry.kind);
const found = page => page.system.clues.filter(c => c.found).map(c => c.id);
const set = async (page, list, id, patch) => {
  await page.update({ [`system.${list}`]: structuredClone(page.system[list]).map(e => (e.id === id ? { ...e, ...patch } : e)) });
  await settled();
};

beforeEach(clearQuests);

test("what something waits for: written, read back, added and removed", () => {
  assert.deepEqual(parseWait(waitRef("objective", "o1")), { kind: "objective", id: "o1", quest: "" });
  assert.deepEqual(parseWait(waitRef("clue", "k", "JournalEntry.a.JournalEntryPage.b")), { kind: "clue", id: "k", quest: "JournalEntry.a.JournalEntryPage.b" });
  assert.deepEqual(parseWait(questRef("Q", "failed")), { kind: "quest", id: "failed", quest: "Q" }, "the same as for objectives");
  for (const bad of ["o1", "", undefined, "quest:later:Q", "reward:x:"]) assert.equal(parseWait(bad), null);
  let list = [clue("k1"), clue("k2")];
  list = addWait(list, "k1", waitRef("objective", "o1"));
  list = addWait(list, "k1", waitRef("objective", "o1"));
  list = addWait(list, "k1", questRef("Q", "failed"));
  list = addWait(list, "k1", questRef("Q", "completed"));
  assert.deepEqual(list[0].after, ["objective:o1:", "quest:completed:Q"], "once each, and one end per quest");
  assert.deepEqual(list[1].after, []);
  assert.ok(waitsOn(list[0], "Q") && waitsOn(list[0], "") && !waitsOn(list[1], "Q"));
  assert.deepEqual(removeWait(list, "k1", "objective:o1:")[0].after, ["quest:completed:Q"]);
});

test("has it happened: as the players see it", () => {
  const s = state({ objectives: [objective("a", { done: true }), objective("b", { done: true, revealed: false })],
    clues: [clue("k", [], { found: true })], conclusions: [conclusion("c", { revealed: true }), conclusion("d")] });
  const met = (kind, id, q = "", of = s) => isMet({ kind, id, quest: q }, of);
  assert.deepEqual([met("objective", "a"), met("objective", "b"), met("clue", "k"), met("conclusion", "c"), met("conclusion", "d")], [true, false, true, true, false]);
  assert.deepEqual([met("quest", "completed"), met("quest", "any", "", { ...s, status: "abandoned" })], [false, true]);
  assert.equal(met("objective", "gone"), undefined);
  assert.equal(met("objective", "a", "Q", null), undefined);
  assert.equal(met("objective", "a", "Q", { ...s, status: "hidden" }), false, "nobody has seen it in a hidden quest");
  assert.equal(met("objective", "a", "", { ...s, status: "hidden" }), true, "the own quest doesn't matter");
});

test("clues that wait: all of it has to happen; one sets off the next; a circle just stays shut", () => {
  const clues = [clue("k3", [waitRef("clue", "k2")]), clue("k1", [waitRef("objective", "a")]), clue("k2", [waitRef("clue", "k1"), waitRef("objective", "b")])];
  const was = state({ objectives: [objective("a"), objective("b")], clues });
  const one = state({ objectives: [objective("a", { done: true }), objective("b")], clues });
  const first = wakeClues({ was, is: one });
  assert.deepEqual(first.map(c => c.found), [false, true, false]);
  const two = state({ objectives: [objective("a", { done: true }), objective("b", { done: true })], clues: first });
  const all = wakeClues({ was: { ...one, clues: first }, is: two });
  assert.deepEqual(all.map(c => c.found), [true, true, true]);
  const back = wakeClues({ was: { ...two, clues: all }, is: { ...two, objectives: [objective("a"), objective("b", { done: true })] } });
  assert.deepEqual(back.map(c => c.found), [false, false, false]);
  const circle = [clue("x", [waitRef("clue", "y")]), clue("y", [waitRef("clue", "x")])];
  assert.equal(wakeClues({ was: state({ clues: circle }), is: state({ clues: circle }) }), null);
});

test("clues that wait: changing what one waits for neither gives it away nor takes it back", () => {
  const done = { objectives: [objective("a", { done: true })] };
  assert.equal(wakeClues({ was: state(done), is: state({ ...done, clues: [clue("k", [waitRef("objective", "a")])] }) }), null);
  const open = { objectives: [objective("a")] };
  assert.equal(wakeClues({ was: state(open), is: state({ ...open, clues: [clue("k", [waitRef("objective", "a")], { found: true })] }) }), null);
  assert.equal(wakeClues({ was: state(open), is: state({ clues: [clue("k", [waitRef("objective", "a")])] }) }), null, "deleted: counts for nothing");
  const given = [clue("k", [waitRef("objective", "a"), waitRef("objective", "b")], { found: true, auto: true })];
  const more = { objectives: [objective("a", { done: true }), objective("b")], clues: given };
  assert.equal(wakeClues({ was: state(more), is: state(more) }), null, "one more thing picked later");
});

test("an objective ticked off hands out the clue in the same save: logged, and gone again when unticked", async () => {
  const a = quest("A", state({ objectives: [objective("o1")], clues: [clue("k1", [waitRef("objective", "o1")]), clue("k2")] }));
  await set(a, "objectives", "o1", { done: true });
  assert.deepEqual([found(a), kinds(a)], [["k1"], ["objective-done", "clue"]]);
  await set(a, "objectives", "o1", { done: false });
  assert.deepEqual([found(a), kinds(a)], [[], []]);
  await set(a, "clues", "k1", { found: true });
  await set(a, "objectives", "o1", { done: true });
  await set(a, "objectives", "o1", { done: false });
  assert.deepEqual(found(a), ["k1"], "ticked by hand: stays");
  await set(a, "clues", "k1", { found: false });
  await set(a, "objectives", "o1", { done: true });
  await set(a, "clues", "k1", { found: false });
  assert.deepEqual([found(a), a.system.clues[0].auto], [[], false], "given by itself, unticked by hand");
  await set(a, "clues", "k1", { found: true });
  await set(a, "objectives", "o1", { done: false });
  assert.deepEqual(found(a), ["k1"]);
});

test("from quest to quest: objective → clue → clue elsewhere → clue in a third quest, and all of it back", async () => {
  const a = quest("A", state({ objectives: [objective("o1")], clues: [clue("k1", [waitRef("objective", "o1")])] }));
  const b = quest("B", state({ clues: [clue("k1", [waitRef("clue", "k1", "A")])] }));
  const c = quest("C", state({ clues: [clue("k1", [waitRef("clue", "k1", "B"), waitRef("objective", "o1", "A")])] }));
  await set(a, "objectives", "o1", { done: true });
  assert.deepEqual([a, b, c].map(found), [["k1"], ["k1"], ["k1"]]);
  assert.deepEqual([kinds(b), kinds(c)], [["clue"], ["clue"]], "once each");
  await set(a, "objectives", "o1", { done: false });
  assert.deepEqual([a, b, c].map(found), [[], [], []]);
  assert.deepEqual([a, b, c].map(kinds), [[], [], []]);
});

test("ticked and unticked right after: the clue elsewhere ends up right", async () => {
  const a = quest("A", state({ objectives: [objective("o1")] }));
  const b = quest("B", state({ clues: [clue("k1", [waitRef("objective", "o1", "A")])] }));
  const tick = done => a.update({ "system.objectives": [objective("o1", { done })] });
  await tick(true);
  await tick(false); // the clue is still on its way
  await settled();
  assert.deepEqual([found(b), kinds(b)], [[], []]);
  await tick(true);
  await tick(false);
  await tick(true);
  await settled();
  assert.deepEqual([found(b), kinds(b)], [["k1"], ["clue"]]);
});

test("a clue waits for a conclusion, and for the end of its own quest", async () => {
  const a = quest("A", state({ conclusions: [conclusion("c")], clues: [clue("k1", [waitRef("conclusion", "c")]), clue("k2", [waitRef("quest", "completed")])] }));
  const b = quest("B", state({ clues: [clue("k1", [waitRef("conclusion", "c", "A")])] }));
  await toggleConclusion(a, "c");
  await settled();
  assert.deepEqual([found(a), found(b)], [["k1"], ["k1"]]);
  await toggleConclusion(a, "c");
  await settled();
  assert.deepEqual([found(a), found(b)], [[], []]);
  await a.update({ "system.status": "failed" });
  assert.deepEqual(found(a), []);
  await a.update({ "system.status": "completed" });
  assert.deepEqual(found(a), ["k2"]);
});

test("a hidden quest: nothing in it counts elsewhere until it is revealed", async () => {
  const a = quest("A", state({ status: "hidden", objectives: [objective("o1", { done: true })] }));
  const b = quest("B", state({ clues: [clue("k1", [waitRef("objective", "o1", "A")])] }));
  await a.update({ "system.status": "active" });
  await settled();
  assert.deepEqual(found(b), ["k1"]);
  await a.update({ "system.status": "hidden" });
  await settled();
  assert.deepEqual(found(b), []);
});

test("the next quest with a clue that waits for the same quest: both come, both go", async () => {
  const a = quest("A", state({ next: [{ ...blankNext("n1"), quest: "B", when: "completed" }] }));
  const b = quest("B", state({ status: "hidden", clues: [clue("k1", [questRef("A", "completed")])] }));
  await a.update({ "system.status": "completed" });
  await settled();
  assert.deepEqual([b.system.status, found(b), kinds(b)], ["active", ["k1"], ["revealed", "clue"]]);
  await a.update({ "system.status": "active" });
  await settled();
  assert.deepEqual([b.system.status, found(b), kinds(b)], ["hidden", [], []]);
});

test("in words and as a menu: gone things are left out, a conclusion as a clue is listed once", async () => {
  const a = quest("A", state({ objectives: [objective("o1", { done: true })], clues: [clue("k1"), clue("k2", [], { text: "", source: "c" })] }));
  quest("B", state({ objectives: [objective("o9")], conclusions: [conclusion("c"), conclusion("blank", { text: "" })] }));
  const refs = [waitRef("objective", "o1"), waitRef("objective", "gone"), waitRef("conclusion", "c", "B"), questRef("Gone", "any"), questRef("B", "any")];
  const labels = await waitLabels(a, refs);
  assert.deepEqual(labels.map(l => [l.ref, l.met]), [[refs[0], true], [refs[2], false], [refs[4], false]]);
  const values = async (uuid) => (await waitChoices(a, uuid)).map(group => group.options.map(o => o.value));
  assert.deepEqual(await values(""), [["objective:o1:"], ["clue:k1:"], ["conclusion:c:"], ["quest:completed:", "quest:failed:", "quest:any:"]]);
  assert.deepEqual(await values("B"), [["quest:completed:B", "quest:failed:B", "quest:any:B"], ["objective:o9:B"], ["conclusion:c:B"]]);
  assert.deepEqual(await waitChoices(a, "Gone"), []);
});
