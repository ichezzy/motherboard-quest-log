/**
 * Waiting: what has to happen before something opens by itself. Plain logic, no Foundry.
 *
 * An entry (an objective, a clue, a prepared text) keeps in `after` what it waits for, one string each:
 *
 *   "quest:<completed|failed|any>:<quest>"   the quest has ended that way
 *   "objective:<id>:<quest>"                 the objective is done (and revealed)
 *   "clue:<id>:<quest>"                      the clue is found
 *   "conclusion:<id>:<quest>"                the group has figured the conclusion out
 *
 * <quest> is a uuid; empty = the quest the entry belongs to. An id alone is an objective of the same
 * quest (that is how objectives stored it before 0.13). All of them have to be met; something that no
 * longer exists counts for nothing.
 */
import { NEXT_WHEN, nextFires, seenObjectives, figuredOut, orderObjectives } from "./logic.mjs";

export const WAIT_KINDS = ["quest", "objective", "clue", "conclusion"];

/** The parts of a quest something can wait for. */
export const WAIT_PARTS = ["status", "objectives", "conclusions", "clues"];

export function waitRef(kind, id, quest = "") {
  return `${kind}:${id}:${quest}`;
}

/** {kind, id, quest} of an entry in `after`; for a quest, `id` is how it has to end. Null for anything else. */
export function parseWait(ref) {
  if (/^[^:]+$/.test(ref ?? "")) return { kind: "objective", id: ref, quest: "" };
  const [, kind, id, quest] = /^(\w+):([^:]+):(.*)$/.exec(ref ?? "") ?? [];
  if (!WAIT_KINDS.includes(kind) || (kind === "quest" && !NEXT_WHEN.includes(id))) return null;
  return { kind, id, quest };
}

/** What an entry waits for, parsed. */
export function waitsOf(entry) {
  return (entry?.after ?? []).map(parseWait).filter(Boolean);
}

/** Does an entry wait for something in this quest (by uuid)? */
export function waitsOn(entry, quest) {
  return waitsOf(entry).some(wait => wait.quest === quest);
}

/** Wait for one more thing - for a quest's end instead of any other end of the same quest (it can't end twice). */
export function addWait(list = [], id, ref) {
  const wait = parseWait(ref);
  if (!wait) return [...list];
  const clashes = entry => {
    const other = parseWait(entry);
    return other?.kind === wait.kind && other.quest === wait.quest && (wait.kind === "quest" || other.id === wait.id);
  };
  return list.map(e => (e.id === id ? { ...e, after: [...(e.after ?? []).filter(other => !clashes(other)), ref] } : e));
}

/** Wait for this no longer. */
export function removeWait(list = [], id, ref) {
  return list.map(e => (e.id === id ? { ...e, after: (e.after ?? []).filter(other => other !== ref) } : e));
}

/**
 * Has it happened?
 * @param {{kind: string, id: string, quest: string}} wait
 * @param {object|null} state   the quest's WAIT_PARTS
 * @returns {boolean|undefined}   undefined if the quest, or the thing in it, doesn't exist
 */
export function isMet(wait, state) {
  if (!state) return undefined;
  if (wait.kind === "quest") return nextFires(wait.id, state.status);
  const list = { objective: state.objectives, clue: state.clues, conclusion: state.conclusions }[wait.kind] ?? [];
  if (!list.some(e => e.id === wait.id)) return undefined;
  // In another quest, what the players can't see hasn't happened yet.
  if (wait.quest && state.status === "hidden") return false;
  if (wait.kind === "objective") return seenObjectives(list).some(o => o.id === wait.id && o.revealed && o.done);
  if (wait.kind === "clue") return list.some(c => c.id === wait.id && c.found);
  return figuredOut(list).some(c => c.id === wait.id);
}

