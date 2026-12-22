import { test } from "node:test";
import assert from "node:assert/strict";
import {
  tabOf, ownershipFor, questOwnership, sameSet, sameAudience, groupThreads, matchesAudience, isQuestJournal, visibleObjectives, progress, sortQuests, isUrgent, isOptional, trackerQuests, trackerSnapshot, trackerChanges, obsidianUrl,
  addObjective, removeObjective, moveObjective, toggleObjective, patchById,
  blankConclusion, blankClue, removeConclusion, clueGroups, foundClues, figuredOut, followConclusions, playerBoard, clueLabel,
  hasRewards, addRewardItem, splitAmount, rewardPlan, itemLabel, currencyLabel, canSplit, planLines,
  blankFollowUp, isDue, dueFollowUps, upcomingFollowUps,
  questEvents, escapeHtml, plainToHtml, plainLabel, questTabs, rewardItemsFor,
  logEvents, logEntries, logBySession, chronicle, logUndos, removeUndone,
  chronicleMarkdown, chainObjectives, toggleAfter, waitsFor, migrateChained,
  mainIndex, subsOf, doneBySubs, seenObjectives, toggleSub, orderObjectives,
  blankNext, nextFires, nextChanges, untouchedSince, questRef, parseQuestRef, questsWaitedFor, waitForQuest } from "../scripts/logic.mjs";

const o = (id, extra = {}) => ({ id, text: `Objective ${id}`, revealed: false, done: false, optional: false, ...extra });

test("tabs: hidden, active, closed", () => {
  assert.equal(tabOf("hidden"), "hidden");
  assert.equal(tabOf("active"), "active");
  for (const s of ["completed", "failed", "abandoned"]) assert.equal(tabOf(s), "closed");
});

test("ownership follows the status", () => {
  assert.equal(ownershipFor("hidden"), 0);
  for (const s of ["active", "completed", "failed", "abandoned"]) assert.equal(ownershipFor(s), 2);
});

test("a group quest: everyone by default, old player entries follow the status", () => {
  assert.deepEqual(questOwnership("active", null), { default: 2 });
  assert.deepEqual(questOwnership("hidden", null, { default: 2, u1: 2, u2: 0 }), { default: 0, u1: 0, u2: 0 });
  assert.deepEqual(questOwnership("active", null, { default: 0, u1: 2, u2: 0 }), { default: 2, u1: 2, u2: 2 });
});

test("a personal quest: only its players, and only once it is no longer hidden", () => {
  assert.deepEqual(questOwnership("active", ["u1"], { default: 2 }), { default: 0, u1: 2 });
  assert.deepEqual(questOwnership("hidden", ["u1"], { default: 2 }), { default: 0, u1: 0 });
  // A character changes hands: the old player is shut out again.
  assert.deepEqual(questOwnership("active", ["u2"], { default: 0, u1: 2 }), { default: 0, u1: 0, u2: 2 });
  // A character without a player: nobody but the GM.
  assert.deepEqual(questOwnership("completed", [], { default: 0, u1: 2 }), { default: 0, u1: 0 });
});

test("owner entries on a quest are never touched", () => {
  assert.deepEqual(questOwnership("hidden", ["u1"], { default: 2, u1: 3, u2: 3 }), { default: 0 });
});

test("urgent: one for the group, one per character", () => {
  assert.ok(sameAudience([], []));
  assert.ok(!sameAudience([], ["sable"]));
  assert.ok(!sameAudience(["sable"], []));
  assert.ok(sameAudience(["sable"], ["kael", "sable"]));
  assert.ok(!sameAudience(["sable"], ["kael"]));
});

test("the GM filter: all, the group, one character", () => {
  assert.ok(matchesAudience([], "all"));
  assert.ok(matchesAudience(["sable"], "all"));
  assert.ok(matchesAudience([], "group"));
  assert.ok(!matchesAudience(["sable"], "group"));
  assert.ok(matchesAudience(["kael", "sable"], "sable"));
  assert.ok(!matchesAudience([], "sable"));
  assert.ok(!matchesAudience(["kael"], "sable"));
});

test("the threads hint counts active group quests only", () => {
  const q = (status, characters = []) => ({ system: { status, characters } });
  assert.equal(groupThreads([q("active"), q("active", ["sable"]), q("hidden"), q("active")]), 2);
  assert.equal(groupThreads(), 0);
});

test("sameSet ignores the order", () => {
  assert.ok(sameSet(["a", "b"], ["b", "a"]));
  assert.ok(sameSet([], undefined));
  assert.ok(!sameSet(["a"], ["a", "b"]));
});

test("players only see revealed objectives, the GM sees all", () => {
  const list = [o("a", { revealed: true }), o("b")];
  assert.deepEqual(visibleObjectives(list, false).map(x => x.id), ["a"]);
  assert.deepEqual(visibleObjectives(list, true).map(x => x.id), ["a", "b"]);
});

test("progress ignores optional and unrevealed objectives for players", () => {
  const list = [
    o("a", { revealed: true, done: true }),
    o("b", { revealed: true }),
    o("c", { revealed: true, done: true, optional: true }),
    o("d", { done: true })
  ];
  assert.deepEqual(progress(list, false), { done: 1, total: 2 });
  assert.deepEqual(progress(list, true), { done: 2, total: 3 });
});

test("quests sort by name, numbers naturally", () => {
  const names = sortQuests([{ name: "Quest 10" }, { name: "quest 2" }, { name: "Das Klopfen" }]).map(q => q.name);
  assert.deepEqual(names, ["Das Klopfen", "quest 2", "Quest 10"]);
});

test("the urgent quest comes first, but not once it is closed", () => {
  const list = [
    { name: "A", status: "active" },
    { name: "Z", status: "active", urgent: true },
    { name: "B", status: "completed", urgent: true }
  ];
  assert.deepEqual(sortQuests(list).map(q => q.name), ["Z", "A", "B"]);
  assert.equal(isUrgent({ system: { status: "active", urgent: true } }), true);
  assert.equal(isUrgent({ system: { status: "failed", urgent: true } }), false);
});

test("optional quests come after the others; an urgent one still comes first", () => {
  const list = [
    { name: "A", status: "active", optional: true },
    { name: "B", status: "active" },
    { name: "C", status: "active", optional: true, urgent: true },
    { name: "D", status: "active" }
  ];
  assert.deepEqual(sortQuests(list).map(q => q.name), ["C", "B", "D", "A"]);
  assert.equal(isOptional({ system: { optional: true } }), true);
  assert.equal(isOptional({ name: "X" }), false);
});

