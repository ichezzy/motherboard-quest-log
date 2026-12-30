import { MODULE_ID, PAGE_TYPE, BOARD_TYPES } from "./constants.mjs";
import { QuestData } from "./data-model.mjs";
import { QuestSheet } from "./quest-sheet.mjs";
import { VIEW_TEMPLATE } from "./quest-view.mjs";
import { registerVisibility } from "./visibility.mjs";
import { registerChronicle, CHRONICLE_TEMPLATE, LOG_ENTRY_TEMPLATE } from "./chronicle.mjs";
import { registerNextQuests } from "./next-quests.mjs";
import { registerCountdowns, followCountdowns, BAR_CHANGED } from "./countdowns.mjs";
import { registerConclusions } from "./conclusions.mjs";
import { registerWaiting } from "./waiting.mjs";
import { registerJournalSetting, createQuest } from "./journal.mjs";
import { openQuestLog, toggleQuestLog, refreshQuestLog } from "./quest-log.mjs";
import { registerDirectorySetting, onRenderJournalDirectory, refreshDirectory, openQuestLinksInQuestLog } from "./directory.mjs";
import { registerNotifications } from "./notify.mjs";
import { registerSecretSettings, loadKey, SECRET_CHANGED } from "./secret.mjs";
import { SecretConfig } from "./secret-config.mjs";
import { registerClues } from "./clues.mjs";
import { registerRewards } from "./rewards.mjs";
import { registerSessionSettings, SESSION_CHANGED } from "./session.mjs";
import { addFerrondTools } from "./controls.mjs";
import { openFollowUps, onSessionChanged, FOLLOW_UPS_TEMPLATE } from "./follow-ups.mjs";
import { registerGroupBoard, openGroupBoard } from "./group-board.mjs";
import { registerTracker, updateTracker, refreshTracker, toggleTracker } from "./tracker.mjs";
import { registerObsidian } from "./obsidian.mjs";

Hooks.once("init", () => {
  CONFIG.JournalEntryPage.dataModels[PAGE_TYPE] = QuestData;

  foundry.applications.apps.DocumentSheetConfig.registerSheet(
    foundry.documents.JournalEntryPage,
    MODULE_ID,
    QuestSheet,
    { types: [PAGE_TYPE], makeDefault: true, label: "MQL.Sheet" }
  );

  registerJournalSetting();
  registerDirectorySetting();
  openQuestLinksInQuestLog();
  registerSecretSettings(SecretConfig);
  registerSessionSettings();
  registerCountdowns(); // first: one that runs out may end its quest
  registerVisibility();
  registerConclusions(); // clues that are conclusions - others may wait for those
  registerWaiting(); // the order of the objectives, and everything that waits
  registerChronicle(); // after both: it logs what they reveal
  registerNextQuests(); // after waiting: what a next quest waits for has opened before it is revealed
  registerClues();
  registerRewards();
  registerGroupBoard();
  registerTracker();
  registerObsidian();
  // "Quest Log" and "Start session" in Ferrond's group on the left. Registered here so it runs after Ferrond's own hook.
  Hooks.on("getSceneControlButtons", addFerrondTools);

  game.keybindings.register(MODULE_ID, "toggle", {
    name: "MQL.Keybinding.Toggle",
    editable: [],
    onDown: () => {
      toggleQuestLog();
      return true;
    }
  });

  // The Quest Log window shows the quest view as a partial.
  foundry.applications.handlebars.loadTemplates([VIEW_TEMPLATE, FOLLOW_UPS_TEMPLATE, CHRONICLE_TEMPLATE, LOG_ENTRY_TEMPLATE]);

  // For macros: game.modules.get("motherboard-quest-log").api.openQuestLog()
  game.modules.get(MODULE_ID).api = { openQuestLog, createQuest, openFollowUps, openGroupBoard, toggleTracker };
});

Hooks.once("ready", () => {
  registerNotifications();
  updateTracker();
  if (!game.user.isGM) return;
  loadKey();
  followCountdowns();
});

/** Redraw every open quest sheet (journal pages and edit windows). */
function refreshSheets() {
  for (const app of foundry.applications.instances.values()) {
    if (app instanceof QuestSheet && app.rendered) app.render();
  }
}

// Key loaded, unlocked or forgotten: redraw everything that shows secret parts.
Hooks.on(SECRET_CHANGED, () => {
  refreshQuestLog();
  refreshSheets();
});

// A countdown was put into Daggerheart's bar or deleted there: the quests say so.
Hooks.on(BAR_CHANGED, () => {
  if (!game.user.isGM) return;
  refreshQuestLog();
  for (const app of foundry.applications.instances.values()) if (app instanceof QuestSheet && !app.isView) app.showCountdowns();
});

// New session number: due follow-ups change, the reminder may open.
Hooks.on(SESSION_CHANGED, () => {
  refreshQuestLog();
  if (game.user.isGM) refreshSheets();
  onSessionChanged();
});

for (const event of ["create", "update", "delete"]) {
  Hooks.on(`${event}JournalEntryPage`, page => {
    // Group Board cards and strings: group-board.mjs takes care of them.
    if (BOARD_TYPES.has(page.type)) return;
    // A journal may hold only quests now (or not any more): the sidebar shows or hides it.
    if (event !== "update") refreshDirectory();
    if (page.type !== PAGE_TYPE) return;
    refreshQuestLog();
    refreshTracker();
  });
}

// The quest giver link depends on the player's permission on the actor.
Hooks.on("updateActor", (actor, changes) => {
  if ("ownership" in changes) refreshQuestLog();
});

// Journal sidebar: the Quest Log button, and journals that only hold quests stay out of the list.
Hooks.on("renderJournalDirectory", onRenderJournalDirectory);
