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
    countdowns: (q.countdowns ?? []).filter(c => c.revealed && (c.current > 0 || keep.has(`${q.uuid}/${c.id}`)))
      .map(({ id, name, current, start }) => ({ id, name, current, start, done: current <= 0 })),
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
 * What the tracker has open right now: quest uuid → ids of its open objectives, and of its countdowns with
 * what they are at (id@4) - so each tick counts as something new.
 * @param {ReturnType<typeof trackerQuests>} list
 * @returns {Map<string, Set<string>>}
 */
export function trackerSnapshot(list = []) {
  return new Map(list.filter(q => !q.done).map(q => [q.uuid, new Set([
    ...q.objectives.filter(o => !o.done).map(o => o.id),
    ...(q.countdowns ?? []).filter(c => !c.done).map(c => `${c.id}@${c.current}`)
  ])]));
}

/**
 * What changed on the tracker since it was last drawn: new things light up, finished things
 * are crossed out and fade. Something hidden again or deleted just goes.
 * Keys: a quest's uuid, "uuid/objectiveId" or "uuid/countdownId".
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
    for (const id of ids) if (!was.has(id)) fresh.push(`${uuid}/${id.split("@")[0]}`);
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
      const [ref, value] = id.split("@");
      const objective = value === undefined && quest?.objectives?.find(o => o.id === id);
      const countdown = value !== undefined && quest?.countdowns?.find(c => c.id === ref);
      if (objective?.done && objective.revealed) done.push(`${uuid}/${id}`);
      else if (countdown?.revealed && countdown.current <= 0) done.push(`${uuid}/${ref}`);
    }
  }
  return { fresh, done };
}

/* -------------------------------------------- */
/*  Editing objectives                          */
/* -------------------------------------------- */

