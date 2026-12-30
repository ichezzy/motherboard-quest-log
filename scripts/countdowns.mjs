/**
 * Countdowns: a quest's part in Daggerheart's own countdowns (the bar at the top right, a world setting of
 * the system). They are turned in the quest or in the bar, by hand or by Daggerheart's automation - it is
 * always the same countdown. The rules are in countdown-logic.mjs.
 *
 * Daggerheart → quest: whenever the setting changes, one client (the active GM's) brings the quests' copies
 * up to date, change by change. It is a normal update of the quest, so what a countdown sets off - entries
 * that wait for it (waiting.mjs), the log (chronicle.mjs), notices - works as for everything else.
 * Quest → Daggerheart: the client that changes a quest puts its own countdowns into the bar when it becomes
 * active and takes them out when it no longer is (their state stays with the quest), and passes the eye on.
 */
import { PAGE_TYPE } from "./constants.mjs";
import { isClosed, patchById, removeById } from "./logic.mjs";
import {
  COUNTDOWN_ENDS, blankCountdown, isOut, copyOf, isShown, sight, countdownFor, withValues, follow, followAll, inBar, endings, freshCountdowns
} from "./countdown-logic.mjs";
import { allQuests, questViewers } from "./visibility.mjs";
import { inOrder, inTurn } from "./queue.mjs";

/** Called when countdowns come into Daggerheart's bar or leave it (main.mjs redraws the quests). */
export const BAR_CHANGED = "motherboardQuestLogBarChanged";

const L = key => game.i18n.localize(key);
const F = (key, data) => game.i18n.format(key, data);

/* ---------- Daggerheart's countdowns ---------- */

/** Where Daggerheart keeps them: [namespace, key], or null without Daggerheart (or its countdowns). */
function place() {
  const dh = globalThis.CONFIG?.DH;
  const key = dh?.SETTINGS?.gameSettings?.Countdowns;
  return key && game.settings.settings?.has(`${dh.id}.${key}`) ? [dh.id, key] : null;
}

export const hasCountdowns = () => Boolean(place());

/** Daggerheart's countdowns right now, by id (plain data). */
function countdownsNow() {
  const where = place();
  return where ? game.settings.get(...where)?.toObject?.().countdowns ?? {} : {};
}

/**
 * Change Daggerheart's countdowns. Like the system does: all of them are saved as one. mqlOwn: it comes from
 * a quest, so the quests know already who sees what.
 */
export async function changeBar(edit) {
  const where = place();
  if (!where) return;
  const data = game.settings.get(...where).toObject();
  const before = JSON.stringify(data.countdowns);
  edit(data.countdowns);
  if (JSON.stringify(data.countdowns) === before) return;
  await game.settings.set(...where, data, { mqlOwn: true });
}

/* ---------- Daggerheart → quest ---------- */

/** What Daggerheart's countdowns were after each change, until every quest has followed. */
const changes = [];
let latest = {};
let count = 0;
/** Up to which change a quest has followed. */
const followed = new Map();

const viewersOf = system => questViewers(system.characters ?? []);

/** A quest's rows after the changes it hasn't followed yet; null: nothing new for it. */
function catchUp(page, system) {
  let countdowns = null;
  for (const { n, live, before } of changes) {
    if (n <= (followed.get(page.uuid) ?? 0)) continue;
    followed.set(page.uuid, n);
    countdowns = followAll({ status: system.status, countdowns: countdowns ?? system.countdowns }, live, { viewers: viewersOf(system), before }) ?? countdowns;
  }
  return countdowns;
}

function onCountdowns(setting, changed, options) {
  const where = place();
  if (!where || setting.key !== where.join(".")) return;
  const live = countdownsNow();
  const before = latest;
  latest = live;
  if (Object.keys(live).sort().join() !== Object.keys(before).sort().join()) Hooks.callAll(BAR_CHANGED);
  if (!game.user.isActiveGM) return;
  changes.push({ n: ++count, live, before: options?.mqlOwn ? live : before });
  inOrder("Countdowns", async () => {
    try {
      for (const page of allQuests()) {
        if (!page._source.system.countdowns?.length) continue;
        const countdowns = catchUp(page, page._source.system);
        if (countdowns) await page.update({ system: { countdowns } });
      }
    } finally {
      changes.shift();
    }
  });
}

