/**
 * Waiting: things the GM has prepared open by themselves once what they wait for has happened.
 *
 * An objective, a clue or a prepared text can wait for an objective, a clue, a conclusion, a countdown or the end of
 * a quest - in its own quest or in any other (its After field, waiting-logic.mjs). When all of it has
 * happened, it opens, announced and logged as if the GM had done it; when something is taken back or
 * deleted, it closes and its log entry goes - an objective back to the start, unticked - with everything
 * that waits for it in turn. What the GM opened before its time stays (waiting-logic.mjs). Conclusions
 * never open by themselves: working those out is the group's part.
 *
 * Objectives and clues of the same quest open in the update itself, before the chronicle writes its
 * entries - as do main objectives whose sub-objectives are done. Other quests get an update of their
 * own, on the client that made the change (the GM's) - and so do prepared texts, also those of the same
 * quest: in secret mode they have to be decrypted first, which an update can't wait for. What closed in
 * other quests, the GM is told once everything is done.
 *
 * Update option mqlKeep: what this update deletes is only tidied away - what it set off stays.
 */
import { MODULE_ID, PAGE_TYPE } from "./constants.mjs";
import { NEXT_WHEN, plainLabel } from "./logic.mjs";
import { WAIT_PARTS, waitRef, parseWait, isMet, waitsOn, settle, wakeTexts, adopt, openedBy, closedIn } from "./waiting-logic.mjs";
import { allQuests } from "./visibility.mjs";
import { conclusionsOf } from "./conclusions.mjs";
import { openSecrets, saveSecrets } from "./secret.mjs";
import { inOrder, whenIdle } from "./queue.mjs";
import { notice } from "./notices.mjs";

const L = key => game.i18n.localize(key);
const F = (key, data) => game.i18n.format(key, data);

const ICONS = {
  quest: "fa-solid fa-book-open",
  objective: "fa-solid fa-square-check",
  clue: "fa-solid fa-magnifying-glass",
  conclusion: "fa-solid fa-lightbulb",
  countdown: "fa-solid fa-hourglass-end"
};

function questAt(uuid) {
  const doc = uuid ? fromUuidSync(uuid) : null;
  return doc?.type === PAGE_TYPE ? doc : null;
}

/* ---------- Setting it off ---------- */

const partsOf = system => Object.fromEntries(WAIT_PARTS.map(key => [key, system[key]]));
const stateOf = page => foundry.utils.deepClone(partsOf(page._source.system));

/** Quests as they were before the latest update, on the client that changes them. */
const known = new Map();

/** Another quest that doesn't change right now. */
const standing = uuid => {
  const page = questAt(uuid);
  if (!page) return null;
  const state = partsOf(page._source.system);
  return { was: state, is: state };
};

export function registerWaiting() {
  Hooks.on("preUpdateJournalEntryPage", (page, changes, options) => {
    if (page.type !== PAGE_TYPE || ![...WAIT_PARTS, "texts"].some(key => key in (changes.system ?? {}))) return;
    if (!known.has(page.uuid)) known.set(page.uuid, stateOf(page));
    const was = partsOf(page._source.system);
    const changed = WAIT_PARTS.filter(key => (key === "status" ? changes.system.status : Array.isArray(changes.system[key])));
    const is = { ...was, ...Object.fromEntries(changed.map(key => [key, changes.system[key]])) };
    if (Array.isArray(changes.system.texts)) {
      changes.system.texts = adopt("texts", page._source.system.texts, changes.system.texts, { was, is }, standing) ?? changes.system.texts;
    }
    if (changed.length) Object.assign(changes.system, settle({ was, is }, standing, { keep: options?.mqlKeep }));
  });

  Hooks.on("updateJournalEntryPage", (page, changes, options, userId) => {
    if (page.type !== PAGE_TYPE || !known.has(page.uuid)) return;
    const was = known.get(page.uuid);
    const is = stateOf(page);
    known.set(page.uuid, is);
    if (userId !== game.user.id || !WAIT_PARTS.some(key => key in (changes.system ?? {}))) return;
    const keep = Boolean(options?.mqlKeep);
    inOrder("Waiting", async () => {
      await openPrepared(page, { was, is }, standing, keep);
      await wakeOthers(page.uuid, { was, is }, keep);
    });
  });

  Hooks.on("deleteJournalEntryPage", page => known.delete(page.uuid));
}

