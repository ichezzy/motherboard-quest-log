/**
 * The chronicle: every quest keeps a log of what the players saw happen, session by session
 * (a new objective, a clue found, the quest completed, the rewards handed out …).
 *
 * Entries are written with the change itself: the client that updates a quest (the GM's)
 * compares the quest before and after, and adds the entries to the same update - one save.
 * Nothing is logged while a quest is hidden. Taking something back (an objective unticked, a clue
 * deleted, a quest reopened …) removes its entry again in the same way.
 */
import { MODULE_ID, PAGE_TYPE, LOG_LOOK } from "./constants.mjs";
import { logEvents, logEntries, logUndos, removeUndone, logBySession, chronicle, chronicleMarkdown } from "./logic.mjs";
import { snapshotOf, allQuests, canSee } from "./visibility.mjs";
import { currentSession } from "./session.mjs";
import { inTurn } from "./queue.mjs";
import { notice } from "./notices.mjs";

/** The Chronicle area of the Quest Log, and one log entry (also used by the quest view's Log tab). */
export const CHRONICLE_TEMPLATE = `modules/${MODULE_ID}/templates/chronicle.hbs`;
export const LOG_ENTRY_TEMPLATE = `modules/${MODULE_ID}/templates/log-entry.hbs`;

const L = key => game.i18n.localize(key);
const F = (key, data) => game.i18n.format(key, data);

/** Log entries for the step from one state of the quest data (system source) to the next. */
function entriesFor(before, after, log) {
  const events = logEvents(snapshotOf(before), snapshotOf(after), log);
  if (!events.length) return [];
  return logEntries(events, { session: currentSession(), time: Date.now(), id: () => foundry.utils.randomID() });
}

export function registerChronicle() {
  // Changes arrive here cleaned and expanded; what is added to them is saved with them.
  // Another quest taking over "urgent" (visibility.mjs) is no undo: its entry stays.
  Hooks.on("preUpdateJournalEntryPage", (page, changes, options) => {
    if (page.type !== PAGE_TYPE || !changes.system) return;
    const source = page._source.system;
    const after = foundry.utils.mergeObject(source, changes.system, { inplace: false });
    const undos = logUndos(snapshotOf(source), snapshotOf(after), { urgentMoved: Boolean(options?.mqlUrgentMoved), kept: Boolean(options?.mqlKeep) });
    const entries = entriesFor(source, after, source.log);
    // Revealed by another quest (next-quests.mjs): the entry remembers which - so reopening that one can take it back.
    const revealed = options?.mqlFollows && entries.find(entry => entry.kind === "revealed");
    if (revealed) revealed.ref = options.mqlFollows;
    if (!undos.length && !entries.length) return;
    const log = changes.system.log ?? foundry.utils.deepClone(source.log ?? []);
    const kept = removeUndone(log, undos);
    if (kept.length === log.length && !entries.length) return;
    changes.system.log = [...kept, ...entries];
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

/**
 * The Chronicle area: the logs of all quests the user can see, by session and quest.
 * @param {string} [only]   one quest's uuid, or "all"
 */
export function chronicleContext(only = "all") {
  const quests = allQuests()
    .filter(page => canSee(page) && page.system.log.length)
    .sort((a, b) => a.name.localeCompare(b.name));
  const pick = quests.some(page => page.uuid === only) ? only : "all";
  const sessions = chronicle(quests.map(page => ({ uuid: page.uuid, name: page.name, log: page.system.log })), pick);
  return {
    pick,
    options: [{ value: "all", label: L("MQL.Chronicle.AllQuests") }, ...quests.map(page => ({ value: page.uuid, label: page.name }))]
      .map(option => ({ ...option, selected: option.value === pick })),
    sessions: sessions.map(group => ({
      session: group.session,
      title: sessionTitle(group.session),
      quests: group.quests.map(quest => ({
        ...quest,
        entries: quest.entries.map(entry => ({ ...logEntryView(entry), questUuid: quest.uuid }))
      }))
    }))
  };
}

/**
 * Copy what the Chronicle shows as Markdown - all of it, or one session.
 * @param {string} only        "all" or a quest's uuid (the Chronicle's quest filter)
 * @param {number} [session]   one session only
 */
export async function copyChronicle(only = "all", session) {
  const { sessions } = chronicleContext(only);
  const picked = Number.isInteger(session) ? sessions.filter(group => group.session === session) : sessions;
  const text = chronicleMarkdown(picked);
  if (!text) return;
  await game.clipboard.copyPlainText(text);
  notice({ lines: [{ icon: "fa-solid fa-copy", text: L("MQL.Chronicle.Copied") }] });
}

/** GM: delete one entry. */
export function deleteLogEntry(page, id) {
  if (!game.user.isGM) return;
  return inTurn(() => page.update({ "system.log": page._source.system.log.filter(entry => entry.id !== id) }));
}
