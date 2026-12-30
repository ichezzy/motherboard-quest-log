/**
 * Random nets of quests whose objectives, clues, conclusions, texts, countdowns and ends set each other off: a GM
 * clicks around in them - and takes it all back, in any order, by unticking, turning back or deleting. Whatever it was that
 * the clicks set off, everything has to be as it was in the beginning, the logs included. The nets are the
 * same in every run (a seed each), so a failure can be looked at again.
 */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { blankObjective, blankClue, blankConclusion, blankText, countingAfter, seenObjectives, doneBySubs, mainIndex, subsOf, removeConclusion } from "../scripts/logic.mjs";
import { blankCountdown, countdownFor } from "../scripts/countdown-logic.mjs";
import { waitRef, waitsOf, isMet } from "../scripts/waiting-logic.mjs";
import { bar, inTheBar, clearQuests, quest, settled, pages, noDelay } from "./stand-in.mjs";

const { toggle, setStatus } = await import("../scripts/quest-view.mjs");
const { toggleConclusion } = await import("../scripts/conclusions.mjs");
const { toggleText } = await import("../scripts/texts.mjs");
const { turnCountdown, toggleCountdown, removeCountdown } = await import("../scripts/countdowns.mjs");
const { inTurn } = await import("../scripts/queue.mjs");
noDelay();