test("tracker: active quests as players see them, open revealed objectives as plain text", () => {
  const quests = [
    { uuid: "a", name: "Ersatzteile", status: "active", optional: true, objectives: [o("1", { revealed: true })] },
    { uuid: "b", name: "Die stumme Bake", status: "active", objectives: [
      o("1", { revealed: true, done: true }),
      o("2", { revealed: true, text: "Talk to @UUID[Actor.x]{Rook}" }),
      o("3", { revealed: true, optional: true }),
      o("4", { revealed: false })
    ] },
    { uuid: "c", name: "Zahnrad", status: "active", urgent: true, personal: "Sable", objectives: [] },
    { uuid: "d", name: "Alt", status: "completed", objectives: [] },
    { uuid: "e", name: "Prepared", status: "hidden", objectives: [] }
  ];
  const list = trackerQuests(quests);
  assert.deepEqual(list.map(q => q.uuid), ["c", "b", "a"]);
  const bake = list[1];
  assert.deepEqual(bake.progress, { done: 1, total: 2 });
  assert.deepEqual(bake.objectives, [
    { id: "2", text: "Talk to Rook", optional: false, done: false, sub: false },
    { id: "3", text: "Objective 3", optional: true, done: false, sub: false }
  ]);
  assert.equal(list[0].urgent, true);
  assert.equal(list[2].optional, true);
  assert.equal(list[0].done, false);
  assert.equal(list[0].personal, "Sable");
  assert.equal(bake.personal, "");
  assert.deepEqual(trackerQuests(), []);
});

test("tracker: something just finished stays a moment, crossed out, in its place", () => {
  const quests = [
    { uuid: "b", name: "Bake", status: "active", objectives: [o("1", { revealed: true, done: true }), o("2", { revealed: true })] },
    { uuid: "d", name: "Alt", status: "completed", objectives: [] },
    { uuid: "f", name: "Lost", status: "failed", objectives: [] }
  ];
  const list = trackerQuests(quests, new Set(["b/1", "d", "f"]));
  assert.deepEqual(list.map(q => [q.uuid, q.done]), [["d", true], ["b", false]]);
  assert.deepEqual(list[1].objectives.map(x => [x.id, x.done]), [["1", true], ["2", false]]);
  assert.deepEqual([...trackerSnapshot(list)], [["b", new Set(["2"])]]);
});

test("obsidian: wikilinks, paths and ready links become an obsidian:// link", () => {
  const vault = "My Vault";
  const open = file => `obsidian://open?vault=My%20Vault&file=${file}`;
  assert.equal(obsidianUrl("[[Die stumme Bake#Quest-Profil]]", vault), open("Die%20stumme%20Bake%23Quest-Profil"));
  assert.equal(obsidianUrl("[[Quests/Bake#Profil|die Bake]]", vault), open("Quests%2FBake%23Profil"));
  assert.equal(obsidianUrl("1_Kampagnen\\Quests\\Die stumme Bake.md", vault), open("1_Kampagnen%2FQuests%2FDie%20stumme%20Bake"));
  assert.equal(obsidianUrl("/Quests/Bake.md#Profil", vault), open("Quests%2FBake%23Profil"));
  assert.equal(obsidianUrl("Größe & Gewicht", vault), open("Gr%C3%B6%C3%9Fe%20%26%20Gewicht"));
  const ready = "obsidian://open?vault=Other&file=Note";
  assert.equal(obsidianUrl(`  ${ready} `, ""), ready, "a ready link is used as it is, even without a vault name");
  assert.equal(obsidianUrl("[[Bake]]", ""), "", "no vault name: nothing to open yet");
  assert.equal(obsidianUrl("", vault), "");
});

test("tracker: what lights up and what fades", () => {
  const snap = entries => new Map(entries.map(([uuid, ids]) => [uuid, new Set(ids)]));
  const before = snap([["b", ["1", "2", "3", "4"]], ["c", []], ["x", []], ["y", []]]);
  const after = snap([["b", ["2", "5"]], ["c", ["9"]], ["n", ["1"]]]);
  const quests = [
    { uuid: "b", status: "active", objectives: [
      o("1", { revealed: true, done: true }),  // ticked: fades
      o("2", { revealed: true }),
      o("3", { revealed: false }),             // hidden again: just goes
      o("5", { revealed: true })               // new: lights up
    ] },                                       // 4 was deleted: just goes
    { uuid: "c", status: "active", objectives: [o("9", { revealed: true })] },
    { uuid: "n", status: "active", objectives: [o("1", { revealed: true })] },
    { uuid: "x", status: "completed", objectives: [] },
    { uuid: "y", status: "hidden", objectives: [] }
  ];
  const { fresh, done } = trackerChanges(before, after, quests);
  assert.deepEqual(fresh, ["b/5", "c/9", "n"]);
  assert.deepEqual(done, ["b/1", "x"]);
  assert.deepEqual(trackerChanges(null, after, quests), { fresh: [], done: [] });
});

test("events: a visible quest becomes urgent", () => {
  const before = { status: "active", urgent: false, objectives: [] };
  assert.deepEqual(questEvents(before, { ...before, urgent: true }), [{ kind: "urgent" }]);
  assert.deepEqual(questEvents({ ...before, urgent: true }, { ...before, urgent: true }), []);
  assert.deepEqual(questEvents({ ...before, status: "hidden" }, { ...before, urgent: true }), [{ kind: "revealed" }]);
});

test("objectives: add, remove, move, toggle", () => {
  let list = [o("a"), o("b")];
  list = addObjective(list, "c");
  assert.deepEqual(list.map(x => x.id), ["a", "b", "c"]);
  assert.deepEqual(list[2], { id: "c", text: "", revealed: false, done: false, optional: false, sub: false, after: [] });
  assert.deepEqual(moveObjective(list, "c", -1).map(x => x.id), ["a", "c", "b"]);
  assert.deepEqual(moveObjective(list, "a", -1).map(x => x.id), ["a", "b", "c"]);
  assert.deepEqual(moveObjective(list, "c", 1).map(x => x.id), ["a", "b", "c"]);
  assert.deepEqual(removeObjective(list, "b").map(x => x.id), ["a", "c"]);
  assert.equal(toggleObjective(list, "b", "done")[1].done, true);
  assert.equal(list[1].done, false, "original list stays untouched");
});

test("events: revealing a quest is one message", () => {
  const before = { status: "hidden", objectives: [o("a")] };
  const after = { status: "active", objectives: [o("a", { revealed: true })] };
  assert.deepEqual(questEvents(before, after), [{ kind: "revealed" }]);
});

test("events: nothing while the quest is hidden", () => {
  const before = { status: "hidden", objectives: [o("a")] };
  const after = { status: "hidden", objectives: [o("a", { revealed: true, done: true })] };
  assert.deepEqual(questEvents(before, after), []);
});

