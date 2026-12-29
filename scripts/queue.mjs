/**
 * One after the other: updates that a change to one quest sets off in others (waiting.mjs,
 * conclusions.mjs, next-quests.mjs), and what the GM clicks in the meantime. Each starts from what the
 * last one saved - two at once in the same quest would overwrite each other's lists and log entries.
 */
let tail = Promise.resolve();

/**
 * Something a change set off. Failing doesn't stop the rest.
 * @param {string} what   for the console, if it fails
 * @param {() => Promise<void>} task
 */
export function inOrder(what, task) {
  tail = tail.then(task).catch(err => console.error(`motherboard-quest-log | ${what}`, err));
  return tail;
}

/**
 * Something the GM does: waits until everything before it is saved. Read what is stored inside the task,
 * not before. Never from within another task - that would wait for itself.
 * @template T
 * @param {() => Promise<T>} task
 * @returns {Promise<T>}   with the task's result, or its error
 */
export function inTurn(task) {
  const run = tail.then(task);
  tail = run.catch(() => {});
  return run;
}

/** Everything is saved, also what that set off in turn. Not from within a task either. */
export async function whenIdle() {
  for (let seen = null; seen !== tail;) {
    seen = tail;
    await seen;
  }
}
