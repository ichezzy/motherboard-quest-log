/**
 * Who sees a quest.
 *
 * The status decides: "hidden" sets the page's default ownership to None, every other status
 * to Observer. A personal quest (one with characters) keeps the default at None and gives the
 * players of those characters their own entry instead (questOwnership in logic.mjs). When a
 * character changes hands, its quests follow.
 * Note: Foundry 14 sends all journal pages to every client. "Hidden" means "not shown",
 * not "secret" - see the hint on the GM brief.
 */
import { PAGE_TYPE } from "./constants.mjs";
import { questOwnership, sameSet, sameAudience, isClosed, seenObjectives } from "./logic.mjs";

/** Quest state right before an update, kept only on the client that makes the update. */
const pending = new Map();

/** The parts of a quest that notifications compare. */
export function snapshot(page) {
  return snapshotOf(page._source.system);
}

/** The same for quest data (system source) - also for data that isn't saved yet (chronicle.mjs). */
export function snapshotOf(source) {
  return {
    status: source.status,
    urgent: Boolean(source.urgent),
    // As the players see them: a sub-objective only with its main objective
    objectives: seenObjectives(foundry.utils.deepClone(source.objectives ?? [])),
    // Texts only of the ones the group has figured out
    conclusions: (source.conclusions ?? []).map(c => ({ id: c.id, revealed: Boolean(c.revealed), text: c.revealed ? c.text ?? "" : "" })),
    clues: foundry.utils.deepClone(source.clues ?? []),
    texts: (source.texts ?? []).map(t => ({ id: t.id, revealed: Boolean(t.revealed), text: t.revealed ? t.text ?? "" : "" })),
    countdowns: (source.countdowns ?? []).map(({ id, name, revealed, ran = 0 }) => ({ id, name, revealed, ran })),
    handedOut: Boolean(source.rewards?.handedOut),
    received: foundry.utils.deepClone(source.rewards?.received ?? [])
  };
}

/** State before the update that just arrived (once). */
export function takeSnapshot(uuid) {
  const before = pending.get(uuid);
  pending.delete(uuid);
  return before;
}

/** May this user see the quest at all? */
export function canSee(page, user = game.user) {
  if (user.isGM) return true;
  return page.system.status !== "hidden" && page.testUserPermission(user, "OBSERVER");
}

/**
 * The players of a personal quest: users (not GMs) who own one of its characters.
 * @param {string[]} characters  actor UUIDs
 * @returns {string[]|null}  user ids; null for a group quest
 */
export function questViewers(characters = []) {
  if (!characters?.length) return null;
  const actors = characters.map(uuid => fromUuidSync(uuid)).filter(Boolean);
  return game.users.filter(user => !user.isGM && actors.some(actor => actor.testUserPermission(user, "OWNER"))).map(user => user.id);
}

/** The names of a personal quest's characters (deleted ones are left out). */
export function characterNames(characters = []) {
  return (characters ?? []).map(uuid => fromUuidSync(uuid)?.name).filter(Boolean);
}

/**
 * How a personal quest is marked. Players see "Personal"; the GM sees whose it is:
 * "Personal · Sable" in the list and the view, "Sable" on the tracker.
 * @returns {{label: string, short: string}|null}  null for a group quest
 */
export function personalInfo(page, user = game.user) {
  const characters = page.system.characters ?? [];
  if (!characters.length) return null;
  const personal = game.i18n.localize("MQL.Log.Personal");
  const names = user.isGM ? characterNames(characters).join(", ") : "";
  if (!names) return { label: personal, short: personal };
  return { label: game.i18n.format("MQL.Log.PersonalFor", { names }), short: names };
}

/**
 * The characters that have personal quests, by name - the GM's filter in the Quest Log.
 * @returns {Array<{uuid: string, name: string, img: string}>}
 */
export function personalCharacters(quests = allQuests()) {
  const uuids = new Set(quests.flatMap(page => page.system.characters ?? []));
  return [...uuids]
    .map(uuid => fromUuidSync(uuid))
    .filter(Boolean)
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(actor => ({ uuid: actor.uuid, name: actor.name, img: actor.img }));
}

