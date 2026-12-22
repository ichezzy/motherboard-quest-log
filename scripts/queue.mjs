/**
 * Updates that a change to one quest sets off in others (next-quests.mjs, conclusions.mjs) run one
 * after the other: each starts from what the last one saved. Two at once in the same quest would
 * overwrite each other's log entries.
 */
let tail = Promise.resolve();

/**
 * @param {string} what   for the console, if it fails
 * @param {() => Promise<void>} task
 */
export function inOrder(what, task) {
  tail = tail.then(task).catch(err => console.error(`motherboard-quest-log | ${what}`, err));
  return tail;
}
