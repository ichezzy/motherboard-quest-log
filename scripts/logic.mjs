/**
 * Pure helpers without Foundry globals, so `node --test` can check them.
 */
import { CLOSED_STATUSES, OWNERSHIP, MIN_CLUES, PAGE_TYPE } from "./constants.mjs";

/* -------------------------------------------- */
/*  Status and visibility                       */
/* -------------------------------------------- */

export function isClosed(status) {
  return CLOSED_STATUSES.has(status);
}

/**
 * Does a journal only hold quests? Then it stays out of the Journal sidebar - quests live in the
 * Quest Log. The module's own journal counts even while it is empty.
 * @param {string[]} pageTypes  the types of its pages
 * @param {boolean} [own]       the journal the module created for new quests
 */
export function isQuestJournal(pageTypes, own = false) {
  return own || (pageTypes.length > 0 && pageTypes.every(type => type === PAGE_TYPE));
}

/** Which tab of the Quest Log a status belongs to. */
export function tabOf(status) {
  if (status === "hidden") return "hidden";
  return isClosed(status) ? "closed" : "active";
}

/** Default page ownership for a status: hidden → nobody, everything else → everyone may read. */
export function ownershipFor(status) {
  return status === "hidden" ? OWNERSHIP.NONE : OWNERSHIP.OBSERVER;
}

/**
 * The page's ownership for a quest. The status says whether players see it at all; a personal quest
 * (one with characters) only shows to its viewers. Every player entry already on the page below
 * Owner is written out again, so nobody keeps a right from before - Foundry merges ownership
 * on update instead of replacing it. Owner entries are left alone.
 * @param {string} status
 * @param {string[]|null} viewers  user ids who see a personal quest; null = the whole group
 * @param {Record<string, number>} [current]  the page's ownership now
 * @returns {Record<string, number>}
 */
export function questOwnership(status, viewers = null, current = {}) {
  const level = ownershipFor(status);
  const base = viewers ? OWNERSHIP.NONE : level;
  const ownership = { default: base };
  for (const [id, value] of Object.entries(current ?? {})) {
    if ((id !== "default") && (value < OWNERSHIP.OWNER)) ownership[id] = base;
  }
  for (const id of viewers ?? []) {
    if ((current?.[id] ?? OWNERSHIP.NONE) < OWNERSHIP.OWNER) ownership[id] = level;
  }
  return ownership;
}

/**
 * Do two quests compete for "urgent"? The group has one urgent quest, and so does every character:
 * two group quests do, two personal quests do if they share a character, a group and a personal one never.
 * @param {string[]} a  the characters of one quest (empty = group quest)
 * @param {string[]} b  the characters of the other
 */
export function sameAudience(a = [], b = []) {
  if (!a?.length || !b?.length) return !a?.length && !b?.length;
  return a.some(x => b.includes(x));
}

/**
 * The GM's filter in the Quest Log: "all", "group" (no characters) or one character's personal quests.
 * @param {string[]} characters  the quest's characters
 * @param {string} filter        "all", "group" or an actor UUID
 */
export function matchesAudience(characters = [], filter = "all") {
  if (filter === "all") return true;
  if (filter === "group") return !characters?.length;
  return Boolean(characters?.includes(filter));
}

/** The Quest Guide's threads are the group's: active quests without characters. */
export function groupThreads(quests = []) {
  return quests.filter(q => q.system.status === "active" && !q.system.characters?.length).length;
}

/** Do two lists hold the same entries, in any order? */
export function sameSet(a = [], b = []) {
  const left = new Set(a);
  const right = new Set(b);
  return left.size === right.size && [...left].every(x => right.has(x));
}

/**
 * Objectives a user may see: the GM sees all, players only the revealed ones
 * (a sub-objective only while its main objective is revealed too).
 */
export function visibleObjectives(objectives = [], isGM = false) {
  return isGM ? [...objectives] : seenObjectives(objectives).filter(o => o.revealed);
}

/**
 * Progress over the visible, non-optional main objectives (sub-objectives count through theirs).
 * @returns {{done: number, total: number}}
 */
export function progress(objectives = [], isGM = false) {
  const counted = visibleObjectives(objectives, isGM).filter(o => !o.optional && !o.sub);
  return { done: counted.filter(o => o.done).length, total: counted.length };
}

/** Is a quest urgent right now? Only open quests can be. Works on pages and plain objects. */
export function isUrgent(quest) {
  const urgent = quest.urgent ?? quest.system?.urgent;
  const status = quest.status ?? quest.system?.status;
  return Boolean(urgent) && !isClosed(status);
}

/** Is a quest optional? Works on pages and plain objects. */
export function isOptional(quest) {
  return Boolean(quest.optional ?? quest.system?.optional);
}

/** Urgent quest first, optional ones last, else by name - like a list a human would write. */
export function sortQuests(quests) {
  return [...quests].sort((a, b) =>
    (isUrgent(b) - isUrgent(a))
    || (isOptional(a) - isOptional(b))
    || a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true })
  );
}

/**
 * What the quest tracker shows: active quests as players see them - revealed objectives only,
 * the open ones as plain text. Urgent first, optional ones last.
 * `keep` holds what was just finished and stays a moment longer, crossed out: a completed
 * quest's uuid, or "uuid/objectiveId" for a done objective (see trackerChanges).
 * @param {Array<{uuid: string, name: string, status: string, urgent?: boolean, optional?: boolean, personal?: string[], objectives?: object[]}>} quests
 *        personal: how a personal quest is marked ("Sable"), "" for a group quest
 * @param {Set<string>} [keep]
 */