/** All quest pages of the world, in every journal. */
export function allQuests() {
  return game.journal.contents.flatMap(journal => journal.pages.contents.filter(page => page.type === PAGE_TYPE));
}

export function registerVisibility() {
  // New quests start hidden - also in journals the players can read.
  Hooks.on("preCreateJournalEntryPage", page => {
    if (page.type !== PAGE_TYPE) return;
    const viewers = questViewers(page.system.characters);
    page.updateSource({ ownership: questOwnership(page.system.status, viewers, page._source.ownership) });
  });

  // Changes arrive here already cleaned and expanded (Foundry expands "system.status" keys first).
  Hooks.on("preUpdateJournalEntryPage", (page, changes) => {
    if (page.type !== PAGE_TYPE) return;
    const status = changes.system?.status;
    const statusChanged = Boolean(status) && (status !== page.system.status);
    const characters = changes.system?.characters;
    const charactersChanged = Array.isArray(characters) && !sameSet(characters, page.system.characters);
    if (statusChanged || charactersChanged) {
      const viewers = questViewers(charactersChanged ? characters : page.system.characters);
      const ownership = questOwnership(statusChanged ? status : page.system.status, viewers, page._source.ownership);
      changes.ownership = { ...(changes.ownership ?? {}), ...ownership };
    }
    // A closed quest is no longer urgent.
    if (statusChanged && isClosed(status)) changes.system.urgent = false;
    pending.set(page.uuid, snapshot(page));
  });

  // One urgent quest for the group and one per character: marking one clears the others of the same audience
  // (also when an urgent quest moves to another audience).
  Hooks.on("createJournalEntryPage", (page, options, userId) => {
    if (page.type === PAGE_TYPE && userId === game.user.id && page.system.urgent) clearOtherUrgent(page);
  });
  Hooks.on("updateJournalEntryPage", (page, changes, options, userId) => {
    if (page.type !== PAGE_TYPE || userId !== game.user.id) return;
    const moved = Array.isArray(changes.system?.characters) && page.system.urgent;
    if (changes.system?.urgent === true || moved) clearOtherUrgent(page);
  });

  // A character with personal quests changed hands.
  Hooks.on("updateActor", (actor, changes, options, userId) => {
    if ((userId === game.user.id) && ("ownership" in changes)) syncCharacterQuests(actor);
  });
  // A deleted character: its players lose the quest (the GM takes the character off in the edit window).
  Hooks.on("deleteActor", (actor, options, userId) => {
    if (userId === game.user.id) syncCharacterQuests(actor);
  });
}

/**
 * A character changed hands (or lost a player): its personal quests follow.
 * Runs on the client that changed the actor - a GM, since only GMs change ownership.
 */
export async function syncCharacterQuests(actor) {
  const byJournal = new Map();
  for (const page of allQuests()) {
    if (!page.system.characters?.includes(actor.uuid)) continue;
    const ownership = questOwnership(page.system.status, questViewers(page.system.characters), page._source.ownership);
    const current = page._source.ownership;
    if (Object.entries(ownership).every(([id, level]) => current[id] === level)) continue;
    if (!byJournal.has(page.parent)) byJournal.set(page.parent, []);
    byJournal.get(page.parent).push({ _id: page.id, ownership });
  }
  for (const [journal, updates] of byJournal) await journal.updateEmbeddedDocuments("JournalEntryPage", updates);
}

async function clearOtherUrgent(page) {
  const byJournal = new Map();
  for (const other of allQuests()) {
    if (other.uuid === page.uuid || !other.system.urgent) continue;
    if (!sameAudience(page.system.characters, other.system.characters)) continue;
    if (!byJournal.has(other.parent)) byJournal.set(other.parent, []);
    byJournal.get(other.parent).push({ _id: other.id, "system.urgent": false });
  }
  // mqlUrgentMoved: the other quest's "Marked urgent" log entry stays (chronicle.mjs).
  for (const [journal, updates] of byJournal) {
    await journal.updateEmbeddedDocuments("JournalEntryPage", updates, { mqlUrgentMoved: true });
  }
}
