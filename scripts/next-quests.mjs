/**
 * Next quests: what comes after a quest.
 *
 * A quest lists its next quests (system.next), each with how it has to end: completed, failed
 * or any end. When it ends that way, the next quest is revealed by itself - announced and
 * logged like a reveal by hand. Reopened, the quest takes it back: the next quest is hidden
 * again, as long as nothing has happened in it yet (untouchedSince in logic.mjs).
 * Several rows: different ways on (completed → B, failed → C).
 * It runs on the client that changed the status (the GM's).
 */
import { PAGE_TYPE } from "./constants.mjs";
import { nextChanges, untouchedSince } from "./logic.mjs";
import { allQuests, canSee } from "./visibility.mjs";

/** Status right before an update, on the client that makes it. */
const statusBefore = new Map();

export function registerNextQuests() {
  Hooks.on("preUpdateJournalEntryPage", (page, changes) => {
    if (page.type === PAGE_TYPE && changes.system?.status) statusBefore.set(page.uuid, page._source.system.status);
  });
  Hooks.on("updateJournalEntryPage", (page, changes, options, userId) => {
    if (page.type !== PAGE_TYPE || userId !== game.user.id) return;
    const was = statusBefore.get(page.uuid);
    statusBefore.delete(page.uuid);
    if (was === undefined || was === page.system.status) return;
    followOn(page, was, page.system.status).catch(err => console.error("Quest Log | next quests:", err));
  });
}

/** Reveal what comes next, or take it back. */
async function followOn(page, was, now) {
  const { reveal, takeBack } = nextChanges(page.system.next, was, now);
  for (const uuid of reveal) {
    const quest = questAt(uuid);
    if (quest?.system.status === "hidden") await quest.update({ "system.status": "active" }, { mqlFollows: page.uuid });
  }
  for (const uuid of takeBack) {
    const quest = questAt(uuid);
    if (quest && untouchedSince(quest._source.system, page.uuid)) await quest.update({ "system.status": "hidden" });
  }
}

function questAt(uuid) {
  const doc = fromUuidSync(uuid);
  return doc?.type === PAGE_TYPE ? doc : null;
}

/**
 * The quests a quest follows: those that list it as a next quest - as far as this user may see them.
 * @returns {Array<{uuid: string, name: string}>}
 */
export function followsFrom(page, user = game.user) {
  return allQuests()
    .filter(other => other.uuid !== page.uuid && (other.system.next ?? []).some(row => row.quest === page.uuid) && canSee(other, user))
    .map(other => ({ uuid: other.uuid, name: other.name }));
}