test("events: new objective, objective done, quest closed", () => {
  const before = { status: "active", objectives: [o("a", { revealed: true }), o("b")] };
  const after = {
    status: "completed",
    objectives: [o("a", { revealed: true, done: true }), o("b", { revealed: true })]
  };
  assert.deepEqual(questEvents(before, after), [
    { kind: "objective-done", ref: "a", text: "Objective a" },
    { kind: "objective-revealed", ref: "b", text: "Objective b" },
    { kind: "closed", status: "completed" }
  ]);
});

test("events: editing text or unticking is silent", () => {
  const before = { status: "active", objectives: [o("a", { revealed: true, done: true })] };
  const after = { status: "active", objectives: [o("a", { revealed: true, done: false, text: "Changed" })] };
  assert.deepEqual(questEvents(before, after), []);
});

test("events: reopening a closed quest is silent", () => {
  assert.deepEqual(questEvents({ status: "failed", objectives: [] }, { status: "active", objectives: [] }), []);
});

const clue = (id, conclusion, extra = {}) => ({ ...blankClue(id, conclusion), text: `Clue ${id}`, ...extra });

test("clues: grouped by conclusion with counts, fewer than three is flagged", () => {
  const conclusions = [{ id: "k1", text: "The trader is a Gutter" }, { id: "k2", text: "" }];
  const clues = [
    clue("a", "k1", { found: true }), clue("b", "k2"), clue("c", "k1"), clue("d", "k1", { found: true }), clue("x", "gone", { found: true })
  ];
  const groups = clueGroups(conclusions, clues);
  assert.deepEqual(groups.map(g => [g.id, g.clues.map(c => c.id), g.found, g.total, g.few]), [
    ["k1", ["a", "c", "d"], 2, 3, false],
    ["k2", ["b"], 0, 1, true]
  ]);
  // Players: found clues of existing conclusions only.
  assert.deepEqual(foundClues(conclusions, clues).map(c => c.id), ["a", "d"]);
});

test("clues: a conclusion goes together with its clues; entries can be patched", () => {
  const state = { conclusions: [blankConclusion("k1"), blankConclusion("k2")], clues: [clue("a", "k1"), clue("b", "k2")] };
  const after = removeConclusion(state, "k1");
  assert.deepEqual(after.conclusions.map(c => c.id), ["k2"]);
  assert.deepEqual(after.clues.map(c => c.id), ["b"]);
  const patched = patchById(state.clues, "b", { uuid: "JournalEntry.x.JournalEntryPage.y", name: "Disc" });
  assert.equal(patched[1].name, "Disc");
  assert.equal(state.clues[1].name, "", "original list stays untouched");
  assert.equal(clueLabel({ text: " ", name: "Disc" }), "Disc");
});

test("events: a found clue is announced, with the link name if it has no text", () => {
  const conclusions = [{ id: "k1" }];
  const before = { status: "active", objectives: [], conclusions, clues: [clue("a", "k1"), clue("b", "k1", { text: "", name: "Disc 7" })] };
  const after = { ...before, clues: [clue("a", "k1", { found: true }), clue("b", "k1", { text: "", name: "Disc 7", found: true })] };
  assert.deepEqual(questEvents(before, after), [{ kind: "clue", ref: "a", text: "Clue a" }, { kind: "clue", ref: "b", text: "Disc 7" }]);
  assert.deepEqual(questEvents(after, before), [], "unticking is silent");
  assert.deepEqual(questEvents({ ...before, status: "hidden" }, { ...after, status: "hidden" }), [], "silent while hidden");
});

test("rewards: anything to hand out, same item twice adds one", () => {
  const none = { items: [], currency: { coins: 0, handfuls: 0, bags: 0, chests: 0 }, text: " " };
  assert.equal(hasRewards(none), false);
  assert.equal(hasRewards({ ...none, text: "Stormy owes you" }), true);
  assert.equal(hasRewards({ ...none, currency: { ...none.currency, bags: 2 } }), true);
  let items = addRewardItem([], { id: "r1", uuid: "Item.stim", name: "Health Stim" });
  items = addRewardItem(items, { id: "r2", uuid: "Item.stim", name: "Health Stim" });
  assert.deepEqual(items, [{ id: "r1", uuid: "Item.stim", name: "Health Stim", quantity: 2 }]);
  assert.equal(itemLabel(items[0]), "Health Stim ×2");
  assert.equal(itemLabel({ name: "Key", quantity: 1 }), "Key");
});

test("rewards: split evenly, the rest goes to the party or else the first character", () => {
  assert.deepEqual(splitAmount(7, 3), { each: 2, rest: 1 });
  assert.deepEqual(splitAmount(5, 0), { each: 0, rest: 5 });
  const rewards = {
    items: [{ id: "r1", name: "Stim", quantity: 2 }, { id: "r2", name: "Key", quantity: 1 }],
    currency: { coins: 7, handfuls: 2, bags: 0, chests: 0 }
  };
  const choices = { items: { r1: "kas", r2: "party" }, currency: { coins: "split", handfuls: "vanya" } };
  const plan = rewardPlan(rewards, choices, { party: "party", characters: ["kas", "vanya", "drau"] });
  assert.deepEqual([...plan.keys()], ["kas", "party", "vanya", "drau"]);
  assert.deepEqual(plan.get("kas"), { items: [rewards.items[0]], currency: { coins: 2 } });
  assert.deepEqual(plan.get("party"), { items: [rewards.items[1]], currency: { coins: 1 } });
  assert.deepEqual(plan.get("vanya").currency, { coins: 2, handfuls: 2 });
  const noParty = rewardPlan({ items: [], currency: { coins: 7 } }, { currency: { coins: "split" } }, { characters: ["a", "b"] });
  assert.deepEqual(plan.get("drau").currency, { coins: 2 });
  assert.deepEqual(noParty.get("a").currency, { coins: 4 });
  assert.deepEqual(noParty.get("b").currency, { coins: 3 });
  const labels = [{ key: "coins", label: "Bits" }, { key: "handfuls", label: "Bytes" }];
  assert.equal(currencyLabel({ handfuls: 2, coins: 3 }, labels), "3 Bits, 2 Bytes");
});