/** Objectives, clues and texts in other quests that wait for something in this one. */
async function wakeOthers(uuid, change, keep) {
  const other = quest => (quest === uuid ? change : standing(quest));
  for (const quest of allQuests()) {
    if (quest.uuid === uuid) continue;
    const before = { ...quest._source.system };
    const { objectives = [], clues = [], texts = [] } = before;
    if ([...objectives, ...clues].some(entry => waitsOn(entry, uuid))) {
      const woken = settle(standing(quest.uuid), other, { keep });
      if (woken) await quest.update({ system: woken });
    }
    if (texts.some(text => waitsOn(text, uuid))) await openPrepared(quest, standing(quest.uuid), other, keep);
    tellClosed(quest, before);
  }
}

/* What went back in other quests: one notice for the GM, once everything is done - and a moment later, as
   the GM may be taking back more than one thing, and hidden quests come last (next-quests.mjs). */

const takenBack = new Map();
const MOMENT = 250;

/** What closed in another quest since `before` (its system data). */
export function tellClosed(quest, before) {
  const closed = before.status === "hidden" ? 0 : closedIn(before, quest._source.system);
  if (closed) tellTakenBack(quest.name, closed);
}

/** @param {number} n   how many entries closed; 0 = the quest itself is hidden again */
export function tellTakenBack(name, n) {
  if (!takenBack.size) {
    whenIdle().then(() => new Promise(resolve => setTimeout(resolve, MOMENT))).then(whenIdle).then(() => {
      const list = [...takenBack].map(([quest, count]) => F(count ? "MQL.Wait.TakenBackIn" : "MQL.Wait.TakenBackQuest", { quest, n: count }));
      takenBack.clear();
      notice({ lines: [{ icon: "fa-solid fa-rotate-left", text: F("MQL.Wait.TakenBack", { list: list.join(", ") }) }] });
    });
  }
  takenBack.set(name, n && takenBack.get(name) !== 0 ? (takenBack.get(name) ?? 0) + n : 0);
}

/** Prepared texts of a quest: revealed or taken back. In secret mode that needs the secret word. */
async function openPrepared(page, own, other, keep) {
  if (!wakeTexts(page._source.system.texts, own, other, { keep })) return;
  try {
    const { texts } = await openSecrets(page);
    // Nothing written yet: it stays closed, or it would be out as soon as the GM writes it.
    const woken = wakeTexts(texts, own, other, { keep })?.map((text, i) => (text.text.trim() ? text : texts[i]));
    if (woken?.some((text, i) => text !== texts[i] && text.revealed !== texts[i].revealed)) await saveSecrets(page, { texts: woken });
  } catch (err) {
    console.warn(`${MODULE_ID} | Waiting`, err);
    ui.notifications.warn(F("MQL.Text.Stuck", { quest: page.name }));
  }
}

/* ---------- Deleting ---------- */

/**
 * What stands open because of some entries of a quest, or because of the quest itself: goes with them if
 * they are taken back. For the GM.
 * @param {JournalEntryPage} page
 * @param {string[]|null} refs   the entries (waitRef, without the quest); null = the whole quest
 * @returns {Array<{kind: string, label: string, quest: string}>}   quest: the name of the one it is in, if another
 */
export function setOffBy(page, refs = null) {
  const known = refs && new Set(refs);
  const list = [];
  for (const quest of allQuests()) {
    if (quest.uuid === page.uuid && !refs) continue;
    const from = quest.uuid === page.uuid ? "" : page.uuid;
    const hits = openedBy(quest._source.system, wait => wait.quest === from && (!known || known.has(waitRef(wait.kind, wait.id)))
      && isMet(wait, partsOf(page._source.system)));
    for (const { part, entry, index } of hits) {
      const kind = KIND_OF[part];
      list.push({ kind, label: nameOf(entry, kind, index), quest: from && quest.name });
    }
  }
  return list;
}