/** Everything that has changed while nobody was looking (the module was off, say). */
export function followCountdowns() {
  latest = countdownsNow();
  if (!game.user.isActiveGM) return;
  inOrder("Countdowns", async () => {
    for (const page of allQuests()) {
      const system = page._source.system;
      if (isClosed(system.status)) continue;
      const countdowns = followAll(system, countdownsNow(), { viewers: viewersOf(system), all: true });
      if (countdowns) await page.update({ system: { countdowns } });
    }
  });
}

/* ---------- Quest → Daggerheart ---------- */

/** Quests as they were before the latest update, on the client that changes them. */
const known = new Map();
/** On their way into the bar: not missing there. */
const coming = new Set();
const stateOf = page => {
  const { status, countdowns = [], characters = [] } = page._source.system;
  return foundry.utils.deepClone({ status, countdowns, characters });
};

/**
 * What a change to a quest means for Daggerheart's bar. Decided when it is this one's turn: the quest may
 * have changed again.
 * @param {{put?: string[], take?: string[], show?: string[]}} ids   show: whose eye or audience has changed
 */
function arrange(page, { put = [], take = [], show = [] }, gone = false) {
  for (const id of put) coming.add(id);
  return inOrder("Countdowns", () => changeBar(live => {
    for (const id of put) coming.delete(id);
    const system = page._source.system;
    const viewers = viewersOf(system);
    const wanted = new Set(gone ? [] : inBar(system));
    for (const id of take) if (!wanted.has(id)) delete live[id];
    for (const row of system.countdowns ?? []) {
      if (put.includes(row.id) && wanted.has(row.id) && !live[row.id]) live[row.id] = countdownFor(row, viewers);
      else if (show.includes(row.id) && live[row.id]) Object.assign(live[row.id], sight(row.revealed, viewers, live[row.id].ownership));
    }
  }));
}

/** A quest is gone: its own countdowns leave the bar with it. */
function onDeleted(page, userId) {
  if (page.type !== PAGE_TYPE) return;
  known.delete(page.uuid);
  followed.delete(page.uuid);
  const take = inBar(page._source.system);
  if (take.length && userId === game.user.id) arrange(page, { take }, true);
}

export function registerCountdowns() {
  // First of all hooks (main.mjs): a countdown can end the quest, and everything else follows from that.
  Hooks.on("preUpdateJournalEntryPage", (page, changed, options) => {
    if (page.type !== PAGE_TYPE || !changed.system) return;
    const source = page._source.system;
    const { status, countdowns, characters } = changed.system;
    const byHand = Boolean(status) && status !== source.status;
    if (!byHand && !Array.isArray(countdowns) && !Array.isArray(characters)) return;
    known.set(page.uuid, stateOf(page));
    let rows = countdowns ?? source.countdowns ?? [];
    if (byHand) {
      // The quest closes or opens: with its countdowns as they are at this moment
      rows = catchUp(page, { ...source, status: isClosed(source.status) ? status : source.status, countdowns: rows }) ?? rows;
      if (isClosed(source.status) && !isClosed(status)) rows = followAll({ status, countdowns: rows }, countdownsNow(), { viewers: viewersOf(source), all: true }) ?? rows;
      if (rows !== (countdowns ?? source.countdowns)) changed.system.countdowns = rows;
    }
    Object.assign(changed.system, endings(source, { status: status ?? source.status, countdowns: rows }, { byHand, keep: options?.mqlKeep }));
  });

  Hooks.on("updateJournalEntryPage", (page, changed, options, userId) => {
    const was = known.get(page.uuid);
    if (page.type !== PAGE_TYPE || !was) return;
    const is = stateOf(page);
    known.set(page.uuid, is);
    if (userId !== game.user.id) return;
    const [before, now] = [inBar(was), inBar(is)];
    const eyes = new Map(was.countdowns.map(row => [row.id, row.revealed]));
    const moved = JSON.stringify(was.characters) !== JSON.stringify(is.characters);
    const what = {
      put: now.filter(id => !before.includes(id)),
      take: before.filter(id => !now.includes(id)),
      show: is.countdowns.filter(row => (moved && row.own) || (eyes.has(row.id) && eyes.get(row.id) !== row.revealed)).map(row => row.id)
    };
    if (what.put.length || what.take.length || what.show.length) arrange(page, what);
  });

  // A copy of a quest, and quests that are active from the start
  Hooks.on("preCreateJournalEntryPage", page => {
    if (page.type !== PAGE_TYPE) return;
    const taken = new Set([...Object.keys(countdownsNow()), ...allQuests().flatMap(quest => (quest._source.system.countdowns ?? []).map(row => row.id))]);
    const system = freshCountdowns(page._source.system, taken, () => foundry.utils.randomID());
    if (system) page.updateSource({ system });
  });
  Hooks.on("createJournalEntryPage", (page, options, userId) => {
    if (page.type !== PAGE_TYPE || userId !== game.user.id) return;
    const put = inBar(page._source.system);
    if (put.length) arrange(page, { put });
  });
  Hooks.on("deleteJournalEntryPage", (page, options, userId) => onDeleted(page, userId));
  Hooks.on("deleteJournalEntry", (journal, options, userId) => {
    for (const page of journal.pages) onDeleted(page, userId);
  });

  // A character with personal quests changed hands, or is gone
  const lookAgain = actor => {
    for (const page of allQuests()) {
      const { characters = [], countdowns = [] } = page._source.system;
      const show = characters.includes(actor.uuid) ? countdowns.filter(row => row.own).map(row => row.id) : [];
      if (show.length) arrange(page, { show });
    }
  };
  Hooks.on("updateActor", (actor, changed, options, userId) => {
    if (userId === game.user.id && "ownership" in changed) lookAgain(actor);
  });
  Hooks.on("deleteActor", (actor, options, userId) => {
    if (userId === game.user.id) lookAgain(actor);
  });

  Hooks.on("createSetting", onCountdowns);
  Hooks.on("updateSetting", onCountdowns);
}

