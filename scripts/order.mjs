/**
 * Order: objectives that come one after the other.
 *
 * An objective that waits for others (its After field) is revealed by itself as soon as all of
 * them are done, and hidden again - with the chain below it - when one is taken back
 * (chainObjectives in logic.mjs). It happens in the update
 * itself, on the client that makes it (the GM's) - before the chronicle writes its entries,
 * so the log and the announcements see it like a reveal by hand.
 */

import { PAGE_TYPE } from "./constants.mjs";
import { chainObjectives } from "./logic.mjs";

export function registerOrder() {
  Hooks.on("preUpdateJournalEntryPage", (page, changes) => {
    if (page.type !== PAGE_TYPE || !Array.isArray(changes.system?.objectives)) return;
    const chained = chainObjectives(page._source.system.objectives, changes.system.objectives);
    if (chained) changes.system.objectives = chained;
  });
}