const KIND_OF = { objectives: "objective", clues: "clue", texts: "text" };

/* ---------- Showing and picking it ---------- */

const listOf = (page, kind, conclusions) => ({
  objective: page._source.system.objectives, clue: page._source.system.clues, conclusion: conclusions, countdown: page._source.system.countdowns
})[kind] ?? [];

/** What an objective, clue, conclusion or countdown is called in a list. */
function nameOf(entry, kind, index) {
  const text = plainLabel(entry.text ?? "").trim() || (kind === "clue" || kind === "countdown" ? entry.name : "");
  return text || F(`MQL.Wait.Unnamed.${kind}`, { n: index + 1 });
}

/**
 * What an entry waits for, in words. Left out: what no longer exists.
 * @param {JournalEntryPage} page   the entry's quest
 * @param {string[]} after
 * @param {object[]} [own]          that quest's conclusions, opened already
 * @returns {Promise<Array<{ref: string, icon: string, label: string, short: string, met: boolean}>>}
 *          short: for a button with the icon; met: has happened already
 */
export async function waitLabels(page, after = [], own) {
  const labels = await Promise.all(after.map(async ref => {
    const wait = parseWait(ref);
    const quest = wait?.quest ? questAt(wait.quest) : page;
    if (!wait || !quest) return null;
    const icon = ICONS[wait.kind];
    const met = Boolean(isMet(wait, partsOf(quest._source.system)));
    if (wait.kind === "quest") {
      const label = F(`MQL.Edit.AfterQuest.${wait.id}`, { name: wait.quest ? quest.name : L("MQL.Edit.ThisQuest") });
      return { ref, icon, met, label, short: label };
    }
    const conclusions = wait.kind !== "conclusion" ? [] : !wait.quest && own ? own : await conclusionsOf(quest);
    const list = listOf(quest, wait.kind, conclusions);
    const index = list.findIndex(entry => entry.id === wait.id);
    if (index < 0) return null;
    const name = nameOf(list[index], wait.kind, index);
    const label = F(`MQL.Wait.${wait.kind}`, { text: name });
    return wait.quest
      ? { ref, icon, met, label: F("MQL.Wait.In", { label, quest: quest.name }), short: `${quest.name} · ${name}` }
      : { ref, icon, met, label, short: name };
  }));
  return labels.filter(Boolean);
}

/**
 * Everything in a quest something can wait for, in groups for a menu.
 * @param {JournalEntryPage} page   the quest the waiting entry belongs to
 * @param {string} [uuid]           the quest to pick from; "" = the same one
 * @param {object[]} [own]          the page's conclusions, opened already
 * @returns {Promise<Array<{label: string, options: Array<{value: string, label: string}>}>>}
 */
export async function waitChoices(page, uuid = "", own) {
  const quest = uuid ? questAt(uuid) : page;
  if (!quest) return [];
  const conclusions = !uuid && own ? own : await conclusionsOf(quest);
  const group = (kind, keep) => ({
    label: L(`MQL.Wait.Group.${kind}`),
    options: listOf(quest, kind, conclusions).map((entry, index) => ({ entry, option: { value: waitRef(kind, entry.id, uuid), label: nameOf(entry, kind, index) } }))
      .filter(({ entry }) => keep(entry)).map(({ option }) => option)
  });
  const ends = { label: L("MQL.Wait.Group.quest"), options: NEXT_WHEN.map(when => ({ value: waitRef("quest", when, uuid), label: L(`MQL.Edit.NextWhen.${when}`) })) };
  const parts = [
    group("objective", () => true),
    group("clue", clue => !clue.source), // a conclusion as a clue: the conclusion itself is in the list
    group("conclusion", conclusion => conclusion.text?.trim()), // locked: nothing to tell them apart by
    group("countdown", () => true)
  ];
  // Another quest: mostly how it ends. The own one: mostly what happens in it.
  return (uuid ? [ends, ...parts] : [...parts, ends]).filter(g => g.options.length);
}