/** Random numbers that are the same every time (mulberry32). */
function random(seed) {
  return () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Two to four quests; a good half of what is in them waits for one to three things anywhere. */
function build(chance) {
  const int = n => Math.floor(chance() * n);
  const pick = list => list[int(list.length)];
  const several = (n, make) => Array.from({ length: n }, (_, i) => make(i));
  const plan = ["A", "B", "C", "D"].slice(0, 2 + int(3)).map(id => ({ id, objectives: 1 + int(4), clues: int(4), conclusions: 1 + int(2), texts: int(3), countdowns: int(3) }));
  const things = plan.flatMap(p => [
    ...several(p.objectives, i => ["objective", `o${i}`, p.id]), ...several(p.clues, i => ["clue", `k${i}`, p.id]),
    ...several(p.conclusions, i => ["conclusion", `c${i}`, p.id]), ["quest", pick(["completed", "failed", "any"]), p.id],
    ...several(p.countdowns, i => ["countdown", `${p.id}n${i}`, p.id])
  ]);
  const waits = own => (chance() < 0.55 ? [...new Set(several(1 + int(3), () => pick(things)).map(([kind, id, at]) => waitRef(kind, id, at === own ? "" : at)))] : []);
  for (const p of plan) {
    const objectives = several(p.objectives, i => {
      const after = waits(p.id);
      return { ...blankObjective(`o${i}`), text: `o${i}`, after, sub: i > 0 && chance() < 0.3, optional: chance() < 0.2, revealed: !after.length };
    });
    objectives.forEach((o, i) => {
      if (!o.after.length && !o.sub && subsOf(objectives, i).length && chance() < 0.4) o.revealed = false; // hidden, with prepared sub-objectives
      if (o.sub && !objectives[mainIndex(objectives, i)].revealed && chance() < 0.5) o.revealed = false;
    });
    const conclusions = several(p.conclusions, i => ({ ...blankConclusion(`c${i}`), text: `c${i}` }));
    const clues = several(p.clues, i => ({ ...blankClue(`k${i}`, pick(conclusions).id), text: `k${i}`, after: waits(p.id) }));
    if (chance() < 0.4) {
      const from = pick(plan);
      clues.push({ ...blankClue("kx", "c0"), source: `c${int(from.conclusions)}`, quest: from === p ? "" : from.id });
    }
    const countdowns = several(p.countdowns, i => ({
      ...blankCountdown(`${p.id}n${i}`, "n", 1 + int(2)), own: chance() < 0.7, end: chance() < 0.3 ? pick(["failed", "completed"]) : "", revealed: chance() < 0.4
    })).map(row => ({ ...row, name: row.revealed ? "shown" : "hidden" }));
    for (const row of countdowns) bar[row.id] = countdownFor(row);
    quest(p.id, { countdowns, objectives, conclusions, clues, texts: several(p.texts, i => ({ ...blankText(`t${i}`), text: `t${i}`, after: waits(p.id) })) });
  }
  return { int, pick };
}

/** Everything that is open, done or logged, quest by quest; leaves out objectives that are gone by the end. */
const world = (gone = new Set()) => Object.fromEntries(pages.map(({ uuid, system: s }) => [uuid, {
  status: s.status,
  objectives: s.objectives.filter(o => !gone.has(uuid + o.id)).map(o => `${o.id} ${o.revealed} ${o.done}`),
  countdowns: s.countdowns.filter(c => !gone.has(uuid + c.id)).map(c => [c.id, c.current, c.ran, c.revealed, c.ended, bar[c.id]?.progress.current, bar[c.id]?.hidden].join(" ")),
  open: [...s.clues.filter(c => c.found), ...s.conclusions.filter(c => c.revealed), ...s.texts.filter(t => t.revealed)].map(e => e.id),
  log: s.log.map(entry => `${entry.kind} ${entry.ref ?? entry.status ?? ""}`)
}]));

/** Turned in the quest or - if it is there, and nothing else is on its way - in the bar. */
const turn = (page, id, by, calm) => (calm && bar[id] ? inTheBar(all => { all[id].progress.current += by; }) : turnCountdown(page, id, by));

const LISTS = { objective: ["objectives", "done"], clue: ["clues", "found"], conclusion: ["conclusions", "revealed"], text: ["texts", "revealed"] };
const entryOf = (page, kind, id) => page.system[LISTS[kind][0]].find(e => e.id === id);
const click = (page, kind, id) => ({ conclusion: toggleConclusion, text: toggleText })[kind]?.(page, id) ?? toggle(page, LISTS[kind][0], id, LISTS[kind][1]);

/** What a GM could tick or open right now. */
function choices() {
  return pages.flatMap(page => {
    const s = page.system;
    const seen = seenObjectives(s.objectives);
    return [
      ...s.objectives.filter((o, i) => seen[i].revealed && !o.done && !doneBySubs(s.objectives, i)).map(o => [page, "objective", o.id]),
      ...s.clues.filter(c => !c.found && !c.source).map(c => [page, "clue", c.id]),
      ...s.conclusions.filter(c => !c.revealed).map(c => [page, "conclusion", c.id]),
      ...s.texts.filter(t => !t.revealed).map(t => [page, "text", t.id]),
      ...s.countdowns.filter(c => c.current > 0 && (c.own || s.status === "active")).map(c => [page, "countdown", c.id]),
      // Shown from the start, without a log entry: hidden and shown again it would get one
      ...s.countdowns.filter(c => c.name === "hidden" && !c.revealed && (c.own || s.status === "active")).map(c => [page, "eye", c.id]),
      ...(s.status === "active" ? [[page, "status", "completed"], [page, "status", "failed"]] : [])
    ];
  });
}

function remove(page, kind, id) {
  if (kind === "countdown") return removeCountdown(page, id);
  return inTurn(() => {
    const s = structuredClone(page.system);
    return page.update({ system: kind === "conclusion" ? removeConclusion(s, id) : { [LISTS[kind][0]]: s[LISTS[kind][0]].filter(e => e.id !== id) } });
  });
}

/**
 * @param {boolean} quick      no waiting between clicks: the next one comes while the last is still at work
 * @param {boolean} deleting   take most of it back by deleting it
 */
async function play(seed, { quick = false, deleting = false } = {}) {
  clearQuests();
  const chance = random(seed * 7919);
  const { int, pick } = build(chance);
  const start = structuredClone(world());
  const clicks = [];
  const gone = new Set();
  for (let i = 2 + int(6); i > 0 && choices().length; i--) {
    const [page, kind, id] = pick(choices());
    const run = kind === "status" ? setStatus(page, id) : kind === "countdown" ? turn(page, id, -1, !quick && chance() < 0.5)
      : kind === "eye" ? toggleCountdown(page, id) : click(page, kind, id);
    clicks.push([page, kind, id]);
    if (!quick) { await run; await settled(); }
    else if (chance() < 0.3) await run;
  }
  await settled();
  // Open by itself: then everything it waits for has happened.
  for (const page of pages) for (const [list, flag] of [["objectives", "revealed"], ["clues", "found"], ["texts", "revealed"]]) page.system[list].forEach((entry, i) => {
    if (!entry.auto || !entry[flag]) return;
    const after = list === "objectives" ? countingAfter(page.system.objectives, i) : entry.after;
    for (const wait of waitsOf({ after })) assert.notEqual(isMet(wait, pages.find(p => p.uuid === (wait.quest || page.uuid)).system), false, `net ${seed}: ${page.uuid} ${entry.id}`);
  });
  const back = clicks.map(what => [chance(), what]).sort((a, b) => a[0] - b[0]).map(([, what]) => what);
  for (const [page, kind, id] of back) {
    if (kind === "status") await setStatus(page, "active");
    else if (kind === "eye") {
      if (page.system.countdowns.find(c => c.id === id)?.revealed) await toggleCountdown(page, id);
    }
    else if (kind === "countdown") {
      const row = page.system.countdowns.find(c => c.id === id);
      if (row && deleting && row.ran && chance() < 0.7) {
        gone.add(page.uuid + id);
        await remove(page, kind, id);
      } else await turn(page, id, 1, !quick && chance() < 0.5);
    } else {
      const entry = entryOf(page, kind, id);
      if (!entry?.[LISTS[kind][1]]) continue;
      const at = page.system.objectives.indexOf(entry);
      const alone = kind !== "objective" || !(entry.sub || page.system.objectives[at + 1]?.sub);
      if (deleting && kind !== "text" && alone && chance() < 0.7) {
        if (kind === "objective") gone.add(page.uuid + id);
        await remove(page, kind, id);
      } else if (quick) click(page, kind, id);
      else await click(page, kind, id);
    }
    if (!quick || chance() < 0.3) await settled();
  }
  await settled();
  for (const list of Object.values(start)) for (const part of ["objectives", "countdowns"]) {
    list[part] = list[part].filter(o => ![...gone].some(key => start[key[0]] === list && o.startsWith(`${key.slice(1)} `)));
  }
  assert.deepEqual(world(gone), start, `net ${seed}`);
}

beforeEach(clearQuests);

test("random nets: everything taken back, everything as before", async () => {
  for (let seed = 1; seed <= 150; seed++) await play(seed);
});

test("random nets: also with quick clicks, one into the other", async () => {
  for (let seed = 151; seed <= 300; seed++) await play(seed, { quick: true });
  // Its quest closed and the countdown turned at the same moment, while the bar's last change is still on its way
  await play(12159, { quick: true });
});

test("random nets: also by deleting", async () => {
  for (let seed = 301; seed <= 450; seed++) await play(seed, { deleting: true });
});

test("random nets: deleting between quick clicks", async () => {
  for (let seed = 451; seed <= 550; seed++) await play(seed, { deleting: true, quick: true });
});
