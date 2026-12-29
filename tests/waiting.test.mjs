/** What objectives and clues wait for: the rules (waiting-logic.mjs), and end to end from quest to quest (stand-in.mjs). */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { blankClue, blankConclusion, blankNext, seenObjectives } from "../scripts/logic.mjs";
import { waitRef, parseWait, waitsOn, addWait, removeWait, isMet, settle } from "../scripts/waiting-logic.mjs";
import { clearQuests, quest, settled } from "./stand-in.mjs";

const { waitLabels, waitChoices } = await import("../scripts/waiting.mjs");
const { toggleConclusion } = await import("../scripts/conclusions.mjs");
const { toggle } = await import("../scripts/quest-view.mjs");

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

/** The clues after an update, with everything that follows from it; null if nothing does. */
const wakeClues = own => settle(own)?.clues ?? null;

beforeEach(clearQuests);

test("what something waits for: written, read back, added and removed", () => {
  assert.deepEqual(parseWait(waitRef("objective", "o1")), { kind: "objective", id: "o1", quest: "" });
  assert.deepEqual(parseWait(waitRef("clue", "k", "JournalEntry.a.JournalEntryPage.b")), { kind: "clue", id: "k", quest: "JournalEntry.a.JournalEntryPage.b" });
  assert.deepEqual(parseWait(waitRef("quest", "failed", "Q")), { kind: "quest", id: "failed", quest: "Q" });
  assert.deepEqual(parseWait("o1"), { kind: "objective", id: "o1", quest: "" }, "as objectives stored it before 0.13");
  assert.deepEqual(addWait([objective("x", { after: ["o1"] })], "x", waitRef("objective", "o1"))[0].after, ["objective:o1:"], "the same thing, not twice");
  for (const bad of ["", "quest:later:Q", "reward:x:"]) assert.equal(parseWait(bad), null);
  let list = [clue("k1"), clue("k2")];
  list = addWait(list, "k1", waitRef("objective", "o1"));
  list = addWait(list, "k1", waitRef("objective", "o1"));
  list = addWait(list, "k1", waitRef("quest", "failed", "Q"));
  list = addWait(list, "k1", waitRef("quest", "completed", "Q"));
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

/* ---------- Objectives ---------- */

const flags = list => list.map(x => [x.revealed, x.done]);
const hiddenObjective = (id, after, extra = {}) => objective(id, { revealed: false, after, ...extra });
const none = { ...state(), objectives: [] };

test("an objective waits for a quest: revealed when it ends that way, hidden and unticked when it is reopened", () => {
  const b = (was, is) => uuid => (uuid === "B" ? { was: state({ status: was }), is: state({ status: is }) } : null);
  const end = waitRef("quest", "completed", "B");
  const list = [objective("o1", { after: [end] }), hiddenObjective("o2", [end]), hiddenObjective("o3", ["o2"])];
  const now = objectives => ({ was: state({ objectives }), is: state({ objectives }) });
  const on = settle(now(list), b("active", "completed")).objectives;
  assert.deepEqual(on.map(x => x.revealed), [true, true, false]);
  assert.equal(settle(now(list), b("active", "failed")), null, "failed is not completed");
  // o2 done, so o3 came along; then B is reopened: back to the start, the chain below with them
  const done = [on[0], { ...on[1], done: true }, { ...on[2], revealed: true }];
  const back = settle(now(done), b("completed", "active")).objectives;
  assert.deepEqual(flags(back), [[false, false], [false, false], [false, false]]);
  assert.equal(settle({ was: state({ objectives: done }), is: state({ objectives: back }) }, b("active", "active")), null, "saving it changes nothing more");
});

test("an objective waits for one above it and for something elsewhere: both; what is gone counts for nothing", () => {
  const step = (after, other) => settle(
    { was: state({ objectives: [objective("o1"), hiddenObjective("o2", after)] }), is: state({ objectives: [objective("o1", { done: true }), hiddenObjective("o2", after)] }) },
    uuid => (uuid === "B" && other ? { was: other, is: other } : null))?.objectives[1].revealed ?? false;
  const both = ["o1", waitRef("clue", "k1", "B")];
  assert.equal(step(both, state({ clues: [clue("k1", [], { found: true })] })), true);
  assert.equal(step(both, state({ clues: [clue("k1")] })), false);
  assert.equal(step(both, state({ status: "hidden", clues: [clue("k1", [], { found: true })] })), false, "nobody has seen that quest");
  assert.equal(step(both, state()), true, "the clue is gone");
  assert.equal(step(both, null), true, "the quest is gone");
  const lone = state({ objectives: [hiddenObjective("o1", [waitRef("clue", "k1", "B")])] });
  assert.equal(settle({ was: lone, is: lone }), null, "nothing left to wait for: stays with the GM");
});

test("objectives and clues set each other off, both ways, and go back together", () => {
  const start = state({
    objectives: [objective("o1"), hiddenObjective("o2", [waitRef("clue", "k1")]), hiddenObjective("o3", [waitRef("clue", "k2")])],
    clues: [clue("k2", [waitRef("objective", "o2")]), clue("k1", [waitRef("objective", "o1")])]
  });
  const tick = (from, id, done) => {
    const is = { ...from, objectives: from.objectives.map(x => (x.id === id ? { ...x, done } : x)) };
    return { ...is, ...settle({ was: from, is }) };
  };
  const one = tick(start, "o1", true);
  assert.deepEqual([flags(one.objectives), one.clues.map(c => c.found)], [[[true, true], [true, false], [false, false]], [false, true]]);
  const two = tick(one, "o2", true);
  assert.deepEqual([flags(two.objectives), two.clues.map(c => c.found)], [[[true, true], [true, true], [true, false]], [true, true]]);
  const back = tick(two, "o1", false);
  assert.deepEqual([flags(back.objectives), back.clues.map(c => c.found)], [[[true, false], [false, false], [false, false]], [false, false]]);
  const circle = state({ objectives: [hiddenObjective("o1", [waitRef("clue", "k1")])], clues: [clue("k1", [waitRef("objective", "o1")])] });
  assert.equal(settle({ was: none, is: circle }), null, "a circle just stays shut");
});

test("sub-objectives: the main objective done by its own finds a clue, and that reveals the next one", async () => {
  const a = quest("A", state({
    objectives: [objective("m"), objective("s", { sub: true }), hiddenObjective("n", [waitRef("clue", "k1")])],
    clues: [clue("k1", [waitRef("objective", "m")])]
  }));
  await set(a, "objectives", "s", { done: true });
  assert.deepEqual(flags(a.system.objectives), [[true, true], [true, true], [true, false]]);
  assert.deepEqual([found(a), kinds(a)], [["k1"], ["objective-done", "objective-done", "objective-revealed", "clue"]]);
  await set(a, "objectives", "s", { done: false });
  assert.deepEqual([flags(a.system.objectives), found(a), kinds(a)], [[[true, false], [true, false], [false, false]], [], []]);
});

test("an objective waits for a conclusion, here and in another quest - by the eye, in one save here", async () => {
  const a = quest("A", state({ objectives: [hiddenObjective("o1", [waitRef("conclusion", "c")])] }));
  const b = quest("B", state({ objectives: [hiddenObjective("o1", [waitRef("conclusion", "c", "A"), waitRef("clue", "k1")]) ], clues: [clue("k1")] }));
  await toggleConclusion(a, "c");
  await settled();
  assert.deepEqual([flags(a.system.objectives), flags(b.system.objectives)], [[[true, false]], [[false, false]]]);
  assert.deepEqual(kinds(a), ["objective-revealed", "conclusion"]);
  await set(b, "clues", "k1", { found: true });
  assert.deepEqual(flags(b.system.objectives), [[true, false]]);
  await set(b, "objectives", "o1", { done: true });
  await toggleConclusion(a, "c");
  await settled();
  assert.deepEqual([flags(a.system.objectives), flags(b.system.objectives)], [[[false, false]], [[false, false]]]);
  assert.deepEqual([kinds(a), kinds(b)], [[], ["clue"]]);
});

test("through three quests: objective → objective elsewhere → its clue → objective in a third", async () => {
  const a = quest("A", state({ objectives: [objective("o1")] }));
  const b = quest("B", state({ objectives: [hiddenObjective("o1", [waitRef("objective", "o1", "A")])], clues: [clue("k1", [waitRef("objective", "o1")])] }));
  const c = quest("C", state({ objectives: [hiddenObjective("o1", [waitRef("clue", "k1", "B")])] }));
  await set(a, "objectives", "o1", { done: true });
  assert.deepEqual([flags(b.system.objectives), flags(c.system.objectives)], [[[true, false]], [[false, false]]]);
  await set(b, "objectives", "o1", { done: true });
  assert.deepEqual([found(b), flags(c.system.objectives)], [["k1"], [[true, false]]]);
  await set(a, "objectives", "o1", { done: false });
  assert.deepEqual([flags(b.system.objectives), found(b), flags(c.system.objectives)], [[[false, false]], [], [[false, false]]]);
  assert.deepEqual([a, b, c].map(kinds), [[], [], []]);
});

/* ---------- Clues, from quest to quest ---------- */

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
  assert.deepEqual([found(a), kinds(a)], [[], []], "ticked again once its time had come: goes with the chain");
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
  const b = quest("B", state({ status: "hidden", clues: [clue("k1", [waitRef("quest", "completed", "A")])] }));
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
  const refs = [waitRef("objective", "o1"), waitRef("objective", "gone"), waitRef("conclusion", "c", "B"), waitRef("quest", "any", "Gone"), waitRef("quest", "any", "B")];
  const labels = await waitLabels(a, refs);
  assert.deepEqual(labels.map(l => [l.ref, l.met]), [[refs[0], true], [refs[2], false], [refs[4], false]]);
  const values = async (uuid) => (await waitChoices(a, uuid)).map(group => group.options.map(o => o.value));
  assert.deepEqual(await values(""), [["objective:o1:"], ["clue:k1:"], ["conclusion:c:"], ["quest:completed:", "quest:failed:", "quest:any:"]]);
  assert.deepEqual(await values("B"), [["quest:completed:B", "quest:failed:B", "quest:any:B"], ["objective:o9:B"], ["conclusion:c:B"]]);
  assert.deepEqual(await waitChoices(a, "Gone"), []);
});

