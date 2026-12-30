/**
 * The playtest quests (playtest/quests.mjs), played through as the test list does it - against the
 * stand-in, with the module's real hooks. If this passes, the quests are set up right.
 */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { blankClue, blankConclusion, blankText, foundClues, openTexts, playerBoard, toggleById, seenObjectives } from "../scripts/logic.mjs";
import { questSeries } from "../scripts/series-logic.mjs";
import { waitsOf, isMet } from "../scripts/waiting-logic.mjs";
import { pages, bar, clearQuests, deleteQuestPage, quest, settled } from "./stand-in.mjs";
import { questLine, QUEST_KEYS, COUNTDOWN_KEYS } from "../playtest/quests.mjs";

const { toggleConclusion } = await import("../scripts/conclusions.mjs");
const { toggleText } = await import("../scripts/texts.mjs");
const { turnCountdown, toggleCountdown } = await import("../scripts/countdowns.mjs");

/** What Foundry's data model fills in. */
function filled(system) {
  return {
    ...system,
    objectives: (system.objectives ?? []).map(o => ({ done: false, optional: false, sub: false, after: [], ...o })),
    conclusions: (system.conclusions ?? []).map(c => ({ ...blankConclusion(c.id), ...c })),
    clues: (system.clues ?? []).map(c => ({ ...blankClue(c.id, c.conclusion), ...c })),
    texts: (system.texts ?? []).map(t => ({ ...blankText(t.id), ...t })),
    countdowns: system.countdowns ?? [],
    next: system.next ?? []
  };
}

let q;
beforeEach(async () => {
  clearQuests();
  const line = questLine(Object.fromEntries(QUEST_KEYS.map(k => [k, k])), ["Actor.x"], ["Actor.x", "Actor.y"]);
  q = Object.fromEntries(QUEST_KEYS.map(k => [k, Object.assign(quest(k, filled(line[k].system)), { name: line[k].name })]));
  for (const page of pages) Hooks.call("createJournalEntryPage", page, {}, "gm");
  await settled();
});

const status = async (key, value) => { await q[key].update({ "system.status": value }); await settled(); };
const tick = async (key, id) => { await q[key].update({ "system.objectives": toggleById(structuredClone(q[key].system.objectives), id, "done") }); await settled(); };
const clues = key => foundClues(q[key].system.conclusions, q[key].system.clues).map(c => c.id);
const seen = key => seenObjectives(q[key].system.objectives).filter(o => o.revealed).map(o => o.id);
const texts = key => openTexts(q[key].system.texts).map(t => t.id);
const kinds = key => q[key].system.log.map(e => e.kind);
const states = () => QUEST_KEYS.map(k => q[k].system.status).join(" ");
const START = "active active hidden hidden hidden active active active";
const turn = async (key, id, by) => { await turnCountdown(q[key], id, by); await settled(); };
const at = (key, id) => q[key].system.countdowns.find(c => c.id === id)?.current;

test("playtest: every link leads somewhere, clues belong to a conclusion", () => {
  for (const page of pages) {
    const { objectives, conclusions, clues, texts, next, countdowns } = page.system;
    assert.ok(page.system.characters.length && !page.system.urgent, "never a group quest, never urgent");
    for (const c of countdowns) assert.deepEqual([c.own, c.revealed, bar[c.id].hidden, c.current], [true, false, true, c.start], "players don't see it yet");
    for (const row of next) assert.ok(q[row.quest], row.quest);
    for (const entry of [...objectives, ...clues, ...texts]) {
      assert.equal(waitsOf(entry).length, entry.after.length);
      for (const wait of waitsOf(entry)) assert.equal(isMet(wait, (wait.quest ? q[wait.quest] : page).system), false, `${entry.id}: there, and not yet`);
    }
    for (const c of clues) {
      assert.ok(conclusions.some(x => x.id === c.conclusion));
      if (c.source) assert.ok((c.quest ? q[c.quest].system.conclusions : conclusions).some(x => x.id === c.source));
    }
  }
});

test("playtest: T1 completed brings T3 and the objectives that waited; reopened, all of it goes", async () => {
  assert.equal(states(), START);
  assert.deepEqual(seen("t2"), ["b1"]);
  await status("t1", "completed");
  assert.equal(states(), "completed active active hidden hidden active active active");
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
  assert.deepEqual([texts("t1"), kinds("t1")], [[], []], "T1's last text is gone, too");
  assert.deepEqual(seen("t3"), ["e1"]);
});

test("playtest: T1 failed brings T4 instead, nothing else", async () => {
  await status("t1", "failed");
  assert.equal(states(), "failed active hidden active hidden active active active");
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
  assert.deepEqual([kinds("t1"), kinds("t2")], [["objective-revealed", "conclusion", "text"], ["clue", "clue"]]);
  assert.deepEqual([seen("t1"), texts("t1")], [["a1", "a2", "a3"], ["u2"]], "the next objective, and what Ilka knows");
  await toggleConclusion(q.t1, "c1");
  await settled();
  assert.deepEqual([q.t1, q.t2].map(p => p.system.log.length), [0, 0]);
  assert.deepEqual([seen("t1"), texts("t1")], [["a1", "a2"], []]);
  assert.deepEqual(foundClues(q.t2.system.conclusions, q.t2.system.clues).map(c => c.id), ["m1"]);
});

