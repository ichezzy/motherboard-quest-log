/**
 * Journal sidebar: the "Quest Log" and "Group Board" buttons at the top (GM and players), and
 * journals that only hold quests (and the Group Board's journal) stay out of the list - quests live in the Quest Log, the journals are just where
 * Foundry keeps them. Setting "Show quest journals" brings them back (e.g. to tidy up).
 */
import { MODULE_ID, PAGE_TYPE } from "./constants.mjs";
import { isQuestJournal } from "./logic.mjs";
import { openQuestLog } from "./quest-log.mjs";
import { openGroupBoard, isBoardJournal } from "./group-board.mjs";

export function registerDirectorySetting() {
  game.settings.register(MODULE_ID, "showQuestJournals", {
    name: "MQL.Settings.ShowJournals.Name",
    hint: "MQL.Settings.ShowJournals.Hint",
    scope: "world",
    config: true,
    type: Boolean,
    default: false,
    onChange: () => ui.journal?.render()
  });
}

/** Is this journal only a store for quests? */
export function holdsOnlyQuests(journal) {
  const types = journal.pages.contents.map(page => page.type);
  return isQuestJournal(types, Boolean(journal.flags?.[MODULE_ID]?.questLog));
}

/** Hook "renderJournalDirectory" */
export function onRenderJournalDirectory(app, element) {
  const root = element instanceof HTMLElement ? element : element?.[0];
  if (!root) return;
  addDirectoryButton(root);
  if (!game.settings.get(MODULE_ID, "showQuestJournals")) hideQuestJournals(root);
}

function hideQuestJournals(root) {
  for (const journal of game.journal) {
    if (!holdsOnlyQuests(journal) && !isBoardJournal(journal)) continue;
    root.querySelector(`.directory-item[data-entry-id="${journal.id}"]`)?.remove();
  }
}

/** Redraw the Journal sidebar when pages come or go - a journal may hold only quests now. */
export const refreshDirectory = foundry.utils.debounce(() => {
  if (ui.journal?.rendered) ui.journal.render();
}, 100);

function directoryButton(className, iconClass, text, open) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = className;
  const icon = document.createElement("i");
  icon.className = iconClass;
  icon.inert = true;
  const label = document.createElement("span");
  label.textContent = game.i18n.localize(text);
  button.append(icon, " ", label);
  button.addEventListener("click", event => {
    event.preventDefault();
    open();
  });
  return button;
}

function addDirectoryButton(root) {
  if (root.querySelector(".mql-open-log")) return;
  const actions = root.querySelector(".header-actions");
  const header = root.querySelector(".directory-header");
  if (!actions && !header) return;

  const row = document.createElement("div");
  // Foundry's own classes: the two buttons look like "Create Entry" beside them, with any theme.
  row.className = "header-actions action-buttons flexrow mql-directory-row";
  row.append(
    directoryButton("mql-open-log", "fa-solid fa-list-check", "MQL.Log.Open", () => openQuestLog()),
    directoryButton("mql-open-board", "fa-solid fa-diagram-project", "MQL.Group.Open", () => openGroupBoard())
  );

  if (actions) actions.after(row);
  else header.prepend(row);
}

/**
 * A link to a quest (e.g. @UUID in a note or the chat) opens the Quest Log at that quest
 * instead of the journal it is stored in. Everything else opens as before.
 */
export function openQuestLinksInQuestLog() {
  const cls = CONFIG.JournalEntryPage.documentClass;
  const original = cls.prototype._onClickDocumentLink;
  cls.prototype._onClickDocumentLink = function (event) {
    if (this.type === PAGE_TYPE) return openQuestLog(this.uuid);
    return original.call(this, event);
  };
}
