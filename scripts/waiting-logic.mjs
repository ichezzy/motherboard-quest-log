/**
 * Waiting: what has to happen before something opens by itself. Plain logic, no Foundry.
 *
 * An entry (an objective, a clue, a prepared text) keeps in `after` what it waits for, one string each:
 *
 *   "quest:<completed|failed|any>:<quest>"   the quest has ended that way
 *   "objective:<id>:<quest>"                 the objective is done (and revealed)
 *   "clue:<id>:<quest>"                      the clue is found
 *   "conclusion:<id>:<quest>"                the group has figured the conclusion out
 *   "countdown:<id>:<quest>"                 the countdown has run out (countdown-logic.mjs)
 *
 * <quest> is a uuid; empty = the quest the entry belongs to. An id alone is an objective of the same
 * quest (that is how objectives stored it before 0.13). All of them have to be met.
 *
 * What opened by itself is marked `auto`, and closes by itself as soon as one of these things is taken
 * back - or deleted. The mark also goes to what the GM opened when all of it had happened already, or
 * linked to it afterwards: open and waiting for things that have happened is open because of them. What
 * the GM opened before its time stays - except objectives: those always go back with their chain.
 */
import { NEXT_WHEN, nextFires, seenObjectives, figuredOut, mainIndex, subsOf, doneFromSubs, countingAfter } from "./logic.mjs";

export const WAIT_KINDS = ["quest", "objective", "clue", "conclusion", "countdown"];

/** The parts of a quest something can wait for. */
export const WAIT_PARTS = ["status", "objectives", "conclusions", "clues", "countdowns"];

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
  const list = { objective: state.objectives, clue: state.clues, conclusion: state.conclusions, countdown: state.countdowns }[wait.kind] ?? [];
  if (!list.some(e => e.id === wait.id)) return undefined;
  // In another quest, what the players can't see hasn't happened yet.
  if (wait.quest && state.status === "hidden") return false;
  if (wait.kind === "objective") return seenObjectives(list).some(o => o.id === wait.id && o.revealed && o.done);
  if (wait.kind === "clue") return list.some(c => c.id === wait.id && c.found);
  if (wait.kind === "countdown") return list.some(c => c.id === wait.id && c.ran > 0);
  return figuredOut(list).some(c => c.id === wait.id);
}

/** The parts of a quest whose entries can wait, and what "open" is for them. */
const OPEN = { objectives: "revealed", clues: "found", texts: "revealed" };

/**
 * What an entry waits for, before and after an update. Left out: what was gone before - it counts for
 * nothing. What is deleted in this update counts as taken back (is: undefined), unless it is only
 * tidied away (`keep`).
 * @returns {Array<{was: boolean, is: boolean|undefined}>}
 */
function needsOf(refs = [], { own, other, keep }) {
  return refs.map(parseWait).filter(Boolean).map(wait => {
    const quest = wait.quest ? other(wait.quest) : own;
    return { was: Boolean(isMet(wait, quest?.was)), is: isMet(wait, quest?.is) };
  }).filter(need => need.is !== undefined || (need.was && !keep));
}

/**
 * Open or close one waiting entry, as what it waits for has changed. It opens as soon as the last of it
 * happens; only what happens in this update counts, so picking something that has happened already gives
 * nothing away. It closes again when one of these things is taken back.
 * @param {object} entry      changed in place
 * @param {string} part       "objectives", "clues" or "texts"
 * @param {object} world      what it looks at (needsOf), and `opened`, `closed`: what did in this very update
 * @param {string[]} [refs]   the ones that count
 * @returns {boolean}   whether it changed
 */
function wake(entry, part, world, refs = entry.after) {
  const flag = OPEN[part];
  const needs = needsOf(refs, world);
  const there = needs.filter(need => need.is !== undefined);
  const met = there.length > 0 && there.every(need => need.is);
  const key = `${part}:${entry.id}`;
  if (!entry[flag] && met && there.some(need => !need.was)) {
    entry[flag] = entry.auto = true;
    world.opened.add(key);
    return true;
  }
  const lost = needs.some(need => need.was && !need.is) || (world.opened.has(key) && !met);
  // An objective goes back however it was opened, once all it waits for had happened.
  const chained = part === "objectives" && needs.length > 0 && needs.every(need => need.was);
  if (lost && (entry[flag] || entry.done) && (entry.auto || chained)) {
    entry[flag] = entry.auto = false;
    world.closed.add(key);
    if (part === "objectives") entry.done = false;
    return true;
  }
  if (entry.auto && !entry[flag]) {
    entry.auto = false; // closed by hand: from here on it is the GM's
    return true;
  }
  if (part === "objectives" && entry[flag] && !entry.auto && met) return (entry.auto = true);
  return false;
}

