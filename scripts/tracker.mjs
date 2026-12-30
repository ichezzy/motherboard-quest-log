/**
 * The quest tracker: a small panel on screen with the active quests, their open objectives and countdowns.
 * Everyone sees what the players see - the GM too, so the GM knows what is on the players' screens.
 * It sits in Foundry's right column next to the sidebar, under Daggerheart's countdowns.
 * Dragging its head moves it anywhere over the scene; each browser keeps its own spot and whether
 * it is collapsed. New objectives light up; done ones are crossed out and fade.
 * Each user switches it on or off for themselves: setting, keybinding, or the pin in the Quest Log.
 */
import { MODULE_ID } from "./constants.mjs";
import { trackerQuests, trackerSnapshot, trackerChanges } from "./logic.mjs";
import { allQuests, canSee, personalInfo } from "./visibility.mjs";
import { openQuestLog, refreshQuestLog } from "./quest-log.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

const APP_ID = "mql-tracker";
const SETTING = "tracker";
/** Keep in step with the animations in quest-log.css (mql-tracker-glow, mql-tracker-leave). */
const GLOW_MS = 3000;
const LEAVE_MS = 4000;
/** Per browser, like the Group Board's zoom. */
const POSITION_KEY = `${MODULE_ID}.trackerPosition`;
const COLLAPSED_KEY = `${MODULE_ID}.trackerCollapsed`;

