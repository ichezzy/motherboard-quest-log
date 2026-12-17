/**
 * Next quests: what comes after a quest.
 *
 * A quest lists its next quests (system.next), each with how it has to end: completed, failed
 * or any end. When it ends that way, the next quest is revealed by itself - announced and
 * logged like a reveal by hand. Reopened, the quest takes it back: the next quest is hidden
 * again, as long as nothing has happened in it yet (untouchedSince in logic.mjs).
 * Several rows: different ways on (completed → B, failed → C).
 *
 * Objectives can wait for a quest too (their After field, "quest:<when>:<uuid>"): when that
 * quest ends as they say, they are revealed; when it is reopened, they are hidden and unticked
 * again, like any chain (chainObjectives in logic.mjs).
 * It runs on the client that changed the status (the GM's).
 */
import { PAGE_TYPE } from "./constants.mjs";
import { nextChanges, untouchedSince, chainObjectives, questsWaitedFor } from "./logic.mjs";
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
    followOn(page, was, page.system.status)
      .then(() => wakeWaiting(page, was))
      .catch(err => console.error("Quest Log | next quests:", err));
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

/** Objectives in other quests that wait for this one: revealed, or taken back, as its status changed. */
async function wakeWaiting(page, was) {
  const quests = { was: uuid => (uuid === page.uuid ? was : statusOf(uuid)), is: statusOf };
  for (const quest of allQuests()) {
    if (quest.uuid === page.uuid) continue;
    const objectives = quest._source.system.objectives ?? [];
    if (!objectives.some(o => questsWaitedFor(o).some(q => q.uuid === page.uuid))) continue;
    // Only the quest's status changed: the objectives are the same before and after.
    const chained = chainObjectives(objectives, objectives, quests);
    if (chained) await quest.update({ "system.objectives": chained });
  }
}

function questAt(uuid) {
  const doc = fromUuidSync(uuid);
  return doc?.type === PAGE_TYPE ? doc : null;
}

/** A quest's status now; undefined if it doesn't exist. */
function statusOf(uuid) {
  return questAt(uuid)?.system.status;
}

/** Quest statuses for the chain in an update that doesn't change any (order.mjs). */
export const currentStatuses = { was: statusOf, is: statusOf };

/**
 * The quests a quest follows: those that list it as a next quest - as far as this user may see them.
 * @returns {Array<{uuid: string, name: string}>}
 */
export function followsFrom(page, user = game.user) {
  return allQuests()
    .filter(other => other.uuid !== page.uuid && (other.system.next ?? []).some(row => row.quest === page.uuid) && canSee(other, user))
    .map(other => ({ uuid: other.uuid, name: other.name }));
}
