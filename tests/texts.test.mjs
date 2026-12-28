/** Prepared texts: revealed by hand or by themselves, logged, taken back - also in secret mode, with the real crypto. */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { blankClue, blankConclusion, blankNext, blankText, excerpt, openTexts, questEvents } from "../scripts/logic.mjs";
import { waitRef, wakeTexts } from "../scripts/waiting-logic.mjs";
import { clearQuests, quest, settled } from "./stand-in.mjs";

const secret = await import("../scripts/secret.mjs");
const { toggleText, textsContext } = await import("../scripts/texts.mjs");
const { toggleConclusion } = await import("../scripts/conclusions.mjs");

const objective = (id, extra = {}) => ({ id, text: id, revealed: true, done: false, optional: false, sub: false, after: [], ...extra });
const text = (id, after = [], extra = {}) => ({ ...blankText(id), text: `Text ${id}`, after, ...extra });
const open = page => openTexts(page.system.texts).map(t => t.id);
const kinds = page => page.system.log.map(entry => entry.kind);
const tick = async (page, id, done) => {
  await page.update({ "system.objectives": structuredClone(page.system.objectives).map(o => (o.id === id ? { ...o, done } : o)) });
  await settled();
};

beforeEach(clearQuests);

test("a long text is cut after a whole word, links read as their label", () => {
  assert.equal(excerpt("Kurz."), "Kurz.");
  assert.equal(excerpt("Der Schacht endet vor einer Tür, hinter der es summt.", 34), "Der Schacht endet vor einer Tür …");
  assert.equal(excerpt("Fragt @UUID[Actor.x]{Rook}\n\nam Tor."), "Fragt Rook am Tor.");
  assert.equal(excerpt("x".repeat(100), 10), `${"x".repeat(10)} …`);
});

test("revealed by hand: announced and logged once; hidden again, the entry goes; editing stays quiet", async () => {
  const a = quest("A", { texts: [text("t1"), text("t2")] });
  await toggleText(a, "t2");
  assert.deepEqual([open(a), a.system.log.map(e => [e.kind, e.ref, e.text])], [["t2"], [["text", "t2", "Text t2"]]]);
  await a.update({ "system.texts": a.system.texts.map(t => ({ ...t, text: `${t.text}, reworded` })) });
  assert.deepEqual(kinds(a), ["text"]);
  await toggleText(a, "t2");
  assert.deepEqual([open(a), kinds(a)], [[], []]);
  const state = texts => ({ status: "active", texts });
  assert.deepEqual(questEvents(state([]), state([text("n", [], { revealed: true, text: " " })])), [], "nothing to read, nothing to tell");
});

test("revealed by itself: an objective here, a clue and the end of a quest elsewhere - and back again", async () => {
  const a = quest("A", { objectives: [objective("o1")], conclusions: [blankConclusion("c")], clues: [{ ...blankClue("k1", "c"), text: "k1", after: [waitRef("objective", "o1")] }],
    texts: [text("t1", [waitRef("objective", "o1")]), text("t2", [waitRef("quest", "completed", "B"), waitRef("objective", "o1")])] });
  const b = quest("B", { texts: [text("t3", [waitRef("clue", "k1", "A")])] });
  await tick(a, "o1", true);
  assert.deepEqual([open(a), open(b)], [["t1"], ["t3"]]);
  assert.deepEqual([kinds(a), kinds(b)], [["objective-done", "clue", "text"], ["text"]]);
  await b.update({ "system.status": "completed" });
  await settled();
  assert.deepEqual(open(a), ["t1", "t2"]);
  await tick(a, "o1", false);
  assert.deepEqual([open(a), open(b), kinds(a)], [[], [], []]);
});

test("what the GM opened stays open; closed by hand, it opens again only if it happens again", async () => {
  const a = quest("A", { objectives: [objective("o1")], texts: [text("t1", [waitRef("objective", "o1")])] });
  await toggleText(a, "t1");
  await tick(a, "o1", true);
  await tick(a, "o1", false);
  assert.deepEqual(open(a), ["t1"]);
  await toggleText(a, "t1");
  await tick(a, "o1", true);
  assert.deepEqual(open(a), ["t1"]);
  await toggleText(a, "t1");
  assert.deepEqual([open(a), a.system.texts[0].auto], [[], false]);
  await a.update({ "system.status": "completed" });
  await settled();
  assert.deepEqual(open(a), []);
});