/**
 * Open or close one waiting entry, as what it waits for has changed: it opens as soon as the last of it
 * happens - marked `auto`, so that taking one of those back closes it again. What the GM opened stays.
 * Only what happens in this update counts: picking something that has happened already gives nothing away.
 * @param {object} entry   changed in place
 * @param {string} flag    what "open" is for it: "found", "revealed"
 * @param {{was: object, is: object}} own   its quest (WAIT_PARTS) before and after
 * @param {(quest: string) => {was: object, is: object}|null} other   another quest, by uuid
 * @returns {boolean}   whether it changed
 */
function wake(entry, flag, own, other) {
  const needs = waitsOf(entry).map(wait => {
    const quest = wait.quest ? other(wait.quest) : own;
    return { was: Boolean(isMet(wait, quest?.was)), is: isMet(wait, quest?.is) };
  }).filter(need => need.is !== undefined);
  const opens = !entry[flag] && needs.every(need => need.is) && needs.some(need => !need.was);
  const closes = entry[flag] && entry.auto && needs.some(need => need.was && !need.is);
  if (!opens && !closes) return false;
  entry[flag] = entry.auto = opens;
  return true;
}

/**
 * Clues that wait (see `wake`). One can set off the next, so they go round until nothing changes.
 * Clues that are conclusions follow those instead (followConclusions in logic.mjs).
 * @param {{was: object, is: object}} own   the clues' quest (WAIT_PARTS) before and after
 * @param {(quest: string) => {was: object, is: object}|null} other   another quest, by uuid
 * @returns {object[]|null}   the clues, or null if nothing changes
 */
export function wakeClues(own, other = () => null) {
  const clues = (own.is.clues ?? []).map(clue => ({ ...clue }));
  const now = { was: own.was, is: { ...own.is, clues } };
  let changed = false;
  // Unticked by hand: from here on it is the GM's.
  for (const clue of clues) if (clue.auto && !clue.found) { clue.auto = false; changed = true; }
  const waiting = clues.filter(clue => !clue.source && clue.after?.length);
  for (let round = 0, moved = true; moved && round <= clues.length; round++) {
    moved = false;
    for (const clue of waiting) if (wake(clue, "found", now, other)) moved = changed = true;
  }
  return changed ? clues : null;
}

/**
 * Everything that opens or closes in a quest as part of an update: objectives (orderObjectives in
 * logic.mjs: the chain and the sub-objectives) and clues. Each can wait for the other, so they take
 * turns until nothing changes.
 * @param {{was: object, is: object}} own   the quest (WAIT_PARTS) before and after
 * @param {(quest: string) => {was: object, is: object}|null} other   another quest, by uuid
 * @returns {{objectives?: object[], clues?: object[]}|null}   what changes, or null
 */
export function settle(own, other = () => null) {
  const now = { was: own.was, is: { ...own.is } };
  const met = side => ref => {
    const wait = parseWait(ref);
    return wait ? isMet(wait, (wait.quest ? other(wait.quest) : now)?.[side]) : undefined;
  };
  const elsewhere = { was: met("was"), is: met("is") };
  const changes = {};
  const most = (own.is.objectives?.length ?? 0) + (own.is.clues?.length ?? 0);
  for (let round = 0; round <= most; round++) {
    const objectives = orderObjectives(own.was.objectives, now.is.objectives, elsewhere);
    if (objectives) now.is.objectives = changes.objectives = objectives;
    const clues = wakeClues(now, other);
    if (clues) now.is.clues = changes.clues = clues;
    if (!objectives && !clues) break;
  }
  return Object.keys(changes).length ? changes : null;
}

/**
 * Prepared texts that wait (see `wake`). Nothing waits for a text, so one round is enough.
 * @param {object[]} texts
 * @returns {object[]|null}   the texts, or null if nothing changes
 */
export function wakeTexts(texts = [], own, other = () => null) {
  const list = texts.map(text => ({ ...text }));
  const moved = list.filter(text => wake(text, "revealed", own, other));
  return moved.length ? list : null;
}