export class QuestTracker extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: APP_ID,
    tag: "aside",
    classes: ["mql-ui", "mql-tracker"],
    window: { frame: false, positioned: false },
    actions: {
      openQuest: QuestTracker.#onOpenQuest,
      openLog: () => openQuestLog(),
      hideTracker: () => setTrackerShown(false),
      collapseTracker: QuestTracker.#onCollapse,
      dockTracker: QuestTracker.#onDock
    }
  };

  static PARTS = {
    tracker: {
      template: `modules/${MODULE_ID}/templates/tracker.hbs`,
      scrollable: [".mql-tracker-quests"]
    }
  };

  /** Quest uuid → ids of the open objectives drawn last time; null before the first draw. */
  #shown = null;
  /** What lights up and what fades, and since when: key → Date.now(). Keys as in trackerChanges(). */
  #fresh = new Map();
  #leaving = new Map();
  /** Re-draws once something faded out. */
  #timer = null;
  #onResize = foundry.utils.debounce(() => this.#place(), 100);

  /** Into Foundry's right column, like Daggerheart's countdowns - under the windows, not over them. */
  _insertElement(element) {
    const existing = document.getElementById(element.id);
    if (existing) return existing.replaceWith(element);
    dockColumn().append(element);
  }

  /** @inheritDoc */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    // Every quest the user may read: for players that is what they see, for the GM the same list.
    const quests = allQuests().filter(page => canSee(page)).map(page => ({
      uuid: page.uuid,
      name: page.name,
      status: page.system.status,
      urgent: page.system.urgent,
      optional: page.system.optional,
      personal: personalInfo(page)?.short ?? "",
      objectives: page.system.objectives,
      countdowns: page.system.countdowns
    }));

    const now = Date.now();
    const snapshot = trackerSnapshot(trackerQuests(quests));
    const { fresh, done } = trackerChanges(this.#shown, snapshot, quests);
    this.#shown = snapshot;
    for (const key of fresh) {
      this.#fresh.set(key, now);
      this.#leaving.delete(key); // re-opened while it was fading
    }
    for (const key of done) this.#leaving.set(key, now);
    for (const [key, since] of this.#fresh) if (now - since >= GLOW_MS) this.#fresh.delete(key);
    for (const [key, since] of this.#leaving) if (now - since >= LEAVE_MS) this.#leaving.delete(key);

    // A re-draw in between must not restart an animation: it picks up where it was.
    const mark = (key, item) => {
      const leaving = this.#leaving.get(key);
      const fresh = this.#fresh.get(key);
      const since = leaving ?? fresh;
      return Object.assign(item, {
        fresh: fresh !== undefined && leaving === undefined,
        age: since === undefined ? "" : `animation-delay: -${now - since}ms`
      });
    };
    const list = trackerQuests(quests, new Set(this.#leaving.keys())).map(quest => {
      for (const entry of [...quest.countdowns, ...quest.objectives]) mark(`${quest.uuid}/${entry.id}`, entry);
      return mark(quest.uuid, quest);
    });
    this.#scheduleRedraw(now);

    return Object.assign(context, {
      quests: list,
      count: list.filter(quest => !quest.done).length,
      // Folded up: what the head still tells
      urgent: list.some(quest => quest.urgent && !quest.done),
      news: list.some(quest => quest.fresh || [...quest.countdowns, ...quest.objectives].some(entry => entry.fresh)),
      collapsed: isCollapsed(),
      floating: Boolean(loadPosition())
    });
  }

  /** @inheritDoc */
  async _onFirstRender(context, options) {
    await super._onFirstRender(context, options);
    window.addEventListener("resize", this.#onResize);
  }

  /** @inheritDoc */
  async _onRender(context, options) {
    await super._onRender(context, options);
    this.#place();
    this.element.querySelector(".mql-tracker-head")?.addEventListener("pointerdown", event => this.#drag(event));
  }

  /** @inheritDoc */
  _onClose(options) {
    super._onClose(options);
    window.removeEventListener("resize", this.#onResize);
    clearTimeout(this.#timer);
  }

  /** Once the next finished thing has faded, draw again without it. */
  #scheduleRedraw(now) {
    clearTimeout(this.#timer);
    const next = Math.min(...[...this.#leaving.values()].map(since => since + LEAVE_MS - now));
    if (Number.isFinite(next)) this.#timer = setTimeout(() => this.render(), Math.max(0, next) + 50);
  }

  /** In the column, or where this browser last put it - kept on screen. */
  #place() {
    const element = this.element;
    if (!element) return;
    const position = loadPosition();
    const layer = document.getElementById("interface");
    if (position && layer) {
      if (element.parentElement !== layer) layer.append(element);
      element.classList.add("is-floating");
      this.#moveTo(position.left, position.top);
    }
    else if (element.classList.contains("is-floating")) {
      element.classList.remove("is-floating");
      element.style.removeProperty("left");
      element.style.removeProperty("top");
      dockColumn().append(element);
    }
  }

  /** Lift the tracker out of the column onto the interface layer, where it is now on screen. */
  #float() {
    const element = this.element;
    const layer = document.getElementById("interface");
    const frame = layer.getBoundingClientRect();
    const box = element.getBoundingClientRect();
    if (element.parentElement !== layer) layer.append(element);
    element.classList.add("is-floating");
    return this.#moveTo(box.left - frame.left, box.top - frame.top);
  }

  /** Put the floating tracker at left/top of the interface layer, all of it on screen. */
  #moveTo(left, top) {
    const element = this.element;
    const frame = element.parentElement.getBoundingClientRect();
    const box = element.getBoundingClientRect();
    const x = Math.round(Math.clamp(left, 0, Math.max(0, frame.width - box.width)));
    const y = Math.round(Math.clamp(top, 0, Math.max(0, frame.height - box.height)));
    element.style.left = `${x}px`;
    element.style.top = `${y}px`;
    return { left: x, top: y };
  }

  /** Drag the head to move the tracker. A plain click on the head does nothing. */
  #drag(event) {
    if ((event.button !== 0) || event.target.closest("button")) return;
    event.preventDefault();
    const element = this.element;
    const wasFloating = element.classList.contains("is-floating");
    const start = { x: event.clientX, y: event.clientY };
    let origin = null;
    let placed = null;

    // On the window, in the capture phase: lifting the tracker out of the column moves it in the
    // page, and the canvas below must not swallow the pointer on the way.
    const move = moved => {
      if (moved.pointerId !== event.pointerId) return;
      const dx = moved.clientX - start.x;
      const dy = moved.clientY - start.y;
      if (!origin) {
        if (Math.hypot(dx, dy) < 4) return;
        origin = this.#float();
        element.classList.add("is-dragging");
      }
      placed = this.#moveTo(origin.left + dx, origin.top + dy);
    };
    const end = ended => {
      if (ended.pointerId !== event.pointerId) return;
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerup", end, true);
      window.removeEventListener("pointercancel", end, true);
      element.classList.remove("is-dragging");
      if (!placed) return;
      savePosition(placed);
      if (!wasFloating) this.render(); // the head gets its "back to the sidebar" button
    };
    window.addEventListener("pointermove", move, true);
    window.addEventListener("pointerup", end, true);
    window.addEventListener("pointercancel", end, true);
  }

  static #onOpenQuest(event, target) {
    openQuestLog(target.dataset.uuid);
  }

  static #onCollapse() {
    setCollapsed(!isCollapsed());
    this.render();
  }

  static #onDock() {
    savePosition(null);
    this.render();
  }
}

/** Foundry's right column, next to the sidebar. */
function dockColumn() {
  return document.getElementById("ui-right-column-1") ?? document.getElementById("interface") ?? document.body;
}

function loadPosition() {
  try {
    const position = JSON.parse(localStorage.getItem(POSITION_KEY));
    return Number.isFinite(position?.left) && Number.isFinite(position?.top) ? position : null;
  } catch {
    return null;
  }
}

function savePosition(position) {
  if (position) localStorage.setItem(POSITION_KEY, JSON.stringify({ left: position.left, top: position.top }));
  else localStorage.removeItem(POSITION_KEY);
}

function isCollapsed() {
  return localStorage.getItem(COLLAPSED_KEY) === "1";
}

function setCollapsed(collapsed) {
  if (collapsed) localStorage.setItem(COLLAPSED_KEY, "1");
  else localStorage.removeItem(COLLAPSED_KEY);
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