test("nothing written yet: stays closed, so it isn't out the moment the GM writes it", async () => {
  const a = quest("A", { objectives: [objective("o1")], texts: [text("t1", [waitRef("objective", "o1")], { text: "" }), text("t2", [waitRef("objective", "o1")])] });
  await tick(a, "o1", true);
  assert.deepEqual(a.system.texts.map(t => t.revealed), [false, true]);
  assert.equal(wakeTexts([text("t", ["objective:o1:"])], { was: a.system, is: a.system }), null, "picked afterwards: gives nothing away");
});

test("the next quest comes with the text that waited for the same end, and goes with it", async () => {
  const a = quest("A", { next: [{ ...blankNext("n1"), quest: "B", when: "completed" }] });
  const b = quest("B", { status: "hidden", texts: [text("t1", ["quest:completed:A"])] });
  await a.update({ "system.status": "completed" });
  await settled();
  assert.deepEqual([b.system.status, open(b), kinds(b)], ["active", ["t1"], ["revealed", "text"]]);
  await a.update({ "system.status": "active" });
  await settled();
  assert.deepEqual([b.system.status, open(b), kinds(b)], ["hidden", [], []]);
});

test("what the view shows: players the open ones, the GM all, with an eye and what they wait for", async () => {
  const a = quest("A", { objectives: [objective("o1")], texts: [text("t1", [], { revealed: true }), text("t2", [waitRef("objective", "o1")]), text("t3", [], { text: "" })] });
  const show = async secrets => (await textsContext(a, secrets, async t => t)).map(t => [t.id, t.html, t.eye, Boolean(t.waits)]);
  assert.deepEqual(await show(await secret.openSecrets(a)), [["t1", "Text t1", true, false], ["t2", "Text t2", true, true], ["t3", "", false, false]]);
  game.user.isGM = false;
  try {
    assert.deepEqual(await show(null), [["t1", "Text t1", false, false]]);
  } finally {
    game.user.isGM = true;
  }
});

test("secret mode: encrypted until something reveals it, and again when it is taken back; without the word the GM is told", async () => {
  const store = new Map();
  const plainGet = game.settings.get;
  game.settings.get = (module, key) => store.get(key) ?? plainGet(module, key);
  game.settings.set = async (module, key, value) => store.set(key, value);
  const warnings = [];
  const plainWarn = ui.notifications.warn;
  ui.notifications.warn = msg => warnings.push(msg);
  try {
    await secret.setup("Mast am Rand der Deadband");
    const a = quest("A", { conclusions: [{ ...blankConclusion("c1"), text: "Der Turm sendet" }], objectives: [objective("o1")],
      texts: [text("t1", [waitRef("objective", "o1")]), text("t2", [waitRef("conclusion", "c1")])] });
    await secret.saveSecrets(a, {});
    assert.deepEqual(a.system.texts.map(t => t.text), ["", ""]);
    await tick(a, "o1", true);
    assert.deepEqual(a.system.texts.map(t => [t.revealed, t.text]), [[true, "Text t1"], [false, ""]]);
    assert.deepEqual(a.system.log.map(e => e.text), ["o1", "Text t1"]);
    assert.ok(!JSON.stringify(a.system).includes("Text t2"));
    await toggleConclusion(a, "c1");
    await settled();
    assert.deepEqual(open(a), ["t1", "t2"]);
    assert.equal(a.system.conclusions[0].text, "Der Turm sendet");
    await tick(a, "o1", false);
    assert.deepEqual(a.system.texts.map(t => [t.revealed, t.text]), [[false, ""], [true, "Text t2"]]);
    assert.equal((await secret.openSecrets(a)).texts[0].text, "Text t1", "still there for the GM");

    await secret.forget();
    await tick(a, "o1", true);
    assert.deepEqual([open(a), warnings.length], [["t2"], 1]);
    assert.equal(a.system.objectives[0].done, true, "everything else goes on");
  } finally {
    game.settings.get = plainGet;
    ui.notifications.warn = plainWarn;
  }
});