export function blankObjective(id) {
  return { id, text: "", revealed: false, done: false, optional: false, sub: false, after: [], auto: false };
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
export function doneFromSubs(list) {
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
 * The objective of the same quest an After entry means: its id alone ("o1"), or as the picker writes it
 * ("objective:o1:"). Null for anything else: a clue, a conclusion, something in another quest (waiting-logic.mjs).
 */
function objectiveHere(ref) {
  return /^(?:objective:)?([^:]+):?$/.exec(ref)?.[1] ?? null;
}

/**
 * The After entries of an objective that count: objectives of the same quest only if they stand
 * above it - so a chain can't go round in a circle; moved below, a link rests until it is moved back.
 */
export function countingAfter(objectives = [], index = 0) {
  const resting = new Set(objectives.slice(index).map(o => o.id));
  return (objectives[index]?.after ?? []).filter(ref => !resting.has(objectiveHere(ref)));
}

/** The others: links to objectives that stand below it right now (or to itself). */
export function restingAfter(objectives = [], index = 0) {
  const counting = new Set(countingAfter(objectives, index));
  return (objectives[index]?.after ?? []).filter(ref => !counting.has(ref));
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

/**
 * What the GM changed in a list, on top of what was saved in the meantime (something opened by itself,
 * say): entry by entry and field by field, the GM's changes win.
 * @param {object[]} base    the list as it was stored when the GM changed it
 * @param {object[]} mine    the GM's version of it; may leave fields out - those stay as they are
 * @param {object[]} saved   the list as it is stored now
 */
export function rebase(base = [], mine = [], saved = []) {
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const [was, now] = [base, saved].map(list => new Map(list.map(entry => [entry.id, entry])));
  const list = mine.filter(entry => now.has(entry.id) || !was.has(entry.id)).map(entry => {
    const old = was.get(entry.id) ?? {};
    const changed = Object.entries(entry).filter(([key, value]) => !same(value, old[key]));
    return { ...(now.get(entry.id) ?? entry), ...Object.fromEntries(changed) };
  });
  return [...list, ...saved.filter(entry => !was.has(entry.id))];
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
  return { id, conclusion, text: "", uuid: "", name: "", found: false, source: "", quest: "", after: [], auto: false, held: false };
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

/**
 * Clues whose link players can see now are found by it. Not one that was taken back while they could
 * (`held`) - until the link has been closed and opened again.
 * @param {object[]} clues
 * @param {(uuid: string) => boolean} isOpen   may a player see what it links to?
 * @returns {object[]|null}   the clues, or null if nothing changes
 */
export function findByLink(clues = [], isOpen) {
  let changed = false;
  const list = clues.map(clue => {
    const open = Boolean(clue.uuid) && isOpen(clue.uuid);
    if (clue.held && !open) return (changed = true) && { ...clue, held: false };
    if (clue.found || clue.held || !open) return clue;
    changed = true;
    return { ...clue, found: true };
  });
  return changed ? list : null;
}

/** Marks clues taken back in an update while players can see what they link to (see findByLink), and unmarks found ones. */
export function holdBack(before = [], clues = [], isOpen) {
  const found = new Set(before.filter(clue => clue.found).map(clue => clue.id));
  let changed = false;
  const list = clues.map(clue => {
    const held = !clue.found && Boolean(clue.uuid) && (Boolean(clue.held) || (found.has(clue.id) && isOpen(clue.uuid)));
    if (held === Boolean(clue.held)) return clue;
    changed = true;
    return { ...clue, held };
  });
  return changed ? list : null;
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
  if (quest.status !== "active" || !cameFrom(quest, from)) return false;
  const log = quest.log ?? [];
  const reveal = lastReveal(quest);
  return log.every(entry => (entry.time ?? 0) <= (reveal.time ?? 0));
}

const lastReveal = quest => (quest.log ?? []).filter(entry => entry.kind === "revealed").at(-1);

/** Was it this quest that revealed it (the last time)? */
export function cameFrom(quest, from) {
  return lastReveal(quest)?.ref === from;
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
 * @param {{status: string, urgent?: boolean, objectives: object[], conclusions?: object[], clues?: object[], texts?: object[], countdowns?: object[]}} before
 * @param {{status: string, urgent?: boolean, objectives: object[], conclusions?: object[], clues?: object[], texts?: object[], countdowns?: object[]}} after
 * @returns {Array<{kind: string, status?: string, ref?: string, text?: string}>}   ref: the id of the objective, clue, conclusion, text or countdown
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
  const countdowns = new Map((before.countdowns ?? []).map(c => [c.id, c]));
  for (const c of after.countdowns ?? []) {
    if (!c.revealed) continue;
    const prev = countdowns.get(c.id);
    if (!prev?.revealed) events.push({ kind: "countdown", ref: c.id, text: c.name });
    if (c.ran > (prev?.revealed ? prev.ran : 0)) events.push({ kind: "countdown-out", ref: c.id, text: c.name });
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
 * @param {object[]} [log]  the quest's log so far
 */
export function logEvents(before, after, log = []) {
  // A countdown whose eye opens again after it has run out: hiding it took nothing back (logUndos), so its entries are there.
  const ran = new Map((before.countdowns ?? []).map(c => [c.id, c.ran]));
  const again = ({ kind, ref }) => kind.startsWith("countdown") && ran.get(ref) > 0
    && ran.get(ref) === after.countdowns.find(c => c.id === ref).ran && log.some(entry => entry.kind === kind && entry.ref === ref);
  const events = questEvents(before, after).filter(event => !again(event));
  // A quest that comes into view: what the players see of it from then on goes in with it.
  if (before.status === "hidden" && after.status !== "hidden") events.push(...visibleContents(after));
  if (after.status !== "hidden" && after.handedOut && !before.handedOut) {
    events.push({ kind: "rewards", text: (after.received ?? []).map(r => `${r.actor}: ${r.text}`).join("; ") });
  }
  return events;
}

/** What players see of a quest as it is revealed: urgent, revealed objectives (and done), found clues, conclusions, open texts, countdowns, a closed status. */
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
  for (const c of quest.countdowns ?? []) {
    if (!c.revealed) continue;
    events.push({ kind: "countdown", ref: c.id, text: c.name });
    if (c.ran > 0) events.push({ kind: "countdown-out", ref: c.id, text: c.name });
  }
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
 * a clue unticked, a conclusion or a text hidden, a countdown turned back up, a quest reopened or hidden again, urgent switched off, a hand-out reset.
 * Deleting something takes it back as well - unless it is only tidied away (kept): then its entry stays, as
 * something that did happen. Not when another quest takes over "urgent" (urgentMoved), nor when closing the
 * quest clears it.
 * @returns {Array<{kind: string, status?: string, ref?: string, text?: string}>}
 */
export function logUndos(before, after, { urgentMoved = false, kept = false } = {}) {
  const undos = [];
  if (before.status !== "hidden" && after.status === "hidden") undos.push({ kind: "revealed" });
  if (isClosed(before.status) && after.status !== before.status) undos.push({ kind: "closed", status: before.status });
  if (before.urgent && !after.urgent && !urgentMoved && !isClosed(after.status) && before.status !== "hidden") undos.push({ kind: "urgent" });
  const now = new Map((after.objectives ?? []).map(o => [o.id, o]));
  for (const o of before.objectives ?? []) {
    const next = now.get(o.id);
    if (!next && kept) continue;
    const ref = { ref: o.id, text: o.text };
    if (o.revealed && !next?.revealed) {
      undos.push({ kind: "objective-revealed", ...ref });
      if (o.done) undos.push({ kind: "objective-done", ...ref });
    } else if (o.done && !next.done) undos.push({ kind: "objective-done", ...ref });
  }
  const gone = (list, open) => {
    const still = new Set(open(after).map(e => e.id));
    const there = new Set((after[list] ?? []).map(e => e.id));
    return open(before).filter(e => !still.has(e.id) && (!kept || there.has(e.id)));
  };
  for (const clue of gone("clues", quest => foundClues(quest.conclusions, quest.clues))) undos.push({ kind: "clue", ref: clue.id, text: clueLabel(clue) });
  for (const conclusion of gone("conclusions", quest => figuredOut(quest.conclusions))) undos.push({ kind: "conclusion", ref: conclusion.id, text: conclusion.text });
  for (const text of gone("texts", quest => openTexts(quest.texts))) undos.push({ kind: "text", ref: text.id, text: excerpt(text.text) });
  const countdowns = new Map((after.countdowns ?? []).map(c => [c.id, c]));
  for (const c of before.countdowns ?? []) {
    const next = countdowns.get(c.id);
    if (!next && kept) continue;
    const ref = { ref: c.id, text: c.name };
    const back = Math.max(0, c.ran - (next?.ran ?? 0));
    for (let i = 0; i < back; i++) undos.push({ kind: "countdown-out", ...ref });
    // Its eye closed: as if nobody had seen it - unless it has run out, that did happen.
    if ((c.revealed || back) && !next?.revealed && !next?.ran) undos.push({ kind: "countdown", ...ref });
  }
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