/* ---------- Taking back, all the way ---------- */

test("deleted is taken back: what it set off goes, here and in other quests - or stays, if it is only tidied away", async () => {
  const build = () => [
    quest("A", state({ objectives: [objective("o1"), hiddenObjective("o2", ["clue:k1:"])], clues: [clue("k1")] })),
    quest("B", state({ objectives: [hiddenObjective("o1", ["clue:k1:A"])], clues: [clue("k1", ["objective:o1:"])] }))
  ];
  const run = async options => {
    clearQuests();
    const [a, b] = build();
    await set(a, "clues", "k1", { found: true });
    await set(b, "objectives", "o1", { done: true });
    assert.deepEqual([flags(a.system.objectives), flags(b.system.objectives), found(b)], [[[true, false], [true, false]], [[true, true]], ["k1"]]);
    await a.update({ system: { clues: [] } }, options);
    await settled();
    return [a, b];
  };
  const [a, b] = await run({});
  assert.deepEqual([flags(a.system.objectives), flags(b.system.objectives), found(b)], [[[true, false], [false, false]], [[false, false]], []]);
  assert.deepEqual([kinds(a), kinds(b)], [[], []]);
  const [c, d] = await run({ mqlKeep: true });
  assert.deepEqual([flags(c.system.objectives), flags(d.system.objectives), found(d)], [[[true, false], [true, false]], [[true, true]], ["k1"]]);
  assert.deepEqual([kinds(c), kinds(d)], [["objective-revealed", "clue"], ["objective-revealed", "objective-done", "clue"]]);
});

