/**
 * Next quests: what comes after a quest.
 *
 * A quest lists its next quests (system.next), each with how it has to end: completed, failed
 * or any end. When it ends that way, the next quest is revealed by itself - announced and
 * logged like a reveal by hand. Reopened, the quest takes it back: the next quest is hidden
 * again, as long as nothing has happened in it yet (untouchedSince in logic.mjs).
 * Several rows: different ways on (completed → B, failed → C). Tied together like this, quests
 * form a series (series.mjs).
 *
 * What waits for this quest's end in other quests (waiting.mjs) goes first: a next quest then comes with
 * its objectives in one go - and an objective this quest revealed there doesn't count as "something has
 * happened" when it is taken back. main.mjs registers the two in that order.
 * It runs on the client that changed the status (the GM's).
 */
import { PAGE_TYPE } from "./constants.mjs";
import { nextChanges, untouchedSince } from "./logic.mjs";
import { inOrder } from "./queue.mjs";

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
    const now = page.system.status;
    inOrder("Next quests", () => followOn(page, was, now));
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