test("playtest: clues that wait - T1's cellar gives one there, and with Thessa's answer one in T2", async () => {
  await tick("t1", "a2");
  assert.deepEqual([clues("t1"), clues("t2")], [["k1", "k2", "k3", "k4"], ["m1"]], "T2 still waits for Thessa");
  assert.deepEqual([texts("t1"), texts("t2")], [["u1"], ["v1"]], "the wall in T1, the list in T2");
  await tick("t2", "b1");
  assert.deepEqual([clues("t2"), seen("t2")], [["m1", "m2"], ["b1", "b4"]], "the order book, and the objective that waited for it");
  assert.deepEqual(seen("t6"), ["h1", "h2", "h3", "h4", "h5"], "Thessa's answer counts in T6, and h5 brings h3 along with h4");
  assert.deepEqual([kinds("t1"), kinds("t2"), kinds("t6")],
    [["objective-done", "clue", "text"], ["text", "objective-done", "objective-revealed", "clue"], Array(4).fill("objective-revealed")]);
  await tick("t1", "a2");
  assert.deepEqual([clues("t1"), clues("t2"), seen("t2")], [["k1", "k2", "k4"], ["m1"], ["b1"]]);
  assert.deepEqual([texts("t1"), texts("t2")], [[], []]);
  assert.deepEqual([kinds("t1"), kinds("t2")], [[], ["objective-done"]]);
});

test("playtest: T1's texts - one by its eye, one as the quest is completed", async () => {
  await toggleText(q.t1, "u3");
  assert.deepEqual(texts("t1"), ["u3"]);
  assert.match(q.t1.system.log[0].text, /^Auf der Kellertreppe liegt eine Taschenuhr\. .* …$/);
  await status("t1", "completed");
  assert.deepEqual([texts("t1"), kinds("t1")], [["u3", "u4"], ["text", "closed", "text"]]);
  await status("t1", "active");
  assert.deepEqual(texts("t1"), ["u3"]);
  await toggleText(q.t1, "u3");
  assert.deepEqual(kinds("t1"), []);
});

test("playtest: everything set off at once - and all of it back, whichever goes first", async () => {
  const world = () => JSON.stringify(QUEST_KEYS.map(k => [states(), seen(k), clues(k), texts(k), kinds(k), q[k].system.objectives.filter(o => o.done).map(o => o.id)]));
  const start = world();
  const steps = {
    cellar: () => tick("t1", "a2"), thessa: () => tick("t2", "b1"),
    thief: async () => { await toggleConclusion(q.t1, "c1"); await settled(); },
    end: on => status("t1", on ? "completed" : "active")
  };
  for (const back of [["end", "thief", "thessa", "cellar"], ["cellar", "thessa", "thief", "end"], ["thief", "end", "cellar", "thessa"]]) {
    for (const step of Object.values(steps)) await step(true);
    assert.deepEqual([states(), seen("t2"), clues("t2")], ["completed active active hidden hidden active active active", ["b1", "b2", "b3", "b4"], ["m1", "m2", "m3", "m4"]]);
    for (const name of back) await steps[name](false);
    assert.equal(world(), start, back.join(" → "));
  }
});

test("playtest: T7 - the road brings the next objective, the storm its text; turned back up, both go", async () => {
  assert.deepEqual(Object.keys(bar).sort(), [...COUNTDOWN_KEYS].sort(), "all in Daggerheart's bar");
  for (let i = 0; i < 3; i++) await turn("t7", "road", -1);
  assert.deepEqual([at("t7", "road"), bar.road.progress.current, seen("t7")], [1, 1, ["i1"]]);
  await turn("t7", "road", -1);
  assert.deepEqual([seen("t7"), texts("t7"), kinds("t7")], [["i1", "i2"], [], ["objective-revealed"]], "a hidden countdown isn't logged");
  await toggleCountdown(q.t7, "storm");
  await settled();
  assert.deepEqual([bar.storm.hidden, kinds("t7").at(-1)], [true, "countdown"], "personal: not for everyone, not even now");
  for (let i = 0; i < 3; i++) await turn("t7", "storm", -1);
  assert.deepEqual([texts("t7"), kinds("t7")], [["w1"], ["objective-revealed", "countdown", "countdown-out", "text"]]);
  await turn("t7", "storm", 1);
  await turn("t7", "road", 1);
  assert.deepEqual([seen("t7"), texts("t7"), kinds("t7")], [["i1"], [], ["countdown"]]);
});

test("playtest: T8 - out of power it fails, and T7 hears of it; turned back up, it goes on", async () => {
  for (let i = 0; i < 3; i++) await turn("t8", "power", -1);
  assert.deepEqual([q.t8.system.status, texts("t7"), "power" in bar], ["failed", ["w2"], false]);
  await turn("t8", "power", 1);
  assert.deepEqual([states(), texts("t7"), bar.power?.progress.current, kinds("t7"), kinds("t8")], [START, [], 1, [], []]);
  await status("t8", "completed");
  assert.deepEqual([texts("t7"), "power" in bar], [[], false], "completed in time");
  await status("t8", "active");
  assert.equal(bar.power.progress.current, 1);
});

test("playtest: removed, their countdowns are gone, others stay", async () => {
  bar.theirs = structuredClone(bar.road);
  for (const page of [...pages]) await deleteQuestPage(page);
  await settled();
  assert.deepEqual(Object.keys(bar), ["theirs"]);
});