export function trackerQuests(quests = [], keep = new Set()) {
  const listed = q => q.status === "active" || (q.status === "completed" && keep.has(q.uuid));
  return sortQuests(quests.filter(listed)).map(q => ({
    uuid: q.uuid,
    name: q.name,
    urgent: isUrgent(q),
    optional: isOptional(q),
    personal: q.personal ?? "",
    done: q.status !== "active",
    progress: progress(q.objectives, false),
    objectives: trackerObjectives(q.objectives, o => keep.has(`${q.uuid}/${o.id}`))
  }));
}

/** A quest's open objectives on the tracker - sub-objectives under theirs, gone once their main one is done. */
function trackerObjectives(objectives = [], kept = () => false) {
  const mainDone = new Set(objectives.filter((o, i) => o.sub && objectives[mainIndex(objectives, i)]?.done).map(o => o.id));
  return visibleObjectives(objectives, false)
    .filter(o => (!o.done && !mainDone.has(o.id)) || kept(o))
    .map(o => ({ id: o.id, text: plainLabel(o.text), optional: Boolean(o.optional), done: Boolean(o.done), sub: Boolean(o.sub) }))
    .filter(o => o.text);
}

/**
 * "Open in Obsidian": the link to a quest's note. Takes a wikilink ([[Note#Heading|Alias]]),
 * a path from the vault root (Quests/Die stumme Bake.md#Heading) or a ready obsidian:// URL.
 * @param {string} link   what the GM wrote in the quest
 * @param {string} vault  the vault's name (world setting)
 * @returns {string}  the obsidian:// URL; "" without a link, or for a note without a vault name
 */