test("a conclusion deleted: the clue it is elsewhere goes, too", async () => {
  const a = quest("A", state());
  const b = quest("B", state({ clues: [clue("x", [], { source: "c", quest: "A" })], objectives: [hiddenObjective("o1", ["conclusion:c:A"])] }));
  await toggleConclusion(a, "c");
  await settled();
  assert.deepEqual([found(b), flags(b.system.objectives)], [["x"], [[true, false]]]);
  await a.update({ system: { conclusions: [] } });
  await settled();
  assert.deepEqual([found(b), b.system.clues[0].text, flags(b.system.objectives), kinds(b)], [[], "", [[false, false]], []]);
});

test("a chain that runs through several quests and comes together again goes back completely", async () => {
  const a = quest("A", state({ objectives: [objective("o1")] }));
  const b = quest("B", state({ clues: [clue("k1", ["objective:o1:A"])] }));
  const c = quest("C", state({ objectives: [hiddenObjective("o1", ["objective:o1:A", "clue:k1:B"])] }));
  await set(a, "objectives", "o1", { done: true });
  assert.deepEqual(flags(c.system.objectives), [[true, false]]);
  await set(a, "objectives", "o1", { done: false });
  assert.deepEqual([found(b), flags(c.system.objectives), kinds(c)], [[], [[false, false]], []]);
});

