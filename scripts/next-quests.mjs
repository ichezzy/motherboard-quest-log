/**
 * Next quests: what comes after a quest.
 *
 * A quest lists its next quests (system.next), each with how it has to end: completed, failed
 * or any end. When it ends that way, the next quest is revealed by itself - announced and
 * logged like a reveal by hand. Reopened, the quest takes it back: the next quest is hidden
 * again, as long as nothing has happened in it yet (untouchedSince in logic.mjs) - otherwise the GM is told.
 * Several rows: different ways on (completed → B, failed → C). Tied together like this, quests
 * form a series (series.mjs).
 *
 * What waits for this quest's end in other quests (waiting.mjs) goes first: a next quest then comes with
 * its objectives in one go - and an objective this quest revealed there doesn't count as "something has
 * happened" when it is taken back. main.mjs registers the two in that order. Taking back waits until
 * everything else has gone back, also what goes from quest to quest.
 * It runs on the client that changed the status (the GM's).
 */
import { PAGE_TYPE } from "./constants.mjs";
import { nextChanges, nextFires, untouchedSince, cameFrom } from "./logic.mjs";
import { tellTakenBack } from "./waiting.mjs";
import { inOrder, whenIdle } from "./queue.mjs";
import { notice } from "./notices.mjs";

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
    const { reveal, takeBack } = nextChanges(page.system.next, was, page.system.status);
    if (reveal.length) inOrder("Next quests", () => revealNext(page, reveal));
    if (takeBack.length) whenIdle().then(() => inOrder("Next quests", () => hideNext(page, takeBack)));
  });
}

async function revealNext(page, uuids) {
  for (const uuid of uuids) {
    const quest = questAt(uuid);
    if (quest?.system.status === "hidden") await quest.update({ "system.status": "active" }, { mqlFollows: page.uuid });
  }
}

async function hideNext(page, uuids) {
  for (const uuid of uuids) {
    const quest = questAt(uuid);
    if (!quest || quest.system.status === "hidden") continue;
    // Closed that way again in the meantime
    if (page.system.next.some(row => row.quest === uuid && nextFires(row.when, page.system.status))) continue;
    if (untouchedSince(quest._source.system, page.uuid)) {
      await quest.update({ "system.status": "hidden" });
      tellTakenBack(quest.name, 0);
    } else if (cameFrom(quest._source.system, page.uuid)) {
      notice(game.i18n.format("MQL.Wait.NextStays", { quest: quest.name }));
    }
  }
}

function questAt(uuid) {
  const doc = fromUuidSync(uuid);
  return doc?.type === PAGE_TYPE ? doc : null;
}