export function obsidianUrl(link = "", vault = "") {
  const text = String(link ?? "").trim();
  if (!text) return "";
  if (/^obsidian:\/\//i.test(text)) return text;
  const wiki = text.match(/^!?\[\[([^\]]+)\]\]$/);
  const file = (wiki ? wiki[1] : text).split("|")[0].trim()
    .replace(/\\/g, "/")
    .replace(/^\/+/, "")
    .replace(/\.md(?=#|$)/i, "");
  const name = String(vault ?? "").trim();
  if (!file || !name) return "";
  return `obsidian://open?vault=${encodeURIComponent(name)}&file=${encodeURIComponent(file)}`;
}

/**
 * What the tracker has open right now: quest uuid → ids of its open objectives.
 * @param {ReturnType<typeof trackerQuests>} list
 * @returns {Map<string, Set<string>>}
 */
export function trackerSnapshot(list = []) {
  return new Map(list.filter(q => !q.done).map(q => [q.uuid, new Set(q.objectives.filter(o => !o.done).map(o => o.id))]));
}

/**
 * What changed on the tracker since it was last drawn: new things light up, finished things
 * are crossed out and fade. Something hidden again or deleted just goes.
 * Keys: a quest's uuid, or "uuid/objectiveId".
 * @param {Map<string, Set<string>>|null} before  the last snapshot; null on the first draw (nothing is new then)
 * @param {Map<string, Set<string>>} after  the snapshot now
 * @param {object[]} quests  every quest the user can see, any status - to tell "done" from "gone"
 * @returns {{fresh: string[], done: string[]}}
 */
export function trackerChanges(before, after, quests = []) {
  const fresh = [];
  const done = [];
  if (!before) return { fresh, done };
  for (const [uuid, ids] of after) {
    const was = before.get(uuid);
    if (!was) {
      fresh.push(uuid);
      continue;
    }
    for (const id of ids) if (!was.has(id)) fresh.push(`${uuid}/${id}`);
  }
  const byUuid = new Map(quests.map(q => [q.uuid, q]));
  for (const [uuid, ids] of before) {
    const quest = byUuid.get(uuid);
    const now = after.get(uuid);
    if (!now) {
      if (quest?.status === "completed") done.push(uuid);
      continue;
    }
    for (const id of ids) {
      if (now.has(id)) continue;
      const objective = quest?.objectives?.find(o => o.id === id);
      if (objective?.done && objective.revealed) done.push(`${uuid}/${id}`);
    }
  }
  return { fresh, done };
}

/* -------------------------------------------- */
/*  Editing objectives                          */
/* -------------------------------------------- */

export function blankObjective(id) {
  return { id, text: "", revealed: false, done: false, optional: false, sub: false, after: [] };
}

/*
 * Sub-objectives, one level: an objective marked `sub` belongs to the nearest one above it
 * that is not - its main objective. The first objective can't be one.
 */

/** The index of a sub-objective's main objective; -1 for a main objective. */
export function mainIndex(objectives = [], index = 0) {
  if (!objectives[index]?.sub) return -1;
  for (let i = index - 1; i >= 0; i--) if (!objectives[i].sub) return i;
  return -1;
}

/** A main objective's sub-objectives: the ones right below it. */
export function subsOf(objectives = [], index = 0) {
  const subs = [];
  for (let i = index + 1; i < objectives.length && objectives[i].sub; i++) subs.push(objectives[i]);
  return subs;
}

/** Done by itself: a main objective with required (not optional) sub-objectives is done once all of those are. */
export function doneBySubs(objectives = [], index = 0) {
  return !objectives[index]?.sub && subsOf(objectives, index).some(o => !o.optional);
}

/** As the players see them: a sub-objective counts as revealed only while its main objective is. */
export function seenObjectives(objectives = []) {
  return objectives.map((o, i) => {
    if (!o.sub || !o.revealed) return o;
    const main = objectives[mainIndex(objectives, i)];
    return main && !main.revealed ? { ...o, revealed: false } : o;
  });
}

/** Indent an objective under the one above, or take it out again. Not the first one. */
export function toggleSub(list = [], id) {
  const index = list.findIndex(o => o.id === id);
  if (index < 1) return [...list];
  return list.map((o, i) => (i === index ? { ...o, sub: !o.sub } : o));
}

/** Main objectives with required sub-objectives: done as those are. Changes the list; true if it did. */
function doneFromSubs(list) {
  let changed = false;
  list.forEach((objective, i) => {
    if (!doneBySubs(list, i)) return;
    const done = subsOf(list, i).filter(o => !o.optional).every(o => o.done);
    if (Boolean(objective.done) !== done) {
      objective.done = done;
      changed = true;
    }
  });
  return changed;
}

/**
 * Everything that follows from an update to the objectives (order.mjs): the first one is no
 * sub-objective; a sub-objective revealed under a hidden main objective brings that one along;
 * main objectives with required sub-objectives are done as those are; and the chain
 * (chainObjectives) - each can set off the others, so they go round until nothing changes.
 * @param {{was: Function, is: Function}} [quests]  the status of a quest by uuid (chainObjectives)
 * @returns {object[]|null}   the objectives, or null if nothing changes
 */
export function orderObjectives(before = [], after = [], quests = NO_QUESTS) {
  const old = new Map(before.map(o => [o.id, o]));
  let list = after.map(o => ({ ...o }));
  let changed = false;
  if (list[0]?.sub) {
    list[0].sub = false;
    changed = true;
  }
  list.forEach((objective, i) => {
    const main = list[mainIndex(list, i)];
    if (main && !main.revealed && objective.revealed && !old.get(objective.id)?.revealed) main.revealed = changed = true;
  });
  for (let pass = 0; pass <= list.length; pass++) {
    const derived = doneFromSubs(list);
    const chained = chainObjectives(before, list, quests);
    if (chained) list = chained;
    if (!derived && !chained) break;
    changed = true;
  }
  return changed ? list : null;
}

/**
 * The objectives one waits for: those of its `after` ids that stand above it
 * (only those - so a chain can't go round in a circle; moved below, a link counts no more).
 */
export function waitsFor(objectives = [], index = 0) {
  const above = new Map(objectives.slice(0, index).map(o => [o.id, o]));
  return (objectives[index]?.after ?? []).map(id => above.get(id)).filter(Boolean);
}

/*
 * An objective can also wait for another quest: an `after` entry "quest:<when>:<uuid>",
 * met once that quest has ended as `when` says (completed, failed or any end - nextFires).
 */
const QUEST_REF = "quest:";

/** The After entry for "once that quest has ended as `when` says". */
export function questRef(uuid, when = "completed") {
  return `${QUEST_REF}${when}:${uuid}`;
}

/** {uuid, when} of a quest entry in After; null for an objective id. */
export function parseQuestRef(ref) {
  if (typeof ref !== "string" || !ref.startsWith(QUEST_REF)) return null;
  const rest = ref.slice(QUEST_REF.length);
  const cut = rest.indexOf(":");
  const when = rest.slice(0, cut);
  const uuid = rest.slice(cut + 1);
  return cut > 0 && NEXT_WHEN.includes(when) && uuid ? { uuid, when } : null;
}

/** The quests an objective waits for, {uuid, when} each. */
export function questsWaitedFor(objective) {
  return (objective?.after ?? []).map(parseQuestRef).filter(Boolean);
}

/** Wait for a quest - instead of any other way that quest may end (both at once can't happen). */
export function waitForQuest(list = [], id, uuid, when = "completed") {
  return list.map(o => {
    if (o.id !== id) return o;
    const rest = (o.after ?? []).filter(ref => parseQuestRef(ref)?.uuid !== uuid);
    return { ...o, after: [...rest, questRef(uuid, when)] };
  });
}

/**
 * Quest statuses for the chain: `was` before the update, `is` now; undefined for a quest that
 * doesn't exist (an entry for it counts for nothing). Without them, quest entries count for nothing.
 */
const NO_QUESTS = { was: () => undefined, is: () => undefined };

/**
 * Objectives in order: an objective that waits for others is revealed as soon as all of them
 * are done (and revealed) - and the quests it waits for have ended as it says - and hidden and
 * unticked again when one of them is taken back, so the whole chain below goes back to the start too.
 * Only changes in this update count, so the GM can still reveal or hide one by hand.
 * @param {object[]} before   objectives before the update
 * @param {object[]} after    objectives after the update, in order
 * @param {{was: Function, is: Function}} [quests]  the status of a quest by uuid, before and now
 * @returns {object[]|null}   the objectives with the chain applied, or null if nothing changes
 */
export function chainObjectives(before = [], after = [], quests = NO_QUESTS) {
  const old = new Map(before.map(o => [o.id, o]));
  const shown = o => Boolean(o?.revealed && o?.done);
  const list = after.map(o => ({ ...o }));
  let changed = false;
  list.forEach((objective, i) => {
    const needs = waitsFor(list, i);
    const ends = questsWaitedFor(objective).filter(q => quests.is(q.uuid) !== undefined);
    if (!needs.length && !ends.length) return;
    const was = needs.every(o => shown(old.get(o.id))) && ends.every(q => nextFires(q.when, quests.was(q.uuid)));
    const is = needs.every(shown) && ends.every(q => nextFires(q.when, quests.is(q.uuid)));
    if (!was && is && !objective.revealed) objective.revealed = changed = true;
    else if (was && !is && (objective.revealed || objective.done)) {
      objective.revealed = objective.done = false;
      // A main objective goes with its sub-objectives.
      for (const sub of subsOf(list, i)) sub.revealed = sub.done = false;
      changed = true;
    }
  });
  return changed ? list : null;
}

/** Wait for one more objective, or no longer. */
export function toggleAfter(list = [], id, other) {
  return list.map(o => {
    if (o.id !== id) return o;
    const after = o.after ?? [];
    return { ...o, after: after.includes(other) ? after.filter(x => x !== other) : [...after, other] };
  });
}

/** Objectives from before the After field: a chain tick becomes "after the objective above". */
export function migrateChained(objectives = []) {
  return objectives.map((o, i) => {
    if (!("chained" in o)) return o;
    const { chained, ...rest } = o;
    if (chained && i > 0 && !rest.after?.length) rest.after = [objectives[i - 1].id];
    return rest;
  });
}

export function addObjective(list, id) {
  return [...list, blankObjective(id)];
}

/* Lists with ids (objectives, conclusions, clues …) */

export function removeById(list, id) {
  return list.filter(o => o.id !== id);
}

/** Move an entry up (delta -1) or down (delta +1). Out of range → unchanged. */
export function moveById(list, id, delta) {
  const from = list.findIndex(o => o.id === id);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= list.length) return [...list];
  const copy = [...list];
  const [item] = copy.splice(from, 1);
  copy.splice(to, 0, item);
  return copy;
}

/** Flip a boolean flag (e.g. "revealed", "done", "found") of one entry. */
export function toggleById(list, id, key) {
  return list.map(o => (o.id === id ? { ...o, [key]: !o[key] } : o));
}

/** Set fields of one entry. */
export function patchById(list, id, patch) {
  return list.map(o => (o.id === id ? { ...o, ...patch } : o));
}

/**
 * Move an objective up (delta -1) or down (+1). A main objective takes its sub-objectives
 * along, past the main objective next to it with all of its own; a sub-objective moves one
 * place (and so may come under another main objective), but never to the very top.
 */
export function moveObjective(list = [], id, delta) {
  const from = list.findIndex(o => o.id === id);
  if (from < 0) return [...list];
  if (list[from].sub) {
    const moved = moveById(list, id, delta);
    return moved[0]?.sub ? [...list] : moved;
  }
  const end = i => { let e = i + 1; while (e < list.length && list[e].sub) e++; return e; };
  const block = list.slice(from, end(from));
  if (delta < 0) {
    if (from === 0) return [...list];
    let prev = from - 1;
    while (prev > 0 && list[prev].sub) prev--;
    return [...list.slice(0, prev), ...block, ...list.slice(prev, from), ...list.slice(end(from))];
  }
  const next = end(from);
  if (next >= list.length) return [...list];
  return [...list.slice(0, from), ...list.slice(next, end(next)), ...block, ...list.slice(end(next))];
}

export const removeObjective = removeById;
export const toggleObjective = toggleById;

/* -------------------------------------------- */
/*  Clues (Three Clue Rule)                     */
/* -------------------------------------------- */

export function blankConclusion(id) {
  return { id, text: "", revealed: false };
}

export function blankClue(id, conclusion) {
  return { id, conclusion, text: "", uuid: "", name: "", found: false, source: "", quest: "", after: [], auto: false };
}

/** Is this clue a conclusion of the same quest? */
function isOwnConclusion(clue) {
  return Boolean(clue.source) && !clue.quest;
}

/** A conclusion goes together with its clues - and with the clues of this quest it was itself. */
export function removeConclusion({ conclusions = [], clues = [] }, id) {
  return {
    conclusions: removeById(conclusions, id),
    clues: clues.filter(c => c.conclusion !== id && !(isOwnConclusion(c) && c.source === id))
  };
}

/** The conclusions the group has figured out: the GM opened their eye (and there is something to read). */
export function figuredOut(conclusions = []) {
  return conclusions.filter(c => c.revealed && c.text?.trim());
}

/** A text the GM writes in advance; it joins the description once it is revealed (texts.mjs). */
export function blankText(id) {
  return { id, text: "", revealed: false, after: [], auto: false };
}

/** The prepared texts players read already. */
export function openTexts(texts = []) {
  return texts.filter(t => t.revealed && t.text?.trim());
}

/**
 * Clues that are conclusions themselves follow them: found, with the conclusion's text, once it is
 * figured out - and neither before, so the text of an open question stays where it is (secret mode).
 * @param {object[]} clues
 * @param {(quest: string, id: string) => {shown: boolean, text: string}|null} look
 *        a conclusion by its quest ("" = the clues' own) and id; null if it is gone - then the clue stays as it is
 * @returns {object[]|null}   the clues, or null if nothing changes
 */
export function followConclusions(clues = [], look) {
  let changed = false;
  const list = clues.map(clue => {
    const from = clue.source ? look(clue.quest ?? "", clue.source) : null;
    if (!from) return clue;
    const text = from.shown ? from.text : "";
    if (Boolean(clue.found) === from.shown && (clue.text ?? "") === text) return clue;
    changed = true;
    return { ...clue, found: from.shown, text };
  });
  return changed ? list : null;
}

/**
 * Conclusions with their clues and counts, in the order of the conclusions.
 * Clues of a conclusion that no longer exists are left out.
 * @returns {Array<object & {clues: object[], found: number, total: number, few: boolean}>}
 */
export function clueGroups(conclusions = [], clues = [], minimum = MIN_CLUES) {
  return conclusions.map(conclusion => {
    const own = clues.filter(c => c.conclusion === conclusion.id);
    const found = own.filter(c => c.found).length;
    return { ...conclusion, clues: own, found, total: own.length, few: own.length < minimum };
  });
}

/**
 * Clues players see: found ones of existing conclusions, in the order they were written down.
 * Not the quest's own conclusions - those have a card (and a log entry) of their own.
 */
export function foundClues(conclusions = [], clues = []) {
  const known = new Set(conclusions.map(c => c.id));
  return clues.filter(c => c.found && known.has(c.conclusion) && !isOwnConclusion(c));
}

/**
 * The board as players see it: every conclusion they figured out with the found clues that led
 * there, and the other found clues loose - how those fit together is still theirs to work out.
 * @returns {{sets: Array<object & {clues: object[]}>, loose: object[]}}
 */
export function playerBoard(conclusions = [], clues = []) {
  const sets = figuredOut(conclusions).map(conclusion => ({
    ...conclusion,
    clues: clues.filter(c => c.found && c.conclusion === conclusion.id)
  }));
  const solved = new Set(sets.map(set => set.id));
  return { sets, loose: foundClues(conclusions, clues).filter(c => !solved.has(c.conclusion)) };
}

/** What a clue is called in a notification or list: its text, else the linked document's name. */
export function clueLabel(clue) {
  return clue.text?.trim() || clue.name || "";
}

/* -------------------------------------------- */
/*  Rewards                                     */
/* -------------------------------------------- */

/** Is there anything to hand out or to tell? */
export function hasRewards(rewards = {}) {
  return Boolean(rewards.items?.length
    || Object.values(rewards.currency ?? {}).some(n => n > 0)
    || rewards.text?.trim());
}

/**
 * Reward items before the hand-out: the GM sees all of them (the hidden ones marked),
 * players only the ones the GM revealed.
 */
export function rewardItemsFor(items = [], isGM = false) {
  return (isGM ? items : items.filter(item => item.revealed)).map(item => ({ ...item, hidden: !item.revealed }));
}

/** A dropped item: a new line, or one more of the same item. */
export function addRewardItem(items, item) {
  if (items.some(i => i.uuid === item.uuid)) {
    return items.map(i => (i.uuid === item.uuid ? { ...i, quantity: i.quantity + 1 } : i));
  }
  return [...items, { quantity: 1, ...item }];
}

/** Same amount for everyone, the rest stays over. */
export function splitAmount(amount, count) {
  if (count < 1) return { each: 0, rest: amount };
  const each = Math.floor(amount / count);
  return { each, rest: amount - each * count };
}

/**
 * Who gets what.
 * @param {object} rewards     `system.rewards`
 * @param {{items: Record<string, string>, currency: Record<string, string>}} choices
 *   item id → actor id; currency key → actor id or "split"
 * @param {{party?: string|null, characters?: string[]}} recipients   actor ids
 *   "split": every character gets the same; the rest goes to the party, else to the first character.
 * @returns {Map<string, {items: object[], currency: Record<string, number>}>}  in hand-out order
 */
export function rewardPlan(rewards, choices, { party = null, characters = [] } = {}) {
  const plan = new Map();
  const share = id => {
    if (!plan.has(id)) plan.set(id, { items: [], currency: {} });
    return plan.get(id);
  };
  const giveMoney = (id, key, amount) => {
    if (!id || amount <= 0) return;
    const entry = share(id);
    entry.currency[key] = (entry.currency[key] ?? 0) + amount;
  };

  for (const item of rewards.items ?? []) {
    const id = choices.items?.[item.id];
    if (id) share(id).items.push(item);
  }
  for (const [key, amount] of Object.entries(rewards.currency ?? {})) {
    if (!(amount > 0)) continue;
    const choice = choices.currency?.[key];
    if (choice !== "split") {
      giveMoney(choice, key, amount);
      continue;
    }
    const { each, rest } = splitAmount(amount, characters.length);
    for (const id of characters) giveMoney(id, key, each);
    giveMoney(party ?? characters[0], key, rest);
  }
  return plan;
}

/** "Health Stim ×2" */
export function itemLabel(item) {
  return item.quantity > 1 ? `${item.name} ×${item.quantity}` : item.name;
}

/**
 * "3 Bytes, 1 Chunks" in the order of `currencies`.
 * @param {Record<string, number>} amounts
 * @param {Array<{key: string, label: string}>} currencies
 */
export function currencyLabel(amounts = {}, currencies = []) {
  return currencies.filter(c => amounts[c.key] > 0).map(c => `${amounts[c.key]} ${c.label}`).join(", ");
}

/**
 * Can an amount be split among the characters? Only if there are two or more
 * and every one of them gets at least one.
 */
export function canSplit(amount, count) {
  return count > 1 && amount >= count;
}

/**
 * A reward plan as lines for people: [{actor: "Vanya", text: "Gear, 1 Bits"}].
 * @param {Map<string, {items: object[], currency: Record<string, number>}>} plan  from `rewardPlan`
 * @param {(id: string) => string} nameOf
 * @param {Array<{key: string, label: string}>} currencies
 */
export function planLines(plan, nameOf, currencies = []) {
  const lines = [];
  for (const [id, share] of plan) {
    const parts = share.items.map(itemLabel);
    const money = currencyLabel(share.currency, currencies);
    if (money) parts.push(money);
    if (parts.length) lines.push({ actor: nameOf(id), text: parts.join(", ") });
  }
  return lines;
}

/* -------------------------------------------- */
/*  Follow-ups and sessions                     */
/* -------------------------------------------- */

/* -------------------------------------------- */
/*  Next quests                                 */
/* -------------------------------------------- */

/** How a quest may end for its next quest to come: completed, failed, or any end (abandoned too). */
export const NEXT_WHEN = ["completed", "failed", "any"];

export function blankNext(id) {
  return { id, quest: "", when: "completed" };
}

/** Does a next-quest row go off at this status? */
export function nextFires(when, status) {
  return when === "any" ? isClosed(status) : status === when;
}

/**
 * What a quest's status change sets off: the next quests to reveal (their row goes off now)
 * and the ones to take back (their row went off before, and no longer does - reopened).
 * @param {Array<{quest: string, when: string}>} next
 * @returns {{reveal: string[], takeBack: string[]}}   quest uuids
 */
export function nextChanges(next = [], was, now) {
  const reveal = new Set();
  const takeBack = new Set();
  for (const row of next) {
    if (!row.quest) continue;
    const before = nextFires(row.when, was);
    const after = nextFires(row.when, now);
    if (!before && after) reveal.add(row.quest);
    else if (before && !after) takeBack.add(row.quest);
  }
  for (const uuid of reveal) takeBack.delete(uuid);
  return { reveal: [...reveal], takeBack: [...takeBack] };
}

/**
 * May a quest that another one revealed be hidden again? Only while nothing has happened in it:
 * still active, its last reveal came from that quest (the log entry's ref), and nothing was
 * logged after that reveal's batch.
 * @param {{status: string, log?: object[]}} quest   the next quest's data
 * @param {string} from   the uuid of the quest that revealed it
 */
export function untouchedSince(quest, from) {
  if (quest.status !== "active") return false;
  const log = quest.log ?? [];
  const reveal = log.filter(entry => entry.kind === "revealed").at(-1);
  if (!reveal || reveal.ref !== from) return false;
  return log.every(entry => (entry.time ?? 0) <= (reveal.time ?? 0));
}

export function blankFollowUp(id, session = null) {
  return { id, text: "", session, done: false };
}

/** Is a follow-up due in this session? Open, with a session number that has come. */
export function isDue(followUp, session) {
  return session > 0 && !followUp.done && followUp.session > 0 && followUp.session <= session;
}

/** Follow-ups due now (oldest first). */
export function dueFollowUps(followUps = [], session = 0) {
  return followUps.filter(f => isDue(f, session)).sort((a, b) => a.session - b.session);
}

/** Open follow-ups still to come (by session; without a number last). */
export function upcomingFollowUps(followUps = [], session = 0) {
  return followUps
    .filter(f => !f.done && !isDue(f, session))
    .sort((a, b) => (a.session ?? Infinity) - (b.session ?? Infinity));
}

/* -------------------------------------------- */
/*  Notifications                               */
/* -------------------------------------------- */

/**
 * What players should hear about after an update.
 * @param {{status: string, urgent?: boolean, objectives: object[], conclusions?: object[], clues?: object[], texts?: object[]}} before
 * @param {{status: string, urgent?: boolean, objectives: object[], conclusions?: object[], clues?: object[], texts?: object[]}} after
 * @returns {Array<{kind: string, status?: string, ref?: string, text?: string}>}   ref: the id of the objective, clue, conclusion or text
 */
export function questEvents(before, after) {
  const wasVisible = before.status !== "hidden";
  const isVisible = after.status !== "hidden";
  if (!isVisible) return [];
  // A freshly revealed quest is one message; its objectives come with it.
  if (!wasVisible) return [{ kind: "revealed" }];

  const events = [];
  if (isUrgent(after) && !isUrgent(before)) events.push({ kind: "urgent" });
  const old = new Map((before.objectives ?? []).map(o => [o.id, o]));
  for (const o of after.objectives ?? []) {
    if (!o.revealed) continue;
    const prev = old.get(o.id);
    if (!prev?.revealed) {
      events.push({ kind: "objective-revealed", ref: o.id, text: o.text });
      // Done already (e.g. a chain coming back): both, so the log has it again.
      if (o.done && prev) events.push({ kind: "objective-done", ref: o.id, text: o.text });
    } else if (o.done && !prev.done) events.push({ kind: "objective-done", ref: o.id, text: o.text });
  }
  const wasFound = new Set(foundClues(before.conclusions, before.clues).map(c => c.id));
  for (const clue of foundClues(after.conclusions, after.clues)) {
    if (!wasFound.has(clue.id)) events.push({ kind: "clue", ref: clue.id, text: clueLabel(clue) });
  }
  const wasClear = new Set(figuredOut(before.conclusions).map(c => c.id));
  for (const conclusion of figuredOut(after.conclusions)) {
    if (!wasClear.has(conclusion.id)) events.push({ kind: "conclusion", ref: conclusion.id, text: conclusion.text });
  }
  const wasOpen = new Set(openTexts(before.texts).map(t => t.id));
  for (const text of openTexts(after.texts)) {
    if (!wasOpen.has(text.id)) events.push({ kind: "text", ref: text.id, text: excerpt(text.text) });
  }
  if (after.status !== before.status && isClosed(after.status)) events.push({ kind: "closed", status: after.status });
  return events;
}

/* -------------------------------------------- */
/*  Log and chronicle                           */
/* -------------------------------------------- */

/**
 * What goes into a quest's log after an update: what the players heard about (questEvents),
 * and the hand-out of the rewards (the chat already tells that one).
 * @param {object} before   snapshot (visibility.mjs), with `handedOut` and `received`
 * @param {object} after
 */
export function logEvents(before, after) {
  const events = questEvents(before, after);
  // A quest that comes into view: what the players see of it from then on goes in with it.
  if (before.status === "hidden" && after.status !== "hidden") events.push(...visibleContents(after));
  if (after.status !== "hidden" && after.handedOut && !before.handedOut) {
    events.push({ kind: "rewards", text: (after.received ?? []).map(r => `${r.actor}: ${r.text}`).join("; ") });
  }
  return events;
}

/** What players see of a quest as it is revealed: urgent, revealed objectives (and done), found clues, conclusions, open texts, a closed status. */
function visibleContents(quest) {
  const events = [];
  if (isUrgent(quest)) events.push({ kind: "urgent" });
  for (const o of quest.objectives ?? []) {
    if (!o.revealed) continue;
    events.push({ kind: "objective-revealed", ref: o.id, text: o.text });
    if (o.done) events.push({ kind: "objective-done", ref: o.id, text: o.text });
  }
  for (const clue of foundClues(quest.conclusions, quest.clues)) events.push({ kind: "clue", ref: clue.id, text: clueLabel(clue) });
  for (const conclusion of figuredOut(quest.conclusions)) events.push({ kind: "conclusion", ref: conclusion.id, text: conclusion.text });
  for (const text of openTexts(quest.texts)) events.push({ kind: "text", ref: text.id, text: excerpt(text.text) });
  if (isClosed(quest.status)) events.push({ kind: "closed", status: quest.status });
  return events;
}

/**
 * Log entries for events.
 * @param {Array<{kind: string, status?: string, text?: string}>} events
 * @param {{session?: number, time?: number, id: () => string}} options
 */
export function logEntries(events, { session = 0, time = 0, id }) {
  return events.map(event => ({
    id: id(),
    kind: event.kind,
    ref: event.ref ?? "",
    text: plainLabel(event.text ?? ""),
    status: event.status ?? "",
    session: Math.max(0, Math.floor(Number(session) || 0)),
    time
  }));
}

/**
 * What an update takes back, so its log entry goes again: an objective ticked off or revealed by mistake,
 * a clue unticked, a conclusion or a text hidden, a quest reopened or hidden again, urgent switched off, a hand-out reset.
 * Not when another quest takes over "urgent" (urgentMoved), nor when closing the quest clears it.
 * @returns {Array<{kind: string, status?: string, ref?: string, text?: string}>}
 */
export function logUndos(before, after, { urgentMoved = false } = {}) {
  const undos = [];
  if (before.status !== "hidden" && after.status === "hidden") undos.push({ kind: "revealed" });
  if (isClosed(before.status) && after.status !== before.status) undos.push({ kind: "closed", status: before.status });
  if (before.urgent && !after.urgent && !urgentMoved && !isClosed(after.status) && before.status !== "hidden") undos.push({ kind: "urgent" });
  const now = new Map((after.objectives ?? []).map(o => [o.id, o]));
  for (const o of before.objectives ?? []) {
    const next = now.get(o.id);
    if (!next) continue;
    const ref = { ref: o.id, text: o.text };
    if (o.revealed && !next.revealed) {
      undos.push({ kind: "objective-revealed", ...ref });
      if (o.done) undos.push({ kind: "objective-done", ...ref });
    } else if (o.done && !next.done) undos.push({ kind: "objective-done", ...ref });
  }
  const stillFound = new Set(foundClues(after.conclusions, after.clues).map(c => c.id));
  const stillThere = new Set((after.clues ?? []).map(c => c.id));
  for (const clue of foundClues(before.conclusions, before.clues)) {
    if (stillThere.has(clue.id) && !stillFound.has(clue.id)) undos.push({ kind: "clue", ref: clue.id, text: clueLabel(clue) });
  }
  // Hidden again - not deleted: then the entry stays, as something that did happen.
  const hidden = (list, open) => {
    const still = new Set(open(after[list]).map(e => e.id));
    const kept = new Set((after[list] ?? []).map(e => e.id));
    return open(before[list]).filter(e => kept.has(e.id) && !still.has(e.id));
  };
  for (const conclusion of hidden("conclusions", figuredOut)) undos.push({ kind: "conclusion", ref: conclusion.id, text: conclusion.text });
  for (const text of hidden("texts", openTexts)) undos.push({ kind: "text", ref: text.id, text: excerpt(text.text) });
  if (before.handedOut && !after.handedOut) undos.push({ kind: "rewards" });
  return undos;
}

/**
 * The log without the entries an update took back: for each undo the newest entry that matches
 * (same kind and status; the same objective or clue - older entries without a ref by their text).
 */
export function removeUndone(log = [], undos = []) {
  const list = [...log];
  const matches = (entry, undo) => entry.kind === undo.kind
    && (!undo.status || entry.status === undo.status)
    && (!undo.ref || (entry.ref ? entry.ref === undo.ref : entry.text === plainLabel(undo.text ?? "")));
  for (const undo of undos) {
    let index = -1;
    list.forEach((entry, i) => {
      if (matches(entry, undo) && (index < 0 || (entry.time ?? 0) >= (list[index].time ?? 0))) index = i;
    });
    if (index < 0) continue;
    const [removed] = list.splice(index, 1);
    // A quest hidden again: what came in with its reveal (same moment) goes with it.
    if (undo.kind === "revealed" && removed.time) {
      for (let i = list.length - 1; i >= 0; i--) if (list[i].time === removed.time) list.splice(i, 1);
    }
  }
  return list;
}

/**
 * Log entries by session: the newest session first (0 = before the session count, last),
 * the entries of a session in the order they happened.
 * @returns {Array<{session: number, entries: object[]}>}
 */
export function logBySession(entries = []) {
  const groups = new Map();
  for (const entry of [...entries].sort((a, b) => (a.time ?? 0) - (b.time ?? 0))) {
    const session = entry.session || 0;
    if (!groups.has(session)) groups.set(session, []);
    groups.get(session).push(entry);
  }
  return [...groups].sort((a, b) => b[0] - a[0]).map(([session, list]) => ({ session, entries: list }));
}

/**
 * The chronicle: the logs of several quests, by session (the newest first), and within a session
 * by quest - in the order the quests came up in that session.
 * @param {Array<{uuid: string, name: string, log: object[]}>} quests
 * @param {string} [only]   one quest's uuid, or "all"
 * @returns {Array<{session: number, quests: Array<{uuid: string, name: string, entries: object[]}>}>}
 */
export function chronicle(quests = [], only = "all") {
  const sessions = new Map();
  for (const quest of quests) {
    if (only !== "all" && quest.uuid !== only) continue;
    for (const { session, entries } of logBySession(quest.log)) {
      if (!sessions.has(session)) sessions.set(session, []);
      sessions.get(session).push({ uuid: quest.uuid, name: quest.name, entries });
    }
  }
  const first = quest => quest.entries[0]?.time ?? 0;
  return [...sessions].sort((a, b) => b[0] - a[0]).map(([session, list]) => ({
    session,
    quests: list.sort((a, b) => (first(a) - first(b)) || a.name.localeCompare(b.name))
  }));
}

/**
 * The chronicle as Markdown (for session notes): a heading per session, one per quest, a line per entry.
 * @param {Array<{title: string, quests: Array<{name: string, entries: Array<{label: string, text?: string}>}>}>} sessions
 *        as the Chronicle area shows them (labels already translated)
 */
export function chronicleMarkdown(sessions = []) {
  const blocks = sessions.map(session => [
    `## ${session.title}`,
    ...session.quests.map(quest => [
      "",
      `### ${quest.name}`,
      ...quest.entries.map(entry => `- ${entry.text ? `${entry.label}: ${entry.text}` : entry.label}`)
    ].join("\n"))
  ].join("\n"));
  return blocks.length ? `${blocks.join("\n\n")}\n` : "";
}

/* -------------------------------------------- */
/*  Text                                        */
/* -------------------------------------------- */

const HTML_ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" };

export function escapeHtml(text = "") {
  return String(text).replace(/[&<>"']/g, c => HTML_ESCAPES[c]);
}

/** Plain text with line breaks → safe HTML (enrichment of @UUID links happens afterwards). */
export function plainToHtml(text = "") {
  return escapeHtml(text.trim()).replace(/\r?\n/g, "<br>");
}

/** Plain text for a notification: "@UUID[…]{Label}" becomes "Label". */
export function plainLabel(text = "") {
  return String(text)
    .replace(/@\w+\[[^\]]*\]\{([^}]*)\}/g, "$1")
    .replace(/@\w+\[([^\]]*)\]/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

/** The beginning of a longer text, for a log line or an announcement: plain, and cut after a whole word. */
export function excerpt(text = "", max = 90) {
  const plain = plainLabel(text);
  if (plain.length <= max) return plain;
  const cut = plain.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return `${(space > max / 2 ? cut.slice(0, space) : cut).replace(/[\s.,;:–-]+$/, "")} …`;
}

/**
 * The tabs of a quest: Overview always, Clues, Log and GM only when there is something in them.
 * The tab opened last stays open while it exists; otherwise Overview - or, if Overview is
 * empty, the next tab with something in it.
 * @param {{overview?: boolean, clues?: boolean, log?: boolean, gm?: boolean}} parts   which tabs have content
 * @param {string} [saved]   the tab opened last for this quest
 */
export function questTabs({ overview = true, clues = false, log = false, gm = false } = {}, saved = "") {
  const ids = ["overview", ...(clues ? ["clues"] : []), ...(log ? ["log"] : []), ...(gm ? ["gm"] : [])];
  const active = ids.includes(saved) ? saved : (!overview && ids[1]) || "overview";
  return { ids, active };
}
