/**
 * The quest tracker: a small panel on screen with the active quests and their open objectives.
 * Everyone sees what the players see - the GM too, so the GM knows what is on the players' screens.
 * It sits in Foundry's right column next to the sidebar, under Daggerheart's countdowns.
 * Each user switches it on or off for themselves: setting, keybinding, or the pin in the Quest Log.
 */
import { MODULE_ID } from "./constants.mjs";
import { trackerQuests } from "./logic.mjs";
import { allQuests, canSee } from "./visibility.mjs";
import { openQuestLog, refreshQuestLog } from "./quest-log.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

const APP_ID = "mql-tracker";
const SETTING = "tracker";

export class QuestTracker extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: APP_ID,
    tag: "aside",
    classes: ["mql-ui", "mql-tracker"],
    window: { frame: false, positioned: false },
    actions: {
      openQuest: QuestTracker.#onOpenQuest,
      openLog: () => openQuestLog(),
      hideTracker: () => setTrackerShown(false)
    }
  };

  static PARTS = {
    tracker: {
      template: `modules/${MODULE_ID}/templates/tracker.hbs`,
      scrollable: [".mql-tracker-quests"]
    }
  };

  /** Into Foundry's right column, like Daggerheart's countdowns - under the windows, not over them. */
  _insertElement(element) {
    const existing = document.getElementById(element.id);
    if (existing) return existing.replaceWith(element);
    const column = document.getElementById("ui-right-column-1") ?? document.getElementById("interface") ?? document.body;
    column.append(element);
  }

  /** @inheritDoc */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    // Active quests the user may read: for players that is what they see, for the GM the same list.
    const pages = allQuests().filter(page => page.system.status === "active" && canSee(page));
    const quests = trackerQuests(pages.map(page => ({
      uuid: page.uuid,
      name: page.name,
      status: page.system.status,
      urgent: page.system.urgent,
      optional: page.system.optional,
      objectives: page.system.objectives
    })));
    return Object.assign(context, { quests });
  }

  static #onOpenQuest(event, target) {
    openQuestLog(target.dataset.uuid);
  }
}

export function registerTracker() {
  game.settings.register(MODULE_ID, SETTING, {
    name: "MQL.Tracker.Setting",
    hint: "MQL.Tracker.SettingHint",
    scope: "user",
    config: true,
    type: Boolean,
    default: true,
    onChange: () => {
      updateTracker();
      refreshQuestLog();
    }
  });

  game.keybindings.register(MODULE_ID, "toggleTracker", {
    name: "MQL.Keybinding.ToggleTracker",
    editable: [],
    onDown: () => {
      toggleTracker();
      return true;
    }
  });
}

/** Does this user want the tracker on screen? */
export function trackerShown() {
  return Boolean(game.settings.get(MODULE_ID, SETTING));
}

function setTrackerShown(shown) {
  return game.settings.set(MODULE_ID, SETTING, shown);
}

/** The pin in the Quest Log and the keybinding. */
export function toggleTracker() {
  return setTrackerShown(!trackerShown());
}

/** Show or hide the tracker as the setting says: once when the game is ready, then on every change. */
export function updateTracker() {
  const app = foundry.applications.instances.get(APP_ID);
  if (!trackerShown()) return app?.close({ animate: false });
  return (app ?? new QuestTracker()).render({ force: true });
}

/** Re-render the tracker after quest pages change (once per burst of updates). */
export const refreshTracker = foundry.utils.debounce(() => {
  const app = foundry.applications.instances.get(APP_ID);
  if (app?.rendered) app.render();
}, 50);
