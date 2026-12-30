import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import {
  blankCountdown, copyOf, countdownFor, withValues, follow, followAll, isShown, sight, inBar, endings, freshCountdowns
} from "../scripts/countdown-logic.mjs";
import { blankObjective, blankText, trackerQuests, trackerSnapshot, trackerChanges, logEvents, logUndos } from "../scripts/logic.mjs";
import { waitRef } from "../scripts/waiting-logic.mjs";
import { bar, clearQuests, deleteQuestPage, inTheBar, pages, quest, settled } from "./stand-in.mjs";

const {
  turnCountdown, editCountdown, toggleCountdown, setCountdownEnd, addCountdown, linkCountdown, removeCountdown, returnCountdown, countdownFields, countdownsContext
} = await import("../scripts/countdowns.mjs");
const { setStatus } = await import("../scripts/quest-view.mjs");

const row = (id, more = {}) => ({ ...blankCountdown(id, id, 2), ...more });
const live = (id, more = {}) => ({ ...countdownFor(row(id)), ...more });
const only = (page, id) => page.system.countdowns.find(c => c.id === id);
const kinds = page => page.system.log.map(entry => entry.kind);
const tick = (id, by) => inTheBar(all => { all[id].progress.current += by; });

beforeEach(clearQuests);

/* ---------- The rules ---------- */

test("Daggerheart's countdown and the quest's copy: there and back, nothing lost", () => {
  const theirs = { type: "encounter", name: "Storm", img: "a.webp", hidden: false, ownership: { u1: 0 },
    progress: { current: 3, start: 5, type: "fear", looping: "looping", startFormula: "1d6" } };
  const copy = { ...blankCountdown("x"), ...copyOf(theirs), revealed: true };
  assert.deepEqual([copy.name, copy.current, copy.start, copy.tick], ["Storm", 3, 5, "fear"]);
  assert.deepEqual(countdownFor(copy), { ...theirs, ownership: {} });
  assert.deepEqual(withValues(theirs, { current: 2 }).progress, { ...theirs.progress, current: 2 });
  assert.equal(withValues(theirs, { start: 4 }).progress.startFormula, null, "another start isn't rolled away again");
});

test("run out, taken back, started over", () => {
  const out = follow(row("x", { current: 1 }), { current: 0 });
  assert.equal(out.ran, 1);
  assert.equal(follow(out, { current: 0 }).ran, 1);
  assert.equal(follow(out, { current: 1 }).ran, 0, "turned back up");
  assert.equal(follow(out, { current: 2 }).ran, 1, "to its full number: it starts over");
  assert.equal(follow({ ...out, start: 1 }, { current: 1 }).ran, 0, "one that starts at 1 is just turned back");
  assert.equal(follow({ ...out, start: 1, data: { progress: { looping: "looping" } } }, { current: 1 }).ran, 1, "unless it loops");
  assert.equal(follow({ ...out, current: -3 }, { current: 1 }).ran, 0);
});

test("who sees it in Daggerheart", () => {
  assert.deepEqual(sight(true), { hidden: false, ownership: {} });
  assert.deepEqual(sight(false, null, { u1: 3 }), { hidden: true, ownership: {} });
  assert.deepEqual(sight(true, ["u1"], { u1: 3, u2: 2 }), { hidden: true, ownership: { u1: 3 } });
  assert.equal(isShown({ hidden: true, ownership: { u1: 2 } }, ["u1"]), true);
  assert.equal(isShown({ hidden: true, ownership: { u1: 2 } }), false);
  assert.equal(isShown({ hidden: false }), true);
});

test("following Daggerheart: only what is there, and a closed quest only upwards", () => {
  const countdowns = [row("a"), row("b", { current: 0, ran: 1 })];
  assert.equal(followAll({ status: "active", countdowns }, {}), null);
  const [a] = followAll({ status: "active", countdowns }, { a: withValues(live("a"), { current: 1 }) });
  assert.equal(a.current, 1);
  assert.equal(followAll({ status: "failed", countdowns }, { a: withValues(live("a"), { current: 0 }) }), null);
  assert.equal(followAll({ status: "failed", countdowns }, { b: withValues(live("b"), { current: 1 }) })[1].ran, 0);
});

test("the eye follows the bar only if it was changed there, and a character without a player keeps it", () => {
  const shut = live("a");
  const countdowns = [row("a", { revealed: true, data: copyOf(shut).data })];
  assert.equal(followAll({ status: "active", countdowns }, { a: shut }, { before: { a: shut } }), null);
  assert.equal(followAll({ status: "active", countdowns }, { a: shut }, { before: { a: { ...shut, hidden: false } } })[0].revealed, false);
  assert.equal(followAll({ status: "active", countdowns }, { a: shut }, { viewers: [], all: true }), null);
});

