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
 * Objectives can wait for a quest too (their After field, "quest:<when>:<uuid>"): when that
 * quest ends as they say, they are revealed; when it is reopened, they are hidden and unticked
 * again, like any chain (chainObjectives in logic.mjs).
 * It runs on the client that changed the status (the GM's).
 */
import { PAGE_TYPE } from "./constants.mjs";
import { nextChanges, untouchedSince, chainObjectives, questsWaitedFor } from "./logic.mjs";
import { allQuests } from "./visibility.mjs";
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
    // Objectives first: a next quest then comes with its objectives in one go - and an objective
    // this quest revealed there doesn't count as "something has happened" when it is taken back.
    inOrder("Next quests", async () => {
      await wakeWaiting(page, was);
      await followOn(page, was, now);
    });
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