test("rewards: split only if every character gets one; the plan as lines", () => {
  assert.equal(canSplit(1, 4), false, "1 Bit among 4 characters");
  assert.equal(canSplit(4, 4), true);
  assert.equal(canSplit(5, 1), false, "one character: just pick them");
  const rewards = { items: [{ id: "r1", name: "Gear", quantity: 1 }], currency: { coins: 1, handfuls: 0 } };
  const plan = rewardPlan(rewards, { items: { r1: "vanya" }, currency: { coins: "vanya" } }, { party: "party", characters: ["vanya", "kas"] });
  const names = { vanya: "Vanya", party: "Party" };
  const labels = [{ key: "coins", label: "Bits" }, { key: "handfuls", label: "Bytes" }];
  assert.deepEqual(planLines(plan, id => names[id], labels), [{ actor: "Vanya", text: "Gear, 1 Bits" }]);
  const toParty = rewardPlan(rewards, { items: { r1: "vanya" }, currency: { coins: "party" } }, { party: "party", characters: ["vanya"] });
  assert.deepEqual(planLines(toParty, id => names[id], labels), [{ actor: "Vanya", text: "Gear" }, { actor: "Party", text: "1 Bits" }]);
});

test("follow-ups: due once their session has come, until done", () => {
  const f = (id, session, done = false) => ({ ...blankFollowUp(id, session), done });
  const list = [f("a", 7), f("b", 5), f("c", 9), f("d", null), f("e", 4, true)];
  assert.equal(isDue(list[0], 0), false, "no session number set yet");
  assert.deepEqual(dueFollowUps(list, 7).map(x => x.id), ["b", "a"], "oldest first");
  assert.deepEqual(upcomingFollowUps(list, 7).map(x => x.id), ["c", "d"], "without a number last");
  assert.deepEqual(dueFollowUps(list, 0), []);
  assert.deepEqual(upcomingFollowUps(list, 0).map(x => x.id), ["b", "a", "c", "d"]);
});

test("journals that only hold quests stay out of the sidebar", () => {
  const quest = "motherboard-quest-log.quest";
  assert.equal(isQuestJournal([quest, quest]), true);
  assert.equal(isQuestJournal([quest, "text"]), false, "mixed journals stay visible");
  assert.equal(isQuestJournal([]), false, "an empty journal of the GM stays visible");
  assert.equal(isQuestJournal([], true), true, "the module's own journal, even when empty");
});

test("text helpers", () => {
  assert.equal(escapeHtml(`<b>"Rost" & 'Mast'</b>`), "&lt;b&gt;&quot;Rost&quot; &amp; &#39;Mast&#39;&lt;/b&gt;");
  assert.equal(plainToHtml("  Line one\nLine <two>\r\nthree "), "Line one<br>Line &lt;two&gt;<br>three");
  assert.equal(plainLabel("Talk to @UUID[Actor.abc]{Stormy} at @UUID[JournalEntry.xyz]"), "Talk to Stormy at JournalEntry.xyz");
});

test("quest tabs: Overview always, Clues and GM only with content; the last one stays open", () => {
  assert.deepEqual(questTabs({}), { ids: ["overview"], active: "overview" });
  assert.deepEqual(questTabs({ clues: true, gm: true }).ids, ["overview", "clues", "gm"]);
  assert.deepEqual(questTabs({ clues: true, log: true, gm: true }).ids, ["overview", "clues", "log", "gm"]);
  assert.equal(questTabs({ log: true }, "log").active, "log");
  assert.equal(questTabs({ clues: true }, "clues").active, "clues");
  // The saved tab is gone (no clues any more): back to Overview.
  assert.equal(questTabs({ gm: true }, "clues").active, "overview");
  // Nothing in Overview: the next tab with something in it.
  assert.equal(questTabs({ overview: false, clues: true }).active, "clues");
  assert.equal(questTabs({ overview: false }).active, "overview");
});

test("reward items: players only see the revealed ones before the hand-out", () => {
  const items = [{ id: "a", name: "Stim", revealed: true }, { id: "b", name: "Coil", revealed: false }, { id: "c", name: "Old" }];
  assert.deepEqual(rewardItemsFor(items).map(i => i.id), ["a"]);
  assert.equal(rewardItemsFor(items)[0].hidden, false);
  // The GM sees all of them, the hidden ones marked (also old items without the field).
  assert.deepEqual(rewardItemsFor(items, true).map(i => [i.id, i.hidden]), [["a", false], ["b", true], ["c", true]]);
  assert.deepEqual(rewardItemsFor(), []);
});

test("log: the players' events, plus the hand-out", () => {
  const base = { status: "active", urgent: false, objectives: [o("a", { revealed: true })], conclusions: [], clues: [], handedOut: false, received: [] };
  // Nothing changed: nothing to log.
  assert.deepEqual(logEvents(base, base), []);
  // An objective done and the rewards handed out in one go.
  const after = { ...base, status: "completed", objectives: [o("a", { revealed: true, done: true })], handedOut: true,
    received: [{ actor: "Kael", text: "Health Stim ×2" }, { actor: "Sable", text: "12 Bytes" }] };
  assert.deepEqual(logEvents(base, after), [
    { kind: "objective-done", ref: "a", text: "Objective a" },
    { kind: "closed", status: "completed" },
    { kind: "rewards", text: "Kael: Health Stim ×2; Sable: 12 Bytes" }
  ]);
  // A hidden quest logs nothing, not even a hand-out.
  assert.deepEqual(logEvents({ ...base, status: "hidden" }, { ...base, status: "hidden", handedOut: true }), []);
  // Revealing the quest: one entry, plus what the players see of it from then on.
  assert.deepEqual(logEvents({ ...base, status: "hidden" }, base), [{ kind: "revealed" }, { kind: "objective-revealed", ref: "a", text: "Objective a" }]);
});

test("log entries: plain text, the session, an id each", () => {
  let n = 0;
  const entries = logEntries(
    [{ kind: "clue", ref: "k1", text: "@UUID[Actor.x]{Rook} lied" }, { kind: "closed", status: "failed" }],
    { session: 5, time: 1000, id: () => `id${++n}` }
  );
  assert.deepEqual(entries, [
    { id: "id1", kind: "clue", ref: "k1", text: "Rook lied", status: "", session: 5, time: 1000 },
    { id: "id2", kind: "closed", ref: "", text: "", status: "failed", session: 5, time: 1000 }
  ]);
  // No session number yet: 0.
  assert.equal(logEntries([{ kind: "urgent" }], { id: () => "x" })[0].session, 0);
});

test("log by session: newest session first, entries in order, no session last", () => {
  const e = (id, session, time) => ({ id, session, time });
  const groups = logBySession([e("a", 4, 30), e("b", 5, 50), e("c", 0, 1), e("d", 4, 10), e("f", 5, 40)]);
  assert.deepEqual(groups.map(g => [g.session, g.entries.map(x => x.id)]), [[5, ["f", "b"]], [4, ["d", "a"]], [0, ["c"]]]);
  assert.deepEqual(logBySession(), []);
});

