/**
 * Countdowns of a quest: the rules. Plain logic, no Foundry (countdowns.mjs does the rest).
 *
 * A countdown is one of Daggerheart's own. While it is in Daggerheart's bar, that one counts; the quest keeps
 * a copy of it (a row in system.countdowns, same id) that follows. `own` ones were made for the quest: they
 * are in the bar only while the quest is active. Others were there before and are just linked.
 *
 * A row counts in `ran` how often its countdown has run out. Turned back up one step at a time, that is taken
 * back; set to its full number again (a looping one, or by hand), it starts over and what has happened stays.
 */
import { isClosed, patchById } from "./logic.mjs";

/** Same values as CONST.DOCUMENT_OWNERSHIP_LEVELS; Daggerheart: -1 (or none) = as `hidden` says. */
const OBSERVER = 2;

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** What a countdown can do to its quest when it runs out, besides what waits for it. */
export const COUNTDOWN_ENDS = ["", "failed", "completed"];

export function blankCountdown(id, name = "", start = 4) {
  return { id, own: true, name, current: start, start, tick: "custom", revealed: false, end: "", ran: 0, ended: false, data: {} };
}

/** Has it run out, right now? */
export function isOut(row) {
  return row.current <= 0;
}

/* ---------- Daggerheart's countdown and the quest's copy ---------- */

/** What the quest keeps of Daggerheart's countdown (its source data). `data`: what only Daggerheart needs. */
export function copyOf(countdown) {
  const { name, hidden, ownership, progress = {}, ...rest } = countdown;
  const { current, start, type, ...more } = progress;
  return {
    name: name ?? "",
    current: Math.max(0, Math.floor(Number(current) || 0)),
    start: Math.max(1, Math.floor(Number(start) || 1)),
    tick: type ?? "custom",
    data: { ...rest, progress: more }
  };
}

/** Do the quest's players see this countdown in Daggerheart? viewers: user ids of a personal quest, else null. */
export function isShown(countdown, viewers = null) {
  return !countdown.hidden || (viewers ?? []).some(id => (countdown.ownership?.[id] ?? -1) >= OBSERVER);
}

/** Who sees a countdown in Daggerheart when its eye is open or closed: everyone, or a personal quest's players. */
export function sight(open, viewers = null, ownership = {}) {
  if (!open) return { hidden: true, ownership: {} };
  if (!viewers) return { hidden: false, ownership };
  return { hidden: true, ownership: Object.fromEntries(viewers.map(id => [id, Math.max(OBSERVER, ownership[id] ?? 0)])) };
}

/** Daggerheart's countdown for a row (source data). */
export function countdownFor(row, viewers = null) {
  const { progress, ...rest } = row.data ?? {};
  return {
    type: "narrative", ...rest, name: row.name, ...sight(row.revealed, viewers),
    progress: { ...progress, current: row.current, start: row.start, type: row.tick }
  };
}

/** Daggerheart's countdown with other values: name, current, start, tick. */
export function withValues(countdown, { name, current, start, tick } = {}) {
  const progress = { ...countdown.progress };
  if (current !== undefined) progress.current = current;
  // The formula would roll it anew when the countdown starts over
  if (start !== undefined && start !== progress.start) Object.assign(progress, { start, startFormula: null });
  if (tick !== undefined) progress.type = tick;
  return { ...countdown, ...(name !== undefined && { name }), progress };
}

const loops = row => ![undefined, null, "", "noLooping"].includes(row.data?.progress?.looping);

/** A row with new values, and what they mean: run out, taken back, or started over. */
export function follow(row, values) {
  const next = { ...row, ...values };
  if (isOut(next) && !isOut(row)) next.ran = (row.ran ?? 0) + 1;
  else if (isOut(row) && !isOut(next)) {
    const over = next.current >= next.start && (next.start > 1 || loops(next));
    if (!over) next.ran = Math.max(0, (row.ran ?? 0) - 1);
  }
  return next;
}

/**
 * A quest's rows after a change in Daggerheart. One that isn't there (any more) stays as it was. In a quest
 * that is over, a countdown that runs on elsewhere changes nothing - only turning it back up counts.
 * @param {{status: string, countdowns: object[]}} quest
 * @param {Record<string, object>} live     Daggerheart's countdowns, by id
 * @param {object} [options]
 * @param {string[]|null} [options.viewers]
 * @param {Record<string, object>} [options.before]   the ones before the change: its eye follows only if it was changed there
 * @param {boolean} [options.all]           take over everything (the eye, too), whatever it was
 * @returns {object[]|null}   the rows, or null if nothing changes
 */
export function followAll(quest, live, { viewers = null, before = {}, all = false } = {}) {
  let changed = false;
  const rows = (quest.countdowns ?? []).map(row => {
    const countdown = live[row.id];
    if (!countdown) return row;
    const next = follow(row, copyOf(countdown));
    if (isClosed(quest.status) && !all && next.current <= row.current) return row;
    const shown = isShown(countdown, viewers);
    const turned = all || (before[row.id] && isShown(before[row.id], viewers) !== shown);
    // Nobody plays the character: Daggerheart can't tell an open eye from a closed one.
    if (turned && viewers?.length !== 0) next.revealed = shown;
    if (same(next, row)) return row;
    changed = true;
    return next;
  });
  return changed ? rows : null;
}

/* ---------- The quest ---------- */

/** The own countdowns that belong in Daggerheart's bar: only while the quest is active. */
export function inBar(quest) {
  return quest?.status === "active" ? (quest.countdowns ?? []).filter(row => row.own).map(row => row.id) : [];
}

/**
 * A countdown that runs out can end its quest (`end`); turned back up - or deleted, unless only tidied away
 * (keep) - it opens it again. What the GM sets by hand counts.
 * @param {{status: string, countdowns: object[]}} was
 * @param {{status: string, countdowns: object[]}} is
 * @returns {{status?: string, countdowns: object[]}|null}
 */
export function endings(was, is, { byHand = false, keep = false } = {}) {
  const rows = is.countdowns ?? [];
  if (byHand) return rows.some(row => row.ended) ? { countdowns: rows.map(row => ({ ...row, ended: false })) } : null;
  const old = new Map((was.countdowns ?? []).map(row => [row.id, row]));
  if (is.status === "active") {
    const last = rows.find(row => row.end && old.has(row.id) && row.ran > old.get(row.id).ran);
    return last ? { status: last.end, countdowns: patchById(rows, last.id, { ended: true }) } : null;
  }
  const by = (was.countdowns ?? []).find(row => row.ended);
  if (!by || !isClosed(is.status)) return null;
  const now = rows.find(row => row.id === by.id);
  if (now ? now.ran >= by.ran : keep) return null;
  return { status: "active", countdowns: patchById(rows, by.id, { ended: false }) };
}

/** A copy of a quest: its own countdowns need ids of their own, and what waits for them has to know. */
export function freshCountdowns(system, taken, makeId) {
  const ids = new Map((system.countdowns ?? []).filter(row => row.own && taken.has(row.id)).map(row => [row.id, makeId()]));
  if (!ids.size) return null;
  const refs = (after = []) => after.map(ref => ref.replace(/^countdown:([^:]+):$/, (all, id) => (ids.has(id) ? `countdown:${ids.get(id)}:` : all)));
  const waiting = list => (list ?? []).map(entry => ({ ...entry, after: refs(entry.after) }));
  return {
    countdowns: system.countdowns.map(row => ({ ...row, id: ids.get(row.id) ?? row.id })),
    objectives: waiting(system.objectives), clues: waiting(system.clues), texts: waiting(system.texts)
  };
}