test("linked afterwards, or opened once its time had come: it belongs to the chain", async () => {
  const a = quest("A", state({ objectives: [objective("o1", { done: true })], clues: [clue("k1", [], { found: true }), clue("k2", ["objective:o1:"]), clue("k3", ["objective:o1:"], { found: true })] }));
  await set(a, "clues", "k1", { after: ["objective:o1:"] });
  await set(a, "clues", "k2", { found: true });
  await set(a, "objectives", "o1", { done: false });
  assert.deepEqual(found(a), ["k3"], "found before, and not touched since: the GM's");
});

test("ticked by hand before its time: stays", async () => {
  const a = quest("A", state({ objectives: [objective("o1")], clues: [clue("k1", ["objective:o1:"])] }));
  await set(a, "clues", "k1", { found: true });
  await set(a, "objectives", "o1", { done: true });
  await set(a, "objectives", "o1", { done: false });
  assert.deepEqual(found(a), ["k1"]);
});

test("the edit window's form doesn't know the mark: it stays", async () => {
  const a = quest("A", state({ objectives: [objective("o1"), hiddenObjective("o2", ["o1"])], clues: [clue("k1", ["objective:o1:"])] }));
  await set(a, "objectives", "o1", { done: true });
  await a.update({ system: { objectives: a.system.objectives.map(({ auto, ...rest }) => ({ ...rest, text: rest.text + "!", auto: false })), clues: a.system.clues.map(c => ({ ...c, text: "new", auto: false })) } });
  assert.deepEqual([a.system.objectives[1].auto, a.system.clues[0].auto], [true, true]);
  await set(a, "objectives", "o1", { done: false });
  assert.deepEqual([flags(a.system.objectives), found(a)], [[[true, false], [false, false]], []]);
});

test("sub-objectives prepared under a main one that waits: come with it - also the second time", async () => {
  const a = quest("A", state({ objectives: [objective("o1"), hiddenObjective("m", ["o1"]), objective("s", { sub: true }), hiddenObjective("t", ["o1"], { sub: true })] }));
  const seen = () => seenObjectives(a.system.objectives).map(x => [x.revealed, x.done]);
  assert.deepEqual(seen().slice(1), [[false, false], [false, false], [false, false]]);
  for (let round = 0; round < 2; round++) {
    await set(a, "objectives", "o1", { done: true });
    assert.deepEqual(seen().slice(1), [[true, false], [true, false], [true, false]]);
    await set(a, "objectives", "s", { done: true });
    await set(a, "objectives", "o1", { done: false });
    assert.deepEqual(seen().slice(1), [[false, false], [false, false], [false, false]]);
    assert.equal(a.system.objectives[2].done, false, "back to the start");
  }
  assert.deepEqual(kinds(a), []);
});

test("a sub-objective that comes by itself brings a plain hidden main one along, and takes it away again", async () => {
  const a = quest("A", state({ objectives: [objective("o1"), objective("m", { revealed: false }), hiddenObjective("s", ["o1"], { sub: true })] }));
  await set(a, "objectives", "o1", { done: true });
  assert.deepEqual(flags(a.system.objectives), [[true, true], [true, false], [true, false]]);
  await set(a, "objectives", "o1", { done: false });
  assert.deepEqual(flags(a.system.objectives), [[true, false], [false, false], [false, false]]);
});