test("chronicle: by session, then by quest in the order they came up", () => {
  const e = (id, session, time) => ({ id, session, time });
  const quests = [
    { uuid: "bake", name: "Die stumme Bake", log: [e("b1", 4, 10), e("b2", 5, 60), e("b3", 5, 70)] },
    { uuid: "lied", name: "Ein Lied", log: [e("l1", 5, 50), e("l2", 0, 1)] },
    { uuid: "none", name: "Empty", log: [] }
  ];
  const groups = chronicle(quests);
  assert.deepEqual(groups.map(g => [g.session, g.quests.map(q => [q.uuid, q.entries.map(x => x.id)])]), [
    [5, [["lied", ["l1"]], ["bake", ["b2", "b3"]]]],
    [4, [["bake", ["b1"]]]],
    [0, [["lied", ["l2"]]]]
  ]);
  // One quest only.
  assert.deepEqual(chronicle(quests, "bake").map(g => g.session), [5, 4]);
  assert.deepEqual(chronicle(quests, "gone"), []);
  assert.deepEqual(chronicle(), []);
});

test("log undo: taking something back names the entry to remove", () => {
  const k = [{ id: "k1" }];
  const base = { status: "active", urgent: true, objectives: [o("a", { revealed: true, done: true }), o("b", { revealed: true })],
    conclusions: k, clues: [clue("c", "k1", { found: true })], handedOut: true, received: [] };
  // An objective unticked, a clue unticked, the hand-out reset.
  assert.deepEqual(logUndos(base, { ...base, objectives: [o("a", { revealed: true }), o("b", { revealed: true })],
    clues: [clue("c", "k1")], handedOut: false }), [
    { kind: "objective-done", ref: "a", text: "Objective a" },
    { kind: "clue", ref: "c", text: "Clue c" },
    { kind: "rewards" }
  ]);
  // An objective hidden again: its "new" and its "done" entry.
  assert.deepEqual(logUndos(base, { ...base, objectives: [o("a", { done: true }), o("b", { revealed: true })] }).map(u => u.kind),
    ["objective-revealed", "objective-done"]);
  // Urgent switched off by hand - but not when another quest takes it over, nor when the quest closes.
  assert.deepEqual(logUndos(base, { ...base, urgent: false }), [{ kind: "urgent" }]);
  assert.deepEqual(logUndos(base, { ...base, urgent: false }, { urgentMoved: true }), []);
  assert.deepEqual(logUndos(base, { ...base, status: "completed", urgent: false }), []);
  // Reopened, or hidden again.
  assert.deepEqual(logUndos({ ...base, status: "failed" }, base), [{ kind: "closed", status: "failed" }]);
  assert.deepEqual(logUndos(base, { ...base, status: "hidden" }).map(u => u.kind), ["revealed"]);
  // A deleted objective or clue is no undo.
  assert.deepEqual(logUndos(base, { ...base, objectives: [o("b", { revealed: true })], clues: [] }), []);
  assert.deepEqual(logUndos(base, base), []);
});

test("log undo: the newest matching entry goes, by ref - older entries without one by their text", () => {
  const log = [
    { id: "1", kind: "objective-done", ref: "a", text: "Objective a", time: 10 },
    { id: "2", kind: "objective-done", ref: "a", text: "Objective a", time: 30 },
    { id: "3", kind: "objective-done", ref: "b", text: "Objective b", time: 40 },
    { id: "4", kind: "clue", ref: "", text: "Rook lied", time: 5 },
    { id: "5", kind: "closed", status: "completed", time: 50 }
  ];
  const ids = undos => removeUndone(log, undos).map(e => e.id);
  assert.deepEqual(ids([{ kind: "objective-done", ref: "a", text: "Objective a" }]), ["1", "3", "4", "5"]);
  assert.deepEqual(ids([{ kind: "clue", ref: "k9", text: "@UUID[Actor.x]{Rook} lied" }]), ["1", "2", "3", "5"]);
  assert.deepEqual(ids([{ kind: "closed", status: "failed" }]), ["1", "2", "3", "4", "5"], "another status stays");
  assert.deepEqual(ids([{ kind: "closed", status: "completed" }]), ["1", "2", "3", "4"]);
  assert.deepEqual(ids([{ kind: "urgent" }]), ["1", "2", "3", "4", "5"], "nothing to remove");
  assert.equal(log.length, 5, "the log itself stays untouched");
});

test("chronicle as Markdown: a heading per session and quest, a line per entry", () => {
  const sessions = [
    { title: "Session 5", quests: [
      { name: "Ein Lied", entries: [{ label: "Clue found", text: "Ein Notenblatt." }] },
      { name: "Die stumme Bake", entries: [{ label: "Objective complete", text: "Mit Rook sprechen" }, { label: "Marked urgent", text: "" }] }
    ] },
    { title: "No session", quests: [{ name: "Ein Lied", entries: [{ label: "New quest" }] }] }
  ];
  assert.equal(chronicleMarkdown(sessions), [
    "## Session 5", "", "### Ein Lied", "- Clue found: Ein Notenblatt.", "", "### Die stumme Bake",
    "- Objective complete: Mit Rook sprechen", "- Marked urgent", "", "## No session", "", "### Ein Lied", "- New quest", ""
  ].join("\n"));
  assert.equal(chronicleMarkdown([]), "");
});

test("objectives in order: revealed once all it waits for are done; several can wait for one", () => {
  const before = [o("a", { revealed: true }), o("b", { revealed: true }), o("c", { after: ["a"] }), o("d", { after: ["a", "b"] })];
  const aDone = chainObjectives(before, [o("a", { revealed: true, done: true }), ...before.slice(1)]);
  assert.deepEqual(aDone.map(x => x.revealed), [true, true, true, false], "C comes, D still waits for B");
  const bDone = chainObjectives(aDone, [aDone[0], o("b", { revealed: true, done: true }), ...aDone.slice(2)]);
  assert.deepEqual(bDone.map(x => x.revealed), [true, true, true, true]);
  // Several wait for one.
  const fan = [o("a", { revealed: true }), o("b", { after: ["a"] }), o("c", { after: ["a"] })];
  assert.deepEqual(chainObjectives(fan, [o("a", { revealed: true, done: true }), ...fan.slice(1)]).map(x => x.revealed), [true, true, true]);
  // Nothing changed, no links, or a link to an objective below: null.
  assert.equal(chainObjectives(before, before), null);
  assert.equal(chainObjectives([o("a", { revealed: true })], [o("a", { revealed: true, done: true }), o("b")]), null);
  assert.equal(chainObjectives([o("a", { after: ["b"] }), o("b", { revealed: true })],
    [o("a", { after: ["b"] }), o("b", { revealed: true, done: true })]), null);
});

