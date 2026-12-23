/**
 * The playtest quests (playtest/quests.mjs), played through as the test list does it - against the
 * stand-in, with the module's real hooks. If this passes, the quests are set up right.
 */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { blankClue, blankConclusion, foundClues, playerBoard, toggleById } from "../scripts/logic.mjs";
import { questSeries } from "../scripts/series-logic.mjs";
import { waitsOf, isMet } from "../scripts/waiting-logic.mjs";
import { pages, clearQuests, quest, settled } from "./stand-in.mjs";
import { questLine, QUEST_KEYS } from "../playtest/quests.mjs";

const { toggleConclusion } = await import("../scripts/conclusions.mjs");

/** What Foundry's data model fills in. */
function filled(system) {
  return {
    ...system,
    objectives: (system.objectives ?? []).map(o => ({ done: false, optional: false, sub: false, after: [], ...o })),
    conclusions: (system.conclusions ?? []).map(c => ({ ...blankConclusion(c.id), ...c })),
    clues: (system.clues ?? []).map(c => ({ ...blankClue(c.id, c.conclusion), ...c })),
    next: system.next ?? []
  };
}

let q;
beforeEach(() => {
  clearQuests();
  const line = questLine(Object.fromEntries(QUEST_KEYS.map(k => [k, k])), ["Actor.x"], ["Actor.x", "Actor.y"]);
  q = Object.fromEntries(QUEST_KEYS.map(k => [k, Object.assign(quest(k, filled(line[k].system)), { name: line[k].name })]));
});

const status = async (key, value) => { await q[key].update({ "system.status": value }); await settled(); };
const tick = async (key, id) => { await q[key].update({ "system.objectives": toggleById(structuredClone(q[key].system.objectives), id, "done") }); await settled(); };
const clues = key => foundClues(q[key].system.conclusions, q[key].system.clues).map(c => c.id);
const seen = key => q[key].system.objectives.filter(o => o.revealed).map(o => o.id);
const states = () => QUEST_KEYS.map(k => q[k].system.status).join(" ");
const START = "active active hidden hidden hidden active";

test("playtest: every link leads somewhere, clues belong to a conclusion", () => {
  for (const page of pages) {
    const { objectives, conclusions, clues, next } = page.system;
    for (const row of next) assert.ok(q[row.quest], row.quest);
    for (const o of objectives) for (const a of o.after) assert.ok(a === "quest:completed:t1" || objectives.some(x => x.id === a), a);
    for (const c of clues) {
      assert.ok(conclusions.some(x => x.id === c.conclusion));
      assert.equal(waitsOf(c).length, c.after.length);
      for (const wait of waitsOf(c)) assert.equal(isMet(wait, (wait.quest ? q[wait.quest] : page).system), false, "there, and not yet");
      if (c.source) assert.ok((c.quest ? q[c.quest].system.conclusions : conclusions).some(x => x.id === c.source));
    }
  }
});

test("playtest: T1 completed brings T3 and the objectives that waited; reopened, all of it goes", async () => {
  assert.equal(states(), START);
  assert.deepEqual(seen("t2"), ["b1"]);
  await status("t1", "completed");
  assert.equal(states(), "completed active active hidden hidden active");
  assert.deepEqual(seen("t2"), ["b1", "b2"], "b3 waits for b1 as well");
  assert.deepEqual(seen("t3"), ["e1", "e2"]);
  await tick("t2", "b1");
  assert.deepEqual(seen("t2"), ["b1", "b2", "b3"]);
  await tick("t2", "b2");
  assert.deepEqual(clues("t1"), ["k1", "k2", "k4", "k5"], "Thessa's plan is a clue in T1");
  await status("t1", "active");
  assert.equal(states(), START);
  assert.deepEqual(clues("t1"), ["k1", "k2", "k4"]);
  assert.deepEqual(seen("t2"), ["b1"]);
  assert.equal(q.t2.system.objectives[1].done, false);
  assert.deepEqual(q.t2.system.log.map(e => [e.kind, e.ref]), [["objective-done", "b1"]], "only what the group did itself is left");
  assert.deepEqual(seen("t3"), ["e1"]);
});

test("playtest: T1 failed brings T4 instead, nothing else", async () => {
  await status("t1", "failed");
  assert.equal(states(), "failed active hidden active hidden active");
  assert.deepEqual(seen("t2"), ["b1"]);
  await status("t1", "active");
  assert.equal(states(), START);
});

test("playtest: the series, for the GM and for players", () => {
  const rows = list => list.map(p => ({ uuid: p.uuid, name: p.name, series: "", next: p.system.next }));
  const all = questSeries(rows(pages));
  assert.deepEqual(all.get("t1").steps.map(step => step.map(x => x.uuid)), [["t1"], ["t3", "t4"], ["t5"]]);
  assert.ok(!all.has("t2") && !all.has("t6"));
  assert.equal(questSeries(rows(pages.filter(p => p.system.status !== "hidden"))).size, 0, "players see no strip yet");
});

test("playtest: the eye on T1's first conclusion, in T1 and in T2 - and back", async () => {
  const board = key => playerBoard(q[key].system.conclusions, q[key].system.clues);
  assert.deepEqual([board("t1").sets.length, board("t1").loose.map(c => c.id)], [0, ["k1", "k2", "k4"]]);
  await toggleConclusion(q.t1, "c1");
  await settled();
  assert.deepEqual(board("t1").sets.map(s => [s.id, s.clues.map(c => c.id)]), [["c1", ["k1", "k2"]]]);
  assert.deepEqual(board("t1").loose.map(c => c.id), ["k4"]);
  assert.equal(q.t1.system.clues.find(c => c.id === "k8").found, true);
  assert.deepEqual(clues("t2"), ["m1", "m3", "m4"], "the conclusion itself, and the clue that waited for it");
  assert.deepEqual([q.t1, q.t2].map(p => p.system.log.map(e => e.kind)), [["conclusion"], ["clue", "clue"]]);
  await toggleConclusion(q.t1, "c1");
  await settled();
  assert.deepEqual([q.t1, q.t2].map(p => p.system.log.length), [0, 0]);
  assert.deepEqual(foundClues(q.t2.system.conclusions, q.t2.system.clues).map(c => c.id), ["m1"]);
});

test("playtest: clues that wait - T1's cellar gives one there, and with Thessa's answer one in T2", async () => {
  await tick("t1", "a2");
  assert.deepEqual([clues("t1"), clues("t2")], [["k1", "k2", "k3", "k4"], ["m1"]], "T2 still waits for Thessa");
  await tick("t2", "b1");
  assert.deepEqual(clues("t2"), ["m1", "m2"]);
  await tick("t1", "a2");
  assert.deepEqual([clues("t1"), clues("t2")], [["k1", "k2", "k4"], ["m1"]]);
  assert.deepEqual([q.t1, q.t2].map(p => p.system.log.map(e => e.kind)), [[], ["objective-done"]]);
});