test("a countdown ends its quest, and opens it again", () => {
  const was = { status: "active", countdowns: [row("a", { current: 1, end: "failed" })] };
  const out = { status: "active", countdowns: [follow(was.countdowns[0], { current: 0 })] };
  const ended = endings(was, out);
  assert.equal(ended.status, "failed");
  assert.equal(ended.countdowns[0].ended, true);
  assert.equal(endings(ended, { ...ended, countdowns: [follow(ended.countdowns[0], { current: 1 })] }).status, "active");
  assert.equal(endings(ended, { ...ended, countdowns: [] }).status, "active");
  assert.equal(endings(ended, { ...ended, countdowns: [] }, { keep: true }), null);
  assert.equal(endings(ended, { ...ended, status: "completed" }, { byHand: true }).countdowns[0].ended, false);
  assert.equal(endings({ ...was, status: "hidden" }, { ...out, status: "hidden" }), null);
});

test("in the bar only while the quest is active; copies get countdowns of their own", () => {
  const countdowns = [row("a"), row("b", { own: false })];
  assert.deepEqual(inBar({ status: "active", countdowns }), ["a"]);
  assert.deepEqual(inBar({ status: "hidden", countdowns }), []);
  const system = { countdowns, objectives: [{ id: "o", after: ["countdown:a:", "countdown:b:", "countdown:a:other", "x"] }], clues: [], texts: [] };
  const fresh = freshCountdowns(system, new Set(["a", "b"]), () => "new");
  assert.deepEqual(fresh.countdowns.map(c => c.id), ["new", "b"]);
  assert.deepEqual(fresh.objectives[0].after, ["countdown:new:", "countdown:b:", "countdown:a:other", "x"]);
  assert.equal(freshCountdowns(system, new Set(), () => "new"), null);
});

test("the log: shown and run out, once - and gone again when it is taken back", () => {
  const state = (...countdowns) => ({ status: "active", objectives: [], countdowns });
  const [shut, open] = [row("a"), row("a", { revealed: true })];
  const out = { ...open, current: 0, ran: 1 };
  const names = (from, to, log) => logEvents(state(from), state(to), log).map(e => e.kind);
  const undone = (from, ...to) => logUndos(state(from), state(...to)).map(e => e.kind);
  assert.deepEqual(names(shut, open), ["countdown"]);
  assert.deepEqual(names(open, { ...open, current: 1 }), []);
  assert.deepEqual(names(open, out), ["countdown-out"]);
  assert.deepEqual(names({ ...out, revealed: false }, out), ["countdown", "countdown-out"]);
  const log = [{ kind: "countdown", ref: "a" }, { kind: "countdown-out", ref: "a" }];
  assert.deepEqual(names({ ...out, revealed: false }, out, log), []);
  assert.deepEqual(undone(out, open), ["countdown-out"]);
  assert.deepEqual(undone(open, shut), ["countdown"]);
  assert.deepEqual(undone(out, { ...out, revealed: false }), []);
  assert.deepEqual(undone(out), ["countdown-out", "countdown"]);
  assert.deepEqual(logUndos(state(out), state(), { kept: true }), []);
});

test("the tracker: open ones, lit up with each tick, crossed out when they have run out", () => {
  const at = (current, revealed = true) => [{ uuid: "q", name: "Q", status: "active", objectives: [], countdowns: [row("a", { current, revealed })] }];
  assert.deepEqual(trackerQuests(at(2))[0].countdowns, [{ id: "a", name: "a", current: 2, start: 2, done: false }]);
  assert.deepEqual(trackerQuests(at(2, false))[0].countdowns, []);
  assert.deepEqual(trackerQuests(at(0))[0].countdowns, []);
  const snap = quests => trackerSnapshot(trackerQuests(quests));
  assert.deepEqual(trackerChanges(snap(at(2)), snap(at(1)), at(1)), { fresh: ["q/a"], done: [] });
  assert.deepEqual(trackerChanges(snap(at(1)), snap(at(0)), at(0)), { fresh: [], done: ["q/a"] });
  assert.equal(trackerQuests(at(0), new Set(["q/a"]))[0].countdowns[0].done, true);
  assert.deepEqual(trackerChanges(snap(at(1)), snap(at(1, false)), at(1, false)), { fresh: [], done: [] });
});

/* ---------- With Daggerheart ---------- */