test("objectives in order: taking one back hides and unticks the whole chain below", () => {
  const full = [o("a", { revealed: true, done: true }), o("b", { after: ["a"], revealed: true, done: true }), o("c", { after: ["b"], revealed: true, done: true })];
  const undone = chainObjectives(full, [o("a", { revealed: true }), ...full.slice(1)]);
  assert.deepEqual(undone.map(x => x.revealed), [true, false, false]);
  assert.deepEqual(undone.map(x => x.done), [false, false, false], "back to the start");
  // Done again: only the next step comes back, open.
  const again = chainObjectives(undone, [o("a", { revealed: true, done: true }), ...undone.slice(1)]);
  assert.deepEqual(again.map(x => x.revealed), [true, true, false]);
  assert.deepEqual(again.map(x => x.done), [true, false, false]);
  // A hidden objective ticked done is no trigger; revealing it is.
  const hiddenDone = [o("a", { done: true }), o("b", { after: ["a"] })];
  assert.equal(chainObjectives([o("a"), hiddenDone[1]], hiddenDone), null);
  assert.equal(chainObjectives(hiddenDone, [o("a", { done: true, revealed: true }), hiddenDone[1]])[1].revealed, true);
  // Hidden again by hand while A stays done: stays hidden. A new link under a done one waits for the GM.
  const state = [o("a", { revealed: true, done: true }), o("b", { after: ["a"], revealed: true })];
  assert.equal(chainObjectives(state, [state[0], o("b", { after: ["a"] })]), null);
  assert.equal(chainObjectives([state[0], o("n")], [state[0], o("n", { after: ["a"] })]), null);
  assert.equal(full[1].revealed, true, "input untouched");
});

test("objectives in order: links are toggled, waitsFor only counts objectives above, old chain ticks carry over", () => {
  const list = [o("a"), o("b"), o("c", { after: ["a"] })];
  assert.deepEqual(toggleAfter(list, "c", "b")[2].after, ["a", "b"]);
  assert.deepEqual(toggleAfter(list, "c", "a")[2].after, []);
  assert.deepEqual(waitsFor([o("a", { after: ["b"] }), o("b"), o("c", { after: ["a", "x"] })], 2).map(x => x.id), ["a"]);
  assert.equal(waitsFor([o("a", { after: ["b"] }), o("b")], 0).length, 0);
  const old = [{ ...o("a"), chained: true }, { ...o("b"), chained: true }, { ...o("c"), chained: false }];
  const migrated = migrateChained(old);
  assert.deepEqual(migrated.map(x => x.after), [undefined, ["a"], undefined]);
  assert.ok(migrated.every(x => !("chained" in x)));
  const current = [o("a"), o("b", { after: ["a"] })];
  assert.deepEqual(migrateChained(current), current);
});

test("events: an objective revealed done (a chain coming back) is logged as new and done", () => {
  const before = { status: "active", objectives: [o("a", { done: true })], conclusions: [], clues: [] };
  const after = { ...before, objectives: [o("a", { done: true, revealed: true })] };
  assert.deepEqual(questEvents(before, after).map(e => e.kind), ["objective-revealed", "objective-done"]);
});

test("log: a quest revealed brings what the players see of it; hidden again, that goes with it", () => {
  const k = [{ id: "k1" }];
  const hidden = { status: "hidden", urgent: true, objectives: [o("a", { revealed: true, done: true }), o("b", { revealed: true }), o("c")],
    conclusions: k, clues: [clue("x", "k1", { found: true }), clue("y", "k1")] };
  assert.deepEqual(logEvents(hidden, { ...hidden, status: "active" }).map(e => e.kind + (e.ref ? ":" + e.ref : "")),
    ["revealed", "urgent", "objective-revealed:a", "objective-done:a", "objective-revealed:b", "clue:x"]);
  assert.deepEqual(logEvents(hidden, { ...hidden, status: "completed", urgent: false }).map(e => e.kind).slice(-1), ["closed"]);
  assert.deepEqual(questEvents(hidden, { ...hidden, status: "active" }), [{ kind: "revealed" }], "still one announcement");
  // Hidden again: the reveal and everything from that moment goes; later entries stay.
  const log = [
    { id: "1", kind: "revealed", time: 100 }, { id: "2", kind: "objective-revealed", ref: "a", time: 100 },
    { id: "3", kind: "clue", ref: "x", time: 100 }, { id: "4", kind: "objective-done", ref: "b", time: 200 }
  ];
  assert.deepEqual(removeUndone(log, [{ kind: "revealed" }]).map(e => e.id), ["4"]);
});

/* Sub-objectives */

const s = (id, extra = {}) => o(id, { sub: true, ...extra });

test("sub-objectives: belong to the nearest main objective above", () => {
  const list = [o("a"), s("a1"), s("a2", { optional: true }), o("b"), s("b1", { optional: true }), o("c")];
  assert.deepEqual(list.map((x, i) => mainIndex(list, i)), [-1, 0, 0, -1, 3, -1]);
  assert.deepEqual(subsOf(list, 0).map(x => x.id), ["a1", "a2"]);
  assert.deepEqual(subsOf(list, 5), []);
  // Done by itself only with required sub-objectives
  assert.deepEqual(list.map((x, i) => doneBySubs(list, i)), [true, false, false, false, false, false]);
});

test("sub-objectives: players see them only with their main objective; progress counts main ones", () => {
  const list = [o("a", { revealed: false }), s("a1", { revealed: true }), o("b", { revealed: true, done: true }), s("b1", { revealed: true, done: true })];
  assert.deepEqual(seenObjectives(list).map(x => x.revealed), [false, false, true, true]);
  assert.deepEqual(visibleObjectives(list, false).map(x => x.id), ["b", "b1"]);
  assert.deepEqual(progress(list, false), { done: 1, total: 1 });
  assert.deepEqual(progress(list, true), { done: 1, total: 2 });
  assert.equal(seenObjectives(list)[3], list[3], "unchanged ones stay the same object");
});

test("sub-objectives: indent and outdent, never the first", () => {
  const list = [o("a"), o("b")];
  assert.deepEqual(toggleSub(list, "b").map(x => Boolean(x.sub)), [false, true]);
  assert.deepEqual(toggleSub(toggleSub(list, "b"), "b").map(x => Boolean(x.sub)), [false, false]);
  assert.deepEqual(toggleSub(list, "a").map(x => Boolean(x.sub)), [false, false]);
});

