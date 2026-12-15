/**
 * The chronicle: every quest keeps a log of what the players saw happen, session by session
 * (a new objective, a clue found, the quest completed, the rewards handed out …).
 *
 * Entries are written with the change itself: the client that updates a quest (the GM's)
 * compares the quest before and after, and adds the entries to the same update - one save.
 * Nothing is logged while a quest is hidden.
 */
import { PAGE_TYPE, LOG_LOOK } from "./constants.mjs";
import { logEvents, logEntries, logBySession } from "./logic.mjs";
import { snapshotOf } from "./visibility.mjs";
import { currentSession } from "./session.mjs";

const L = key => game.i18n.localize(key);
const F = (key, data) => game.i18n.format(key, data);

/** Log entries for the step from one state of the quest data (system source) to the next. */
function entriesFor(before, after) {
  const events = logEvents(snapshotOf(before), snapshotOf(after));
  if (!events.length) return [];
  return logEntries(events, { session: currentSession(), time: Date.now(), id: () => foundry.utils.randomID() });
}

export function registerChronicle() {
  // Changes arrive here cleaned and expanded; what is added to them is saved with them.
  Hooks.on("preUpdateJournalEntryPage", (page, changes) => {
    if (page.type !== PAGE_TYPE || !changes.system) return;
    const source = page._source.system;
    const after = foundry.utils.mergeObject(source, changes.system, { inplace: false });
    const entries = entriesFor(source, after);
    if (!entries.length) return;
    changes.system.log = [...(changes.system.log ?? foundry.utils.deepClone(source.log ?? [])), ...entries];
  });

  // A quest that is visible from the start (pasted, copied without a log): "New quest".
  Hooks.on("preCreateJournalEntryPage", page => {
    if (page.type !== PAGE_TYPE) return;
    const source = page._source.system;
    if (source.status === "hidden" || source.log?.length) return;
    const entries = entriesFor({ ...source, status: "hidden" }, source);
    if (entries.length) page.updateSource({ "system.log": entries });
  });
}

/** How an entry looks: its label, icon and tone (the plate's edge: ok, bad, hot). */
export function logEntryView(entry) {
  const key = entry.kind === "closed" ? entry.status : entry.kind;
  const look = LOG_LOOK[key] ?? { icon: "fa-solid fa-circle-info" };
  const label = `MQL.Chronicle.Kind.${key}`;
  return { ...entry, icon: look.icon, tone: look.tone ?? "", label: game.i18n.has(label) ? L(label) : key };
}

/** A session's title: "Session 5", or "No session" for entries from before the count. */
export function sessionTitle(session) {
  return session ? F("MQL.Session.Current", { n: session }) : L("MQL.Session.NotSet");
}

/** A quest's log for the quest view: by session, the newest first. */
export function questLog(log = []) {
  return logBySession(log).map(group => ({
    session: group.session,
    title: sessionTitle(group.session),
    entries: group.entries.map(logEntryView)
  }));
}

/** GM: delete one entry. */
export function deleteLogEntry(page, id) {
  if (!game.user.isGM) return;
  return page.update({ "system.log": page._source.system.log.filter(entry => entry.id !== id) });
}