test("a quest's own countdown: in the bar while it is active, with what it was at", async () => {
  const page = quest("Q", { status: "hidden" });
  await addCountdown(page, "a");
  await editCountdown(page, "a", { name: "Storm" });
  await editCountdown(page, "a", { start: 3 });
  assert.deepEqual(bar, {}, "prepared: not in the bar yet");
  assert.deepEqual([only(page, "a").current, only(page, "a").start], [3, 3], "a full one stays full");
  await setStatus(page, "active");
  await settled();
  assert.deepEqual([bar.a.name, bar.a.hidden, bar.a.progress.current, bar.a.progress.start], ["Storm", true, 3, 3]);
  await tick("a", -1);
  await settled();
  assert.equal(only(page, "a").current, 2, "ticked in the bar");
  await turnCountdown(page, "a", -1);
  await settled();
  assert.deepEqual([only(page, "a").current, bar.a.progress.current], [1, 1], "ticked in the quest");
  await setStatus(page, "completed");
  await settled();
  assert.deepEqual(bar, {});
  await turnCountdown(page, "a", 1);
  await setStatus(page, "active");
  await settled();
  assert.equal(bar.a.progress.current, 2);
  await deleteQuestPage(page);
  await settled();
  assert.deepEqual(bar, {});
});

test("one that was there before: the quest leaves it alone", async () => {
  bar.x = { ...live("x"), name: "Theirs", hidden: false };
  const page = quest("Q", { status: "hidden" });
  assert.deepEqual(countdownFields(page).choices.map(c => c.value), ["x"]);
  await linkCountdown(page, "x");
  await settled();
  assert.deepEqual([only(page, "x").own, only(page, "x").name, only(page, "x").revealed], [false, "Theirs", true]);
  assert.deepEqual(countdownFields(page).choices, []);
  for (const status of ["active", "completed", "hidden"]) {
    await setStatus(page, status);
    await settled();
    assert.equal(bar.x.hidden, false, status);
  }
  await removeCountdown(page, "x");
  await settled();
  assert.deepEqual([page.system.countdowns.length, Object.keys(bar).length], [0, 1]);
  await linkCountdown(page, "x");
  await deleteQuestPage(page);
  await settled();
  assert.equal(Object.keys(bar).length, 1);
});

test("the eye, from the quest and from the bar; a personal quest only for its players", async () => {
  const page = quest("Q", { countdowns: [] });
  await addCountdown(page, "a");
  await settled();
  await toggleCountdown(page, "a");
  await settled();
  assert.equal(bar.a.hidden, false);
  assert.deepEqual(kinds(page), ["countdown"]);
  await inTheBar(all => { all.a.hidden = true; });
  await settled();
  assert.equal(only(page, "a").revealed, false);
  assert.deepEqual(kinds(page), []);

  const actor = { uuid: "Actor.s", testUserPermission: user => user.id === "u1" };
  const find = globalThis.fromUuidSync;
  globalThis.fromUuidSync = uuid => (uuid === actor.uuid ? actor : find(uuid));
  game.users = [{ id: "u1" }, { id: "u2" }];
  try {
    await toggleCountdown(page, "a");
    await settled();
    await page.update({ "system.characters": ["Actor.s"] });
    await settled();
    assert.deepEqual([bar.a.hidden, bar.a.ownership, only(page, "a").revealed], [true, { u1: 2 }, true]);
    await tick("a", -1);
    await settled();
    assert.equal(only(page, "a").revealed, true, "a tick doesn't touch the eye");
    await toggleCountdown(page, "a");
    await settled();
    assert.deepEqual([bar.a.hidden, bar.a.ownership], [true, {}]);
    await toggleCountdown(page, "a");
    await page.update({ "system.characters": [] });
    await settled();
    assert.deepEqual([bar.a.hidden, only(page, "a").revealed], [false, true]);
  } finally {
    globalThis.fromUuidSync = find;
    game.users = [];
  }
});

test("it runs out: what waits for it opens, here and elsewhere - and goes back", async () => {
  const page = quest("Q", { objectives: [{ ...blankObjective("o1"), text: "o1", after: [waitRef("countdown", "a")] }], countdowns: [row("a", { revealed: true })] });
  const other = quest("R", { texts: [{ ...blankText("t1"), text: "t1", after: [waitRef("countdown", "a", "Q")] }] });
  bar.a = live("a", { hidden: false });
  await tick("a", -2);
  await settled();
  assert.deepEqual([page.system.objectives[0].revealed, other.system.texts[0].revealed], [true, true]);
  assert.deepEqual(kinds(page), ["objective-revealed", "countdown-out"].sort((a, b) => kinds(page).indexOf(a) - kinds(page).indexOf(b)));
  await turnCountdown(page, "a", 1);
  await settled();
  assert.deepEqual([page.system.objectives[0].revealed, other.system.texts[0].revealed], [false, false]);
  assert.deepEqual(kinds(page), []);
});

