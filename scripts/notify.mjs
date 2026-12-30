/**
 * Short announcements for everyone who can see the quest:
 * new quest, new objective, objective complete, new clue, conclusion figured out, a prepared text, a countdown, urgent, quest completed / failed / abandoned.
 *
 * The GM's client compares the quest before and after its own update and sends the
 * events over the module socket; every client shows them only if it may see the quest.
 * What one update brought is one notice, with a line for each.
 */
import { PAGE_TYPE, SOCKET } from "./constants.mjs";
import { questEvents, plainLabel } from "./logic.mjs";
import { snapshot, takeSnapshot, canSee } from "./visibility.mjs";
import { logEntryView } from "./chronicle.mjs";
import { notice, registerNotices } from "./notices.mjs";

/** The quest's tab an event shows up in; anything else is on its first one. */
const TABS = { clue: "clues", conclusion: "clues" };

function show({ uuid, events }) {
  const page = fromUuidSync(uuid);
  if (!page || !canSee(page) || !events?.length) return;
  notice({
    title: page.name,
    lines: events.map(event => {
      const { label, icon, tone } = logEntryView(event); // called what the log calls it
      return { icon, tone, kind: label, text: plainLabel(event.text) };
    }),
    uuid: page.uuid,
    tab: TABS[events[0].kind] ?? "overview"
  });
}

export function registerNotifications() {
  registerNotices();

  game.socket.on(SOCKET, data => {
    if (data?.action === "notify") show(data);
  });

  Hooks.on("updateJournalEntryPage", (page, changes, options, userId) => {
    if (page.type !== PAGE_TYPE) return;
    const before = takeSnapshot(page.uuid);
    if (userId !== game.user.id || !before) return;
    const events = questEvents(before, snapshot(page));
    if (!events.length) return;
    const data = { action: "notify", uuid: page.uuid, events };
    game.socket.emit(SOCKET, data);
    show(data);
  });
}