/* ---------- What the GM does with them ---------- */

const rowsOf = page => foundry.utils.deepClone(page._source.system.countdowns ?? []);
const save = (page, countdowns, options) => page.update({ system: { countdowns } }, options);

/** Other values for a countdown - in Daggerheart if it is there; that way it is right everywhere. */
async function change(page, id, how) {
  if (!rowsOf(page).some(entry => entry.id === id)) return;
  const live = countdownsNow()[id];
  if (live) await changeBar(all => { all[id] = withValues(all[id], how(copyOf(live))); });
  else {
    // It has just left the bar? What happened there comes first.
    const rows = catchUp(page, page._source.system) ?? rowsOf(page);
    const row = rows.find(entry => entry.id === id);
    const values = how(row);
    const data = values.start === undefined ? row.data : { ...row.data, progress: { ...row.data.progress, startFormula: null } };
    await save(page, patchById(rows, id, follow(row, { ...values, data })));
  }
}

/** Turn it: -1 or 1 (or more). */
export function turnCountdown(page, id, by) {
  if (!game.user.isGM) return;
  return inTurn(() => change(page, id, ({ current, start }) => ({ current: Math.min(Math.max(current + by, 0), start) })));
}

/** Name, current, start or tick. A full countdown stays full with another start. */
export function editCountdown(page, id, values) {
  if (!game.user.isGM) return;
  return inTurn(() => change(page, id, now => {
    if (values.start === undefined) return values.current === undefined ? values : { current: Math.min(Math.max(values.current, 0), now.start) };
    const start = Math.max(1, values.start);
    return { start, current: now.current === now.start ? start : Math.min(now.current, start) };
  }));
}

/** What only the quest knows: its eye (`revealed`), and what the quest does when it runs out (`end`). */
function editRow(page, id, patch) {
  if (!game.user.isGM) return;
  return inTurn(() => save(page, patchById(rowsOf(page), id, patch)));
}

export function toggleCountdown(page, id) {
  return editRow(page, id, { revealed: !page._source.system.countdowns.find(row => row.id === id)?.revealed });
}

export function setCountdownEnd(page, id, end) {
  return editRow(page, id, { end: COUNTDOWN_ENDS.includes(end) ? end : "" });
}

export function addCountdown(page, id) {
  return inTurn(() => save(page, [...rowsOf(page), blankCountdown(id, L("MQL.Countdown.New"))]));
}