test("it runs out and ends the quest: out of the bar - and turned back up all of it is as before", async () => {
  const page = quest("Q", { countdowns: [] });
  const after = quest("R", { objectives: [{ ...blankObjective("o1"), text: "o1", after: ["quest:failed:Q"] }] });
  await addCountdown(page, "a");
  await setCountdownEnd(page, "a", "failed");
  await addCountdown(page, "b");
  await settled();
  const start = structuredClone(page.system);
  await tick("a", -4);
  await settled();
  assert.equal(page.system.status, "failed");
  assert.deepEqual(kinds(page), ["closed"]);
  assert.deepEqual(bar, {});
  assert.equal(after.system.objectives[0].revealed, true);
  await turnCountdown(page, "a", 1);
  await settled();
  assert.equal(page.system.status, "active");
  assert.deepEqual(Object.keys(bar), ["a", "b"]);
  assert.equal(after.system.objectives[0].revealed, false);
  await turnCountdown(page, "a", 3);
  await settled();
  assert.deepEqual(page.system, start);
});

test("ended by a countdown, then changed by hand: that counts", async () => {
  const page = quest("Q", { countdowns: [] });
  await addCountdown(page, "a");
  await setCountdownEnd(page, "a", "failed");
  await turnCountdown(page, "a", -4);
  await settled();
  await setStatus(page, "completed");
  await turnCountdown(page, "a", 1);
  await settled();
  assert.equal(page.system.status, "completed");
  await turnCountdown(page, "a", -1);
  await setStatus(page, "active");
  await settled();
  assert.deepEqual([page.system.status, bar.a.progress.current], ["active", 0], "reopened with it run out: stays open");
});

test("ticks one after the other: each counts, none is lost", async () => {
  const page = quest("Q", { objectives: [{ ...blankObjective("o1"), text: "o1", after: [waitRef("countdown", "a")] }], countdowns: [row("a", { revealed: true })] });
  bar.a = live("a", { hidden: false });
  for (let i = 0; i < 4; i++) turnCountdown(page, "a", -1);
  await settled();
  assert.deepEqual([only(page, "a").current, only(page, "a").ran, page.system.objectives[0].revealed], [0, 1, true]);
  await tick("a", 1);
  await tick("a", -1);
  await tick("a", 1);
  await settled();
  assert.deepEqual([only(page, "a").ran, page.system.objectives[0].revealed], [0, false]);
  await tick("a", -1);
  await tick("a", 2);
  await settled();
  assert.deepEqual([only(page, "a").ran, page.system.objectives[0].revealed], [1, true], "it loops: what has happened stays");
});

test("deleted in the bar: nothing is taken back, and it can be put there again", async () => {
  const page = quest("Q", { objectives: [{ ...blankObjective("o1"), text: "o1", after: [waitRef("countdown", "a")] }] });
  await addCountdown(page, "a");
  await turnCountdown(page, "a", -4);
  await settled();
  await inTheBar(all => { delete all.a; });
  await settled();
  assert.deepEqual([page.system.objectives[0].revealed, countdownFields(page).rows[0].missing, countdownsContext(page)[0].missing], [true, true, true]);
  await returnCountdown(page, "a");
  await settled();
  assert.deepEqual([bar.a.progress.current, countdownFields(page).rows[0].missing], [0, false]);
  await linkCountdown(page, "a");
  await settled();
  assert.equal(page.system.countdowns.length, 1, "already here");
});

test("deleted: what it set off goes back, or stays if it is only tidied away", async () => {
  for (const keep of [false, true]) {
    clearQuests();
    const page = quest("Q", { objectives: [{ ...blankObjective("o1"), text: "o1", after: [waitRef("countdown", "a")] }] });
    await addCountdown(page, "a");
    await setCountdownEnd(page, "a", "completed");
    await turnCountdown(page, "a", -4);
    await settled();
    await removeCountdown(page, "a", keep ? { mqlKeep: true } : {});
    await settled();
    assert.deepEqual([page.system.status, page.system.objectives[0].revealed], keep ? ["completed", true] : ["active", false]);
    assert.deepEqual(bar, {});
  }
});

test("players get the open ones, without what is only for the GM", () => {
  const page = quest("Q", { countdowns: [row("a", { revealed: true, end: "failed" }), row("b")] });
  game.user.isGM = false;
  try {
    assert.deepEqual(countdownsContext(page), [{ name: "a", current: 2, start: 2, revealed: true, out: false }]);
  } finally {
    game.user.isGM = true;
  }
  assert.equal(pages.length, 1);
});
