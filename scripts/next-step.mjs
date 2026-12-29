/**
 * What a quest asks of the GM next, and how its objectives read as a to-do list.
 * No Foundry globals, so the tests can import it.
 */

/**
 * The GM's next step for a quest: the one filled button in the bar below it. Without one the bar says why.
 * @param {object} quest
 * @param {string} quest.status
 * @param {{done: number, total: number}} quest.progress   required main objectives, hidden ones too
 * @param {{done: number, total: number}} quest.seen       the same as the players see them
 * @param {boolean} [quest.rewards]     are there rewards to hand out?
 * @param {boolean} [quest.handedOut]
 * @returns {{action: "reveal"|"complete"|"hand-out"|null, text: string, n?: number}}   text: key under MQL.Next
 */
export function nextStep({ status, progress, seen, rewards = false, handedOut = false }) {
  if (status === "hidden") return { action: "reveal", text: "Reveal" };
  if (status === "active") {
    const open = progress.total - progress.done;
    if (!progress.total) return { action: null, text: "NoObjectives" };
    if (!open) return { action: "complete", text: "Complete" };
    // Everything the players know of is done: what is left, only the GM sees.
    const hidden = seen.total > 0 && seen.done === seen.total;
    return { action: null, text: (hidden ? "Hidden" : "Open") + (open === 1 ? "One" : "Many"), n: open };
  }
  if (rewards && !handedOut) return status === "completed" ? { action: "hand-out", text: "HandOut" } : { action: null, text: "RewardsKept" };
  return { action: null, text: "Settled" };
}

/**
 * The objectives as a to-do list: what is open first, what is done below - a main objective always
 * with its sub-objectives. The order within both stays the GM's.
 * @template {{sub?: boolean, done?: boolean}} T
 * @param {T[]} objectives
 * @returns {{open: T[], done: T[]}}
 */
export function todoList(objectives = []) {
  const lists = { open: [], done: [] };
  let list = lists.open;
  for (const objective of objectives) {
    if (!objective.sub) list = objective.done ? lists.done : lists.open;
    list.push(objective);
  }
  return lists;
}

/** Boxes to tick off for the quest list: one per objective, true for the done ones. Too many for a row: none. */
export function progressBoxes({ done, total }, most = 8) {
  return total > most ? [] : Array.from({ length: total }, (box, i) => i < done);
}