/** One that is in Daggerheart already. */
export function linkCountdown(page, id) {
  return inTurn(() => {
    const live = countdownsNow()[id];
    if (!live || rowsOf(page).some(row => row.id === id)) return;
    const copy = copyOf(live);
    return save(page, [...rowsOf(page), { ...blankCountdown(id), ...copy, own: false, revealed: isShown(live, viewersOf(page._source.system)), ran: isOut(copy) ? 1 : 0 }]);
  });
}

/** @param {object} [options]   for the update (mqlKeep: waiting.mjs) */
export function removeCountdown(page, id, options) {
  return inTurn(() => save(page, removeById(rowsOf(page), id), options));
}

/** Someone deleted it in Daggerheart: put it back, as the quest's own. */
export function returnCountdown(page, id) {
  if (rowsOf(page).find(row => row.id === id)?.own) return arrange(page, { put: [id] });
  return editRow(page, id, { own: true });
}

/* ---------- Showing them ---------- */

/** What makes a countdown tick, in Daggerheart's words. "custom" is its word for by hand. */
function ticks() {
  const types = globalThis.CONFIG?.DH?.GENERAL?.countdownProgressionTypes ?? {};
  const list = Object.entries(types).filter(([value]) => value !== "custom").map(([value, type]) => ({ value, label: L(type.label) }));
  return [{ value: "custom", label: L("MQL.Countdown.ByHand") }, ...list];
}

const automationOff = () => game.system?.settings?.automation?.countdownAutomation === false;

/** One countdown, for the quest view and the edit window. */
function rowContext(row, { live, status, kinds }) {
  const closed = isClosed(status);
  const missing = !live[row.id] && !coming.has(row.id) && (row.own ? status === "active" : !closed);
  // In a quest that is over, one that belongs to others is theirs; turning it back up is all that counts.
  const free = row.own || !closed;
  return {
    ...row,
    out: isOut(row),
    missing,
    tickLabel: row.tick === "custom" ? "" : kinds.find(kind => kind.value === row.tick)?.label ?? "",
    canDown: free && row.current > 0,
    canUp: row.current < row.start && (free || isOut(row)),
    eye: free,
    eyeLabel: L(row.revealed ? "MQL.Countdown.Hide" : "MQL.Countdown.Show")
  };
}

/** A quest's countdowns for its view: players get the ones whose eye is open. */
export function countdownsContext(page) {
  const { countdowns = [], status } = page.system;
  const isGM = game.user.isGM;
  if (!isGM) return countdowns.filter(row => row.revealed).map(row => ({ name: row.name, current: row.current, start: row.start, revealed: true, out: isOut(row) }));
  const about = { live: countdownsNow(), status, kinds: ticks() };
  return countdowns.map(row => {
    const shown = rowContext(row, about);
    const notes = [shown.tickLabel, row.end && L(`MQL.Countdown.EndNote.${row.end}`), shown.missing && L("MQL.Countdown.Missing")].filter(Boolean);
    return { ...shown, gm: true, notes: notes.join(" · ") };
  });
}

/**
 * The same for the edit window, with what can be picked. choices: countdowns in Daggerheart that no quest
 * has made, and that are not in this one yet.
 */
export function countdownFields(page) {
  const { countdowns = [], status } = page._source.system;
  const live = countdownsNow();
  const kinds = ticks();
  const owned = new Set([...countdowns.map(row => row.id), ...allQuests().flatMap(quest => (quest._source.system.countdowns ?? []).filter(row => row.own).map(row => row.id))]);
  return {
    show: hasCountdowns() || countdowns.length > 0,
    rows: countdowns.map(row => {
      const shown = rowContext(row, { live, status, kinds });
      return {
        ...shown,
        fixed: !shown.eye,
        ticks: kinds.map(kind => ({ ...kind, selected: kind.value === row.tick })),
        ends: COUNTDOWN_ENDS.map(value => ({ value, label: L(`MQL.Countdown.End.${value || "none"}`), selected: value === row.end })),
        idle: row.tick !== "custom" && automationOff(),
        deleteLabel: L(row.own ? "MQL.Countdown.Delete" : "MQL.Countdown.Unlink")
      };
    }),
    choices: Object.entries(live).filter(([id]) => !owned.has(id)).map(([value, { name, progress }]) => ({ value, label: F("MQL.Countdown.Choice", { name, current: progress.current, start: progress.start }) }))
  };
}