test("a quest that came next goes back even if the chain had gone on into it", async () => {
  const a = quest("A", state({ next: [{ ...blankNext("n"), quest: "C" }] }));
  const b = quest("B", state({ clues: [clue("k1", ["quest:completed:A"])] }));
  const c = quest("C", state({ status: "hidden", objectives: [objective("o1")], clues: [clue("k1", ["clue:k1:B"])] }));
  await a.update({ "system.status": "completed" });
  await settled();
  assert.deepEqual([c.system.status, found(b), found(c)], ["active", ["k1"], ["k1"]]);
  await a.update({ "system.status": "active" });
  await settled();
  assert.deepEqual([c.system.status, found(b), found(c), kinds(c)], ["hidden", [], [], []]);
  // Something the group did in it: it stays, and the GM is told.
  await a.update({ "system.status": "completed" });
  await settled();
  await new Promise(resolve => setTimeout(resolve, 20));
  await set(c, "objectives", "o1", { done: true });
  const told = [];
  ui.notifications.info = html => told.push(html.replace(/<[^>]+>/g, "").trim());
  await a.update({ "system.status": "active" });
  await settled();
  assert.equal(c.system.status, "active");
  await new Promise(resolve => setTimeout(resolve, 300));
  assert.deepEqual(told, ["MQL.Wait.NextStays", "MQL.Wait.TakenBack"], "one notice for everything");
});

test("quick clicks: each waits for its turn, and nothing gets lost", async () => {
  const a = quest("A", state({ objectives: [objective("o1"), objective("o2"), hiddenObjective("o3", ["clue:k1:B"])], clues: [clue("k1"), clue("k2", ["objective:o1:"])] }));
  const b = quest("B", state({ clues: [clue("k1", ["objective:o1:A"])] }));
  toggle(a, "objectives", "o1", "done");
  toggle(a, "clues", "k1", "found");
  toggle(a, "objectives", "o2", "done");
  await settled();
  assert.deepEqual([flags(a.system.objectives), found(a), found(b)], [[[true, true], [true, true], [true, false]], ["k1", "k2"], ["k1"]]);
  assert.deepEqual(kinds(a).sort(), ["clue", "clue", "objective-done", "objective-done", "objective-revealed"]);
  for (const [list, id, key] of [["objectives", "o2", "done"], ["clues", "k1", "found"], ["objectives", "o1", "done"]]) toggle(a, list, id, key);
  await settled();
  assert.deepEqual([flags(a.system.objectives), found(a), found(b), kinds(a), kinds(b)], [[[true, false], [true, false], [false, false]], [], [], [], []]);
});

test("a main objective that came along goes with what brought it - unless the GM has done something with it since", async () => {
  // m is hidden, p prepared under it, h hidden; s comes by itself and brings m along (p shows up with it)
  const start = async () => {
    clearQuests();
    const a = quest("A", state({ objectives: [objective("o1"), objective("m", { revealed: false }), objective("p", { sub: true }), objective("h", { sub: true, revealed: false }), hiddenObjective("s", ["o1"], { sub: true })] }));
    await set(a, "objectives", "o1", { done: true });
    assert.deepEqual(shown(a), ["o1", "m", "p", "s"]);
    return a;
  };
  const shown = a => seenObjectives(a.system.objectives).filter(o => o.revealed).map(o => o.id);
  const a = await start();
  await set(a, "objectives", "o1", { done: false });
  assert.deepEqual([shown(a), kinds(a)], [["o1"], []]);
  const opened = await start();
  await set(opened, "objectives", "h", { revealed: true });
  await set(opened, "objectives", "o1", { done: false });
  assert.deepEqual(shown(opened), ["o1", "m", "p", "h"], "another one opened by hand");
  const hidden = await start();
  await set(hidden, "objectives", "s", { revealed: false });
  assert.deepEqual(shown(hidden), ["o1", "m", "p"], "s hidden by hand");
  await set(hidden, "objectives", "o1", { done: false });
  assert.deepEqual(shown(hidden), ["o1", "m", "p"]);
  const deleted = await start();
  await deleted.update({ "system.objectives": deleted.system.objectives.filter(o => o.id !== "s") });
  assert.deepEqual(shown(deleted), ["o1", "m", "p"], "s deleted");
  await set(deleted, "objectives", "p", { done: true });
  assert.deepEqual(shown(deleted), ["o1", "m", "p"], "and still there after the next change");
});