/**
 * Entries the GM opened or linked in this update while all they wait for had happened already: from now on
 * they belong to it (see above). Also keeps the mark of open ones - the edit window's form doesn't know it.
 * @param {object[]} before   the entries before the update
 * @param {object[]} list     and after it
 * @returns {object[]|null}   the entries, or null if nothing changes
 */
export function adopt(part, before = [], list = [], own, other = () => null) {
  const flag = OPEN[part];
  const old = new Map(before.map(entry => [entry.id, entry]));
  let changed = false;
  const marked = list.map(entry => {
    if (!entry[flag] || entry.auto || !entry.after?.length) return entry;
    const was = old.get(entry.id);
    const linked = JSON.stringify(was?.after ?? []) !== JSON.stringify(entry.after);
    const needs = was?.[flag] && !linked ? [] : needsOf(entry.after, { own, other });
    if (!(was?.[flag] && was.auto) && !(needs.length && needs.every(need => need.was && need.is))) return entry;
    changed = true;
    return { ...entry, auto: true };
  });
  return changed ? marked : null;
}

/**
 * A quest before and after an update, and what the entries in it look at; `opened` and `closed` collect what
 * does so by itself in this update, `byHand` are the objectives the GM reveals with it (what came by itself
 * is marked already).
 */
function look(own, other, keep = false) {
  const shown = new Set((own.was.objectives ?? []).filter(o => o.revealed).map(o => o.id));
  const byHand = new Set((own.is.objectives ?? []).filter(o => o.revealed && !o.auto && !shown.has(o.id)).map(o => o.id));
  return { own: { was: own.was, is: { ...own.is } }, other, keep, byHand, opened: new Set(), closed: new Set() };
}

/**
 * Clues that wait (see `wake`). One can set off the next, so they go round until nothing changes.
 * Clues that are conclusions follow those instead (followConclusions in logic.mjs).
 * @returns {object[]|null}   the clues, or null if nothing changes
 */
function wakeClues(world) {
  const clues = (world.own.is.clues ?? []).map(clue => ({ ...clue }));
  const waiting = clues.filter(clue => !clue.source && (clue.after?.length || clue.auto));
  world.own.is.clues = clues;
  let changed = false;
  for (let round = 0, moved = true; moved && round <= 2 * clues.length; round++) {
    moved = false;
    for (const clue of waiting) if (wake(clue, "clues", world)) moved = changed = true;
  }
  return changed ? clues : null;
}

/**
 * A main objective that came along with a sub-objective goes again when the last one that came by itself is
 * taken back - with what was prepared under it. If the GM has hidden, moved or deleted that one, or opened
 * another by hand, the main objective is the GM's as long as anything is left under it.
 * @returns {boolean}   whether it changed
 */
function followSubs(main, subs, world) {
  if (!main.auto || main.after?.length || (main.revealed && subs.some(sub => sub.revealed && sub.auto))) return false;
  main.auto = false;
  if (!subs.some(sub => sub.revealed) || subs.some(sub => world.closed.has(`objectives:${sub.id}`))) main.revealed = main.done = false;
  return true;
}

/**
 * Everything that follows for the objectives: the first one is no sub-objective; one waiting is revealed,
 * or hidden and unticked again, with everything that waits for it (see `wake`); main objectives with
 * required sub-objectives are done as those are. A sub-objective the GM reveals under a hidden main
 * objective brings that one along - so does one that comes by itself, unless the main objective waits
 * for something, too: then they show up together, once that has happened.
 * @returns {object[]|null}   the objectives, or null if nothing changes
 */
