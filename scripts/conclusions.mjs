/**
 * Conclusions the group has figured out, and conclusions as clues.
 *
 * The GM opens a conclusion's eye once the group has figured it out - it never happens by itself.
 * From then on the players see it on the board, with the found clues that led there. In secret mode
 * its text is stored in plain text while the eye is open (secret.mjs), encrypted again when it closes.
 *
 * A conclusion can be a clue for another one, in the same quest or in another: a clue with `source`
 * (the conclusion's id) and `quest` (its quest; "" = the same one). Such a clue follows its conclusion:
 * found, with its text, as soon as that is figured out - and not found any more when the eye closes.
 * The own quest's clues follow in the update itself, before the chronicle writes its entries; other
 * quests get an update of their own, on the client that made the change (the GM's).
 */
import { PAGE_TYPE } from "./constants.mjs";
import { figuredOut, followConclusions, patchById, plainLabel } from "./logic.mjs";
import { allQuests, canSee, personalInfo } from "./visibility.mjs";
import { openSecrets, saveSecrets } from "./secret.mjs";
import { inOrder, inTurn } from "./queue.mjs";
import { tellClosed } from "./waiting.mjs";

const L = key => game.i18n.localize(key);

function questAt(uuid) {
  const doc = uuid ? fromUuidSync(uuid) : null;
  return doc?.type === PAGE_TYPE ? doc : null;
}

/** Conclusions this client is deleting right now, by quest - not the ones it only tidies away (mqlKeep, waiting.mjs). */
const deleted = new Map();

/**
 * How followConclusions looks up a conclusion: `own` are those of the quest the clues belong to.
 * @param {{quest: string, ids: Set<string>}} [gone]   deleted just now: taken back
 */
function lookIn(own, gone) {
  return (quest, id) => {
    const page = quest ? questAt(quest) : null;
    const conclusions = quest ? page?._source.system.conclusions ?? [] : own;
    const conclusion = conclusions.find(c => c.id === id);
    if (!conclusion) return gone && gone.quest === quest && gone.ids.has(id) ? { shown: false, text: "" } : null;
    const shown = figuredOut([conclusion]).length > 0 && page?._source.system.status !== "hidden";
    return { shown, text: conclusion.text };
  };
}

export function registerConclusions() {
  // Before the chronicle's hook (main.mjs), so the log sees the clue as found.
  Hooks.on("preUpdateJournalEntryPage", (page, changes, options) => {
    if (page.type !== PAGE_TYPE) return;
    const { conclusions, clues } = changes.system ?? {};
    if (!Array.isArray(conclusions) && !Array.isArray(clues)) return;
    const source = page._source.system;
    if (Array.isArray(conclusions) && !options?.mqlKeep) {
      const left = new Set(conclusions.map(c => c.id));
      const ids = source.conclusions.map(c => c.id).filter(id => !left.has(id));
      if (ids.length) deleted.set(page.uuid, new Set([...(deleted.get(page.uuid) ?? []), ...ids]));
    }
    const followed = followConclusions(clues ?? source.clues, lookIn(conclusions ?? source.conclusions ?? []));
    if (followed) changes.system.clues = followed;
  });

  // Figured out, taken back, reworded - or the whole quest hidden or revealed: clues elsewhere follow.
  Hooks.on("updateJournalEntryPage", (page, changes, options, userId) => {
    if (page.type !== PAGE_TYPE || userId !== game.user.id) return;
    if (changes.system?.conclusions || changes.system?.status) inOrder("Conclusions", () => tellOthers(page));
  });
}

/** Found clues in other quests that are conclusions of this one (of these: waitRef; or of any), as setOffBy lists them. */
export function clueIn(page, refs = null) {
  return allQuests().filter(quest => quest.uuid !== page.uuid).flatMap(quest => quest._source.system.clues
    .filter(clue => clue.found && clue.source && clue.quest === page.uuid && (!refs || refs.includes(`conclusion:${clue.source}:`)))
    .map(clue => ({ kind: "clue", label: plainLabel(clue.text), quest: quest.name })));
}

/** Clues in other quests that are conclusions of this one. */
async function tellOthers(page) {
  const gone = { quest: page.uuid, ids: deleted.get(page.uuid) ?? new Set() };
  deleted.delete(page.uuid);
  for (const quest of allQuests()) {
    const before = { ...quest._source.system };
    const { clues = [], conclusions = [] } = before;
    if (quest.uuid === page.uuid || !clues.some(clue => clue.source && clue.quest === page.uuid)) continue;
    const followed = followConclusions(clues, lookIn(conclusions, gone));
    if (!followed) continue;
    await quest.update({ "system.clues": followed });
    tellClosed(quest, before);
  }
}

/** GM: the group has figured this conclusion out - or not yet, after all. */
export async function toggleConclusion(page, id) {
  if (!game.user.isGM) return;
  const revealed = !page._source.system.conclusions.find(c => c.id === id)?.revealed;
  try {
    await inTurn(async () => {
      const { conclusions } = await openSecrets(page);
      await saveSecrets(page, { conclusions: patchById(conclusions, id, { revealed }) });
    });
  } catch (err) {
    ui.notifications.error(err.message);
  }
}

/** The conclusions of a quest with their texts, for the GM; without the secret word only what is readable. */
export async function conclusionsOf(page) {
  try {
    return (await openSecrets(page)).conclusions;
  } catch {
    return page.system.conclusions;
  }
}

/**
 * What a clue that is a conclusion shows: the GM its text at any time, players once it is found.
 * @param {JournalEntryPage} page   the clue's quest
 * @param {object[]} [own]          that quest's conclusions, opened already
 * @returns {Promise<{text: string, missing: boolean, note: string, quest: object|null}>}
 *          quest: the other quest it comes from, if the user may see it
 */
export async function sourceOf(page, clue, own) {
  const other = questAt(clue.quest);
  const quest = other && canSee(other) ? { uuid: other.uuid, name: other.name } : null;
  if (!game.user.isGM) return { text: clue.text, missing: false, note: "", quest };
  const list = clue.quest ? (other ? await conclusionsOf(other) : []) : own ?? await conclusionsOf(page);
  const conclusion = list.find(c => c.id === clue.source);
  const text = conclusion?.text?.trim() || clue.text;
  const note = text ? "" : L(conclusion ? "MQL.View.ConclusionHidden" : "MQL.Clue.ConclusionGone");
  return { text, missing: !conclusion, note, quest };
}

/**
 * The conclusions that can be clues, quest by quest: this one first, then the others by name.
 * @param {JournalEntryPage} page
 * @param {object[]} own   this quest's conclusions, opened already
 * @returns {Promise<Array<{label: string, options: Array<{quest: string, id: string, label: string}>}>>}
 */
export async function conclusionChoices(page, own) {
  const group = (label, quest, list) => ({
    label,
    options: list.filter(c => c.text?.trim()).map(c => ({ quest, id: c.id, label: plainLabel(c.text) }))
  });
  const others = allQuests()
    .filter(quest => quest.uuid !== page.uuid && quest.system.conclusions.length)
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true }));
  const groups = [group(L("MQL.Edit.ThisQuest"), "", own)];
  for (const quest of others) {
    const personal = personalInfo(quest)?.label;
    groups.push(group(personal ? `${quest.name} (${personal})` : quest.name, quest.uuid, await conclusionsOf(quest)));
  }
  return groups.filter(g => g.options.length);
}