test("sub-objectives: a main objective moves with its own, a sub-objective one place", () => {
  const list = [o("a"), s("a1"), o("b"), s("b1"), s("b2"), o("c")];
  const ids = l => l.map(x => x.id);
  assert.deepEqual(ids(moveObjective(list, "b", -1)), ["b", "b1", "b2", "a", "a1", "c"]);
  assert.deepEqual(ids(moveObjective(list, "a", 1)), ["b", "b1", "b2", "a", "a1", "c"]);
  assert.deepEqual(ids(moveObjective(list, "b", 1)), ["a", "a1", "c", "b", "b1", "b2"]);
  assert.deepEqual(ids(moveObjective(list, "c", 1)), ids(list));
  assert.deepEqual(ids(moveObjective(list, "a", -1)), ids(list));
  // A sub-objective moves one place - under another main objective, but never to the top
  assert.deepEqual(ids(moveObjective(list, "b1", -1)), ["a", "a1", "b1", "b", "b2", "c"]);
  assert.deepEqual(ids(moveObjective(list, "a1", -1)), ids(list));
});

test("sub-objectives: the main objective is done as its required ones are, and undone again", () => {
  const before = [o("a", { revealed: true }), s("a1", { revealed: true, done: true }), s("a2", { revealed: true }), s("a3", { revealed: true, optional: true })];
  const done = orderObjectives(before, [before[0], before[1], { ...before[2], done: true }, before[3]]);
  assert.deepEqual(done.map(x => x.done), [true, true, true, false], "the optional one doesn't hold it up");
  const undone = orderObjectives(done, [done[0], { ...done[1], done: false }, done[2], done[3]]);
  assert.deepEqual(undone.map(x => x.done), [false, false, true, false]);
  // Its own tick can't overrule them (a form without the box sends it as not done)
  assert.equal(orderObjectives(done, [{ ...done[0], done: false }, ...done.slice(1)])[0].done, true);
  assert.equal(orderObjectives(done, done), null);
});

test("sub-objectives: revealing one brings its main objective; the first can't be one", () => {
  const before = [o("a"), s("a1")];
  assert.deepEqual(orderObjectives(before, [before[0], { ...before[1], revealed: true }]).map(x => x.revealed), [true, true]);
  // A main objective hidden by hand stays hidden
  const shown = [o("a", { revealed: true }), s("a1", { revealed: true })];
  assert.equal(orderObjectives(shown, [{ ...shown[0], revealed: false }, shown[1]]), null);
  assert.deepEqual(orderObjectives([], [s("x"), o("y")]).map(x => Boolean(x.sub)), [false, false]);
});

test("sub-objectives with the chain: a main one done by its own reveals what waits for it; taken back, all goes", () => {
  const before = [o("a", { revealed: true }), s("a1", { revealed: true }), o("b", { after: ["a"] }), s("b1", { after: ["a1"] })];
  const done = orderObjectives(before, [before[0], { ...before[1], done: true }, ...before.slice(2)]);
  assert.deepEqual(done.map(x => [x.revealed, x.done]), [[true, true], [true, true], [true, false], [true, false]]);
  // b done through b1; then a1 taken back: a undone, b hidden and unticked with b1
  const bDone = orderObjectives(done, [...done.slice(0, 3), { ...done[3], done: true }]);
  assert.deepEqual(bDone.map(x => x.done), [true, true, true, true]);
  const back = orderObjectives(bDone, [bDone[0], { ...bDone[1], done: false }, ...bDone.slice(2)]);
  assert.deepEqual(back.map(x => [x.revealed, x.done]), [[true, false], [true, false], [false, false], [false, false]]);
});

test("sub-objectives on the tracker: indented, gone with a done main objective", () => {
  const quests = [{ uuid: "q", name: "Q", status: "active", objectives: [
    o("a", { revealed: true, done: true }), s("a1", { revealed: true, optional: true }),
    o("b", { revealed: true }), s("b1", { revealed: true }), s("b2", { revealed: true, done: true })
  ] }];
  assert.deepEqual(trackerQuests(quests)[0].objectives.map(x => [x.id, x.sub]), [["b", false], ["b1", true]]);
});

/* Next quests */

test("next quests: a row goes off at its end", () => {
  assert.deepEqual(blankNext("n"), { id: "n", quest: "", when: "completed" });
  assert.equal(nextFires("completed", "completed"), true);
  assert.equal(nextFires("completed", "failed"), false);
  assert.equal(nextFires("failed", "failed"), true);
  assert.deepEqual(["hidden", "active", "completed", "failed", "abandoned"].map(s => nextFires("any", s)), [false, false, true, true, true]);
});

test("next quests: ending reveals, reopening takes back; branches go their own way", () => {
  const next = [{ quest: "B", when: "completed" }, { quest: "C", when: "failed" }, { quest: "D", when: "any" }, { quest: "", when: "any" }];
  assert.deepEqual(nextChanges(next, "active", "completed"), { reveal: ["B", "D"], takeBack: [] });
  assert.deepEqual(nextChanges(next, "completed", "active"), { reveal: [], takeBack: ["B", "D"] });
  // Completed by mistake, then failed: B goes back, C comes, D stays
  assert.deepEqual(nextChanges(next, "completed", "failed"), { reveal: ["C"], takeBack: ["B"] });
  assert.deepEqual(nextChanges(next, "hidden", "active"), { reveal: [], takeBack: [] });
  // The same quest on two rows: what comes, stays
  assert.deepEqual(nextChanges([{ quest: "B", when: "completed" }, { quest: "B", when: "failed" }], "completed", "failed"), { reveal: ["B"], takeBack: [] });
});

test("next quests: taken back only while nothing has happened in it", () => {
  const log = [{ kind: "revealed", ref: "A", time: 100 }, { kind: "objective-revealed", ref: "o1", time: 100 }];
  assert.equal(untouchedSince({ status: "active", log }, "A"), true);
  assert.equal(untouchedSince({ status: "active", log }, "X"), false, "revealed by another quest");
  assert.equal(untouchedSince({ status: "active", log: [log[0], { kind: "revealed" }].map((e, i) => ({ ...e, time: 100 + i })) }, "A"), false, "revealed by hand since");
  assert.equal(untouchedSince({ status: "active", log: [...log, { kind: "clue", ref: "k", time: 200 }] }, "A"), false, "something happened");
  assert.equal(untouchedSince({ status: "completed", log }, "A"), false);
  assert.equal(untouchedSince({ status: "active", log: [] }, "A"), false);
});

/* Objectives that wait for another quest */