function orderObjectives(world) {
  const old = new Map((world.own.was.objectives ?? []).map(o => [o.id, o]));
  const list = (world.own.is.objectives ?? []).map(o => ({ ...o }));
  world.own.is.objectives = list;
  let changed = false;
  if (list[0]?.sub) {
    list[0].sub = false;
    changed = true;
  }
  list.forEach((objective, i) => {
    const main = list[mainIndex(list, i)];
    const alone = !world.byHand.has(objective.id);
    if (!main || !objective.revealed || old.get(objective.id)?.revealed) return;
    if (main.revealed) {
      // Something opened by hand under one that came along: that one is the GM's, too
      if (!alone && !objective.auto && main.auto && !main.after?.length) changed = !(main.auto = false);
      return;
    }
    if (alone && main.after?.length) return;
    main.revealed = changed = true;
    if (alone || objective.auto) main.auto = true;
  });
  for (let pass = 0, moved = true; moved && pass <= 2 * list.length; pass++) {
    moved = doneFromSubs(list);
    list.forEach((objective, i) => {
      const shown = objective.revealed;
      const follows = objective.after?.length
        ? wake(objective, "objectives", world, countingAfter(list, i))
        : followSubs(objective, subsOf(list, i), world);
      if (!follows) return;
      moved = true;
      // Its sub-objectives go with it: nobody sees them without it. Back to the start as well.
      if (shown && !objective.revealed) for (const sub of subsOf(list, i)) sub.done = false;
    });
    changed ||= moved;
  }
  return changed ? list : null;
}

/**
 * Everything that opens or closes in a quest as part of an update: objectives and clues. Each can wait for
 * the other, so they take turns until nothing changes.
 * @param {{was: object, is: object}} own   the quest (WAIT_PARTS) before and after
 * @param {(quest: string) => {was: object, is: object}|null} other   another quest, by uuid
 * @param {{keep?: boolean}} [options]   keep: what is deleted is only tidied away, what it set off stays
 * @returns {{objectives?: object[], clues?: object[]}|null}   what changes, or null
 */
export function settle(own, other = () => null, { keep = false } = {}) {
  const world = look(own, other, keep);
  const changes = {};
  for (const part of ["objectives", "clues"]) {
    const marked = adopt(part, own.was[part], own.is[part], own, other);
    if (marked) world.own.is[part] = changes[part] = marked;
  }
  const most = 2 * ((own.is.objectives?.length ?? 0) + (own.is.clues?.length ?? 0));
  for (let round = 0; round <= most; round++) {
    const objectives = orderObjectives(world);
    if (objectives) changes.objectives = objectives;
    const clues = wakeClues(world);
    if (clues) changes.clues = clues;
    if (!objectives && !clues) break;
  }
  return Object.keys(changes).length ? changes : null;
}

/**
 * Prepared texts that wait (see `wake`). Nothing waits for a text, so one round is enough.
 * @param {object[]} texts
 * @returns {object[]|null}   the texts, or null if nothing changes
 */
export function wakeTexts(texts = [], own, other = () => null, { keep = false } = {}) {
  const world = look(own, other, keep);
  const list = texts.map(text => ({ ...text }));
  const moved = list.filter(text => wake(text, "texts", world));
  return moved.length ? list : null;
}

/**
 * What stands open because of these things: taken back with them (one step; that can go on from there).
 * @param {object} quest      the quest to look in (its entries)
 * @param {(ref: {kind: string, id: string, quest: string}) => boolean} because
 * @returns {Array<{part: string, entry: object, index: number}>}
 */
export function openedBy(quest, because) {
  return Object.entries(OPEN).flatMap(([part, flag]) => (quest[part] ?? [])
    .map((entry, index) => ({ part, entry, index }))
    .filter(({ entry }) => entry[flag] && (entry.auto || part === "objectives") && waitsOf(entry).some(because)));
}

/** How many entries of a quest were open and no longer are. */
export function closedIn(before, after) {
  return Object.entries(OPEN).reduce((sum, [part, flag]) => {
    const now = new Map((after[part] ?? []).map(entry => [entry.id, entry]));
    return sum + (before[part] ?? []).filter(entry => entry[flag] && now.has(entry.id) && !now.get(entry.id)[flag]).length;
  }, 0);
}
