/**
 * Order: objectives that come one after the other, and sub-objectives.
 *
 * An objective that waits for others (its After field) is revealed by itself as soon as all of
 * them are done, and hidden again - with the chain below it - when one is taken back
 * (chainObjectives in logic.mjs). A main objective with required sub-objectives is done as
 * those are (orderObjectives). It happens in the update
 * itself, on the client that makes it (the GM's) - before the chronicle writes its entries,
 * so the log and the announcements see it like a reveal by hand.
 * Objectives that wait for another quest are set off when that quest's status changes (next-quests.mjs).
 */

import { PAGE_TYPE } from "./constants.mjs";
import { orderObjectives } from "./logic.mjs";
import { currentStatuses } from "./next-quests.mjs";

export function registerOrder() {
  Hooks.on("preUpdateJournalEntryPage", (page, changes) => {
    if (page.type !== PAGE_TYPE || !Array.isArray(changes.system?.objectives)) return;
    const ordered = orderObjectives(page._source.system.objectives, changes.system.objectives, currentStatuses);
    if (ordered) changes.system.objectives = ordered;
  });
}