test("waiting for a quest: the After entry, read back; one way per quest", () => {
  const uuid = "JournalEntry.j.JournalEntryPage.p";
  assert.equal(questRef(uuid, "failed"), `quest:failed:${uuid}`);
  assert.deepEqual(parseQuestRef(questRef(uuid)), { uuid, when: "completed" });
  assert.equal(parseQuestRef("o1"), null, "an objective id");
  assert.equal(parseQuestRef("quest:later:X"), null, "no such end");
  assert.equal(parseQuestRef("quest:any:"), null);
  assert.deepEqual(questsWaitedFor(o("a", { after: ["o1", questRef("B", "any")] })), [{ uuid: "B", when: "any" }]);
  // Waiting for B to fail instead of to be completed: replaced, not both
  const list = waitForQuest(waitForQuest([o("a", { after: ["o1"] })], "a", "B"), "a", "B", "failed");
  assert.deepEqual(list[0].after, ["o1", questRef("B", "failed")]);
  // A quest entry is no objective above: the objective chain ignores it
  assert.deepEqual(waitsFor([o("o1"), o("a", { after: ["o1", questRef("B")] })], 1).map(x => x.id), ["o1"]);
});

test("waiting for a quest: revealed when it ends that way, hidden and unticked when it is reopened", () => {
  const status = (was, is) => ({ was: uuid => (uuid === "B" ? was : undefined), is: uuid => (uuid === "B" ? is : undefined) });
  const list = [o("o1", { revealed: true, after: [questRef("B")] }), o("o2", { after: [questRef("B")] }), o("o3", { after: ["o2"] })];
  // B is completed
  const on = chainObjectives(list, list, status("active", "completed"));
  assert.deepEqual(on.map(x => x.revealed), [true, true, false]);
  // B fails instead: nothing for "completed"
  assert.equal(chainObjectives(list, list, status("active", "failed")), null);
  // o2 done, so o3 came along; then B is reopened: o1 and o2 hidden and unticked, the chain below with them
  const done = on.map(x => (x.id === "o2" ? { ...x, done: true } : x.id === "o3" ? { ...x, revealed: true } : x));
  const back = chainObjectives(done, done, status("completed", "active"));
  assert.deepEqual(back.map(x => [x.revealed, x.done]), [[false, false], [false, false], [false, false]]);
  // The update that saves it changes nothing more
  assert.equal(orderObjectives(done, back, status("active", "active")), null);
});

test("waiting for a quest and an objective: both have to be met; a gone quest counts for nothing", () => {
  const completed = { was: uuid => (uuid === "B" ? "completed" : undefined), is: uuid => (uuid === "B" ? "completed" : undefined) };
  const before = [o("o1", { revealed: true }), o("o2", { after: ["o1", questRef("B")] })];
  const after = [o("o1", { revealed: true, done: true }), o("o2", { after: ["o1", questRef("B")] })];
  assert.equal(orderObjectives(before, after, completed)[1].revealed, true);
  const active = { was: () => "active", is: () => "active" };
  assert.equal(orderObjectives(before, after, active), null, "B not done yet");
  // Without quest statuses (or B gone) only the objective counts
  assert.equal(orderObjectives(before, after)[1].revealed, true);
  // Only a quest it waits for, and that quest gone: nothing happens
  const lone = [o("o1", { after: [questRef("X")] })];
  assert.equal(chainObjectives(lone, lone, completed), null);
});

/* ---------- Conclusions figured out, conclusions as clues ---------- */

const k = (id, extra = {}) => ({ ...blankConclusion(id), text: `Conclusion ${id}`, ...extra });
const asClue = (id, conclusion, source, extra = {}) => ({ ...blankClue(id, conclusion), source, ...extra });

test("conclusions: figured out once the eye is open and there is a text", () => {
  assert.deepEqual(figuredOut([k("a"), k("b", { revealed: true }), k("c", { revealed: true, text: " " })]).map(c => c.id), ["b"]);
  assert.deepEqual(figuredOut(undefined), []);
});

test("conclusions as clues: found with the text once figured out, and back again", () => {
  const states = { "|a": { shown: true, text: "The mechanic did it" }, "Q2|b": { shown: false, text: "" } };
  const look = (quest, id) => states[`${quest}|${id}`] ?? null;
  const clues = [clue("x", "c"), asClue("y", "c", "a"), asClue("z", "c", "b", { quest: "Q2" }), asClue("w", "c", "gone", { found: true, text: "Old" })];
  const followed = followConclusions(clues, look);
  assert.deepEqual(followed.map(c => [c.id, c.found, c.text]), [
    ["x", false, "Clue x"], ["y", true, "The mechanic did it"], ["z", false, ""], ["w", true, "Old"]
  ]);
  assert.equal(followConclusions(followed, look), null, "nothing left to change");
  states["|a"].shown = false;
  const back = followConclusions(followed, look);
  assert.deepEqual([back[1].found, back[1].text], [false, ""], "the text goes, too");
});

test("conclusions as clues: deleting a conclusion takes this quest's clues it was with it", () => {
  const clues = [clue("x", "b"), asClue("y", "b", "a"), asClue("z", "b", "a", { quest: "Q2" }), clue("w", "a")];
  assert.deepEqual(removeConclusion({ conclusions: [k("a"), k("b")], clues }, "a").clues.map(c => c.id), ["x", "z"]);
});

test("players' board: conclusions figured out with their found clues, the rest loose", () => {
  const conclusions = [k("a", { revealed: true }), k("b")];
  const clues = [
    clue("x", "a", { found: true }), clue("y", "a"), clue("z", "b", { found: true }),
    asClue("w", "b", "a", { found: true, text: "Conclusion a" }), asClue("v", "b", "q", { quest: "Q2", found: true, text: "From elsewhere" })
  ];
  const board = playerBoard(conclusions, clues);
  assert.deepEqual(board.sets.map(s => [s.id, s.clues.map(c => c.id)]), [["a", ["x"]]]);
  assert.deepEqual(board.loose.map(c => c.id), ["z", "v"], "the own conclusion has its card already");
  const both = playerBoard([k("a", { revealed: true }), k("b", { revealed: true })], clues);
  assert.deepEqual(both.sets[1].clues.map(c => c.id), ["z", "w", "v"], "tied to the conclusion it led to");
  assert.deepEqual(both.loose, []);
});

test("events and log: a conclusion figured out, once - and gone when taken back", () => {
  const quest = (conclusions, clues = [], status = "active") => ({ status, objectives: [], conclusions, clues });
  const before = quest([k("a"), k("b")], [asClue("y", "b", "a")]);
  const after = quest([k("a", { revealed: true }), k("b")], [asClue("y", "b", "a", { found: true, text: "Conclusion a" })]);
  const event = { kind: "conclusion", ref: "a", text: "Conclusion a" };
  assert.deepEqual(questEvents(before, after), [event], "not a second time as a clue");
  assert.deepEqual(logUndos(after, before), [event]);
  assert.deepEqual(logUndos(after, quest([k("b")])), [], "deleted: the log keeps it");
  const shown = logEvents({ ...before, status: "hidden" }, after);
  assert.ok(shown.some(e => e.kind === "conclusion"), "a quest revealed brings what the group knows");
});
