/**
 * The Quest Log window. A rail on the left switches between its areas:
 * - Quests: tabs, a list of quests, the selected quest on the right
 * - Chronicle: what the players saw happen in the quests, by session
 * - Follow-ups (GM): what is due this session, and what is coming up
 * and opens the Group Board in its own window.
 * Everyone can open it. Players see what they may see, the GM sees everything.
 */
import { MODULE_ID, TABS, TAB_ICONS, STATUS_ICONS, STATUS_STAMPS, MAX_THREADS } from "./constants.mjs";
import { tabOf, progress, sortQuests, isUrgent, groupThreads, matchesAudience } from "./logic.mjs";
import { allQuests, canSee, personalInfo, personalCharacters } from "./visibility.mjs";
import { questContext, activateQuestView, openQuestTab } from "./quest-view.mjs";
import { chronicleContext, deleteLogEntry, copyChronicle } from "./chronicle.mjs";
import { createQuest } from "./journal.mjs";
import { currentSession, editSession } from "./session.mjs";
import { dueCount, followUpsContext, markFollowUp } from "./follow-ups.mjs";
import { openGroupBoard } from "./group-board.mjs";
import { trackerShown, toggleTracker } from "./tracker.mjs";
import { visibleSeries } from "./series.mjs";
import { progressBoxes } from "./next-step.mjs";
import { openSecretConfig } from "./secret.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

const L = key => game.i18n.localize(key);
const F = (key, data) => game.i18n.format(key, data);
const APP_ID = "mql-quest-log";
const AREAS = ["quests", "chronicle", "followUps"];

export class QuestLog extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: APP_ID,
    classes: ["mql-quest-log", "mql-ui"],
    window: { title: "MQL.Title", icon: "fa-solid fa-list-check", resizable: true },
    position: { width: 1322, height: 826 },
    actions: {
      switchTab: QuestLog.#onTab,
      select: QuestLog.#onSelect,
      filter: QuestLog.#onFilter,
      create: QuestLog.#onCreate,
      area: QuestLog.#onArea,
      session: () => editSession(),
      done: (event, target) => markFollowUp(target.dataset.uuid, target.dataset.id, "done"),
      later: (event, target) => markFollowUp(target.dataset.uuid, target.dataset.id, "later"),
      openQuest: QuestLog.#onOpenQuest,
      groupBoard: () => openGroupBoard(),
      secret: () => openSecretConfig(),
      tracker: () => toggleTracker()
    }
  };

  static PARTS = {
    log: {
      template: `modules/${MODULE_ID}/templates/quest-log.hbs`,
      scrollable: [".mql-list-items", ".mql-detail", ".mql-fu", ".mql-chronicle"]
    }
  };

  /** The area the rail shows: "quests", "chronicle" or "followUps" (GM). */
  #area = "quests";

  #tab = "active";

  /** UUID of the selected quest page. */
  #selected = null;

  /** The GM's filter: "all", "group" or a character's UUID (personal quests). */
  #filter = "all";

  /** The Chronicle's quest: "all" or a quest's UUID. */
  #chronicleQuest = "all";

  /** The quest shown last and its status: when that changes in view, the stamp comes down. */
  #stamped = null;

  /**
   * Show a quest: switch to its tab and select it.
   * @param {string} uuid
   * @param {{tab?: string}} [options]   open the quest at one of its own tabs (e.g. "log")
   */
  show(uuid, { tab } = {}) {
    const page = uuid ? fromUuidSync(uuid) : null;
    if (page && canSee(page)) {
      openQuestTab(page.uuid, tab);
      this.#area = "quests";
      this.#tab = tabOf(page.system.status);
      this.#selected = page.uuid;
      if (!matchesAudience(page.system.characters, this.#filter)) this.#filter = "all";
    }
    return this.render({ force: true });
  }

  /** Open an area of the rail ("quests", "chronicle", "followUps"). */
  showArea(area) {
    if (AREAS.includes(area)) this.#area = area;
    return this.render({ force: true });
  }

  /** @inheritDoc */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const isGM = game.user.isGM;
    if (!isGM && (this.#area === "followUps")) this.#area = "quests";
    const session = isGM ? currentSession() : 0;
    const due = isGM ? dueCount(session) : 0;
    Object.assign(context, {
      isGM,
      tracker: trackerShown(),
      sessionLabel: session ? F("MQL.Session.Current", { n: session }) : L("MQL.Session.NotSet"),
      rail: [
        { id: "quests", label: L("MQL.Rail.Quests"), icon: "fa-solid fa-list-check" },
        { id: "chronicle", label: L("MQL.Rail.Chronicle"), icon: "fa-solid fa-book-open" },
        ...(isGM ? [{ id: "followUps", label: L("MQL.FollowUp.Title"), icon: "fa-solid fa-bell", badge: due || "" }] : [])
      ].map(a => ({ ...a, active: a.id === this.#area })),
      area: { [this.#area]: true }
    });
    if (this.#area === "followUps") return Object.assign(context, { followUps: await followUpsContext(session) });
    if (this.#area === "chronicle") {
      const chronicle = chronicleContext(this.#chronicleQuest);
      this.#chronicleQuest = chronicle.pick;
      return Object.assign(context, { chronicle });
    }

    const quests = allQuests();
    // The filter only shows when there are personal quests; a character without any falls back to "all".
    const characters = isGM ? personalCharacters(quests) : [];
    const known = this.#filter === "all" || (characters.length && (this.#filter === "group" || characters.some(c => c.uuid === this.#filter)));
    if (!known) this.#filter = "all";

    const groups = Object.fromEntries(TABS.map(tab => [tab, []]));
    for (const page of quests) {
      if (canSee(page) && matchesAudience(page.system.characters, this.#filter)) groups[tabOf(page.system.status)].push(page);
    }
    const tabs = TABS.filter(tab => isGM || tab !== "hidden");
    // Selection only happens inside a tab - if the selected quest is elsewhere now,
    // its status changed (e.g. revealed or completed): follow it.
    const current = this.#selected ? fromUuidSync(this.#selected) : null;
    if (current && canSee(current)) this.#tab = tabOf(current.system.status);
    if (!tabs.includes(this.#tab)) this.#tab = "active";

    const list = sortQuests(groups[this.#tab]);
    const series = visibleSeries();
    const selected = list.find(p => p.uuid === this.#selected) ?? list[0] ?? null;
    this.#selected = selected?.uuid ?? null;

    // Quest Guide: two to four threads at a time - the group's, so personal quests don't count (and the filter doesn't either).
    const open = isGM ? groupThreads(quests) : 0;
    return Object.assign(context, {
      threads: isGM && (this.#tab === "active") && (open > MAX_THREADS)
        ? { label: F("MQL.Log.Threads", { n: open }), hint: F("MQL.Log.TooManyThreads", { n: open, max: MAX_THREADS }) } : null,
      tabs: tabs.map(id => ({
        id, label: L(`MQL.Tab.${id}`), hint: L(`MQL.Log.TabHint.${id}`), icon: TAB_ICONS[id], count: groups[id].length, active: id === this.#tab
      })),
      showStamps: this.#tab === "closed",
      filter: characters.length ? {
        options: [
          { id: "all", label: L("MQL.Log.Filter.All"), tooltip: L("MQL.Log.Filter.AllHint") },
          { id: "group", label: L("MQL.Log.Filter.Group"), tooltip: L("MQL.Log.Filter.GroupHint"), icon: "fa-solid fa-users" },
          ...characters.map(c => ({ id: c.uuid, label: c.name, img: c.img, tooltip: F("MQL.Log.Filter.CharacterHint", { name: c.name }) }))
        ].map(o => ({ ...o, on: o.id === this.#filter }))
      } : null,
      quests: list.map(page => {
        const { done, total } = progress(page.system.objectives, isGM);
        const status = page.system.status;
        return {
          uuid: page.uuid,
          name: page.name,
          img: page.system.giver.img,
          status,
          statusLabel: L(`MQL.Status.${status}`),
          statusIcon: STATUS_ICONS[status],
          stamp: STATUS_STAMPS[status],
          giver: page.system.giver.name,
          part: series.has(page.uuid) ? F("MQL.Log.Part", { n: series.get(page.uuid).part }) : "",
          personal: personalInfo(page)?.short ?? "",
          optional: page.system.optional,
          progress: total ? { boxes: progressBoxes({ done, total }), label: `${done}/${total}`, hint: F("MQL.Log.Progress", { done, total }) } : null,
          urgent: isUrgent(page),
          selected: page.uuid === this.#selected
        };
      }),
      empty: this.#filter === "all" ? L(`MQL.Log.Empty.${this.#tab}`) : L("MQL.Log.Filter.Empty"),
      quest: selected ? await questContext(selected, { showTitle: true, headingLevel: 2 }) : null
    });
  }

  /** @inheritDoc */
  async _onRender(context, options) {
    await super._onRender(context, options);
    const page = (this.#area === "quests") && this.#selected ? fromUuidSync(this.#selected) : null;
    if (page) activateQuestView(this.element.querySelector(".mql-detail"), page);
    if (page && (this.#stamped?.uuid === page.uuid) && (this.#stamped.status !== page.system.status)) {
      this.element.querySelector(".mql-status-stamp")?.classList.add("is-stamped");
    }
    this.#stamped = page ? { uuid: page.uuid, status: page.system.status } : null;
    if (this.#area === "chronicle") this.#activateChronicle();
  }

  /** The Chronicle's quest filter, its copy buttons, and the GM's delete buttons on its entries. */
  #activateChronicle() {
    const area = this.element.querySelector(".mql-chronicle");
    if (!area) return;
    area.querySelector("select[data-mql-chronicle-quest]")?.addEventListener("change", event => {
      this.#chronicleQuest = event.currentTarget.value;
      this.render();
    });
    for (const button of area.querySelectorAll("[data-mql-action='copy-chronicle']")) {
      button.addEventListener("click", event => {
        event.preventDefault();
        const session = button.dataset.session;
        copyChronicle(this.#chronicleQuest, session === undefined ? undefined : Number(session));
      });
    }
    if (!game.user.isGM) return;
    for (const button of area.querySelectorAll("[data-mql-action='delete-log']")) {
      button.addEventListener("click", event => {
        event.preventDefault();
        const page = fromUuidSync(button.dataset.uuid);
        if (page) deleteLogEntry(page, button.dataset.id);
      });
    }
  }

  static #onArea(event, target) {
    this.#area = target.dataset.area;
    this.render();
  }

  /** A quest's name in another area: open it in the quest list. */
  static #onOpenQuest(event, target) {
    this.show(target.dataset.uuid, { tab: target.dataset.tab });
  }

  static #onTab(event, target) {
    this.#tab = target.dataset.tab;
    this.#selected = null;
    this.render();
  }

  static #onFilter(event, target) {
    this.#filter = target.dataset.filter;
    this.#selected = null;
    this.render();
  }

  static #onSelect(event, target) {
    this.#selected = target.dataset.uuid;
    this.render();
  }

  static async #onCreate() {
    const page = await createQuest();
    if (page) this.show(page.uuid);
  }
}

/** Open the Quest Log (only one at a time), optionally at a quest (and one of its tabs) or in an area of the rail. */
export function openQuestLog(uuid, { area, tab } = {}) {
  const app = foundry.applications.instances.get(APP_ID) ?? new QuestLog();
  if (uuid) return app.show(uuid, { tab });
  return area ? app.showArea(area) : app.render({ force: true });
}

/** Keybinding: open, or close if it is open already. */
export function toggleQuestLog() {
  const app = foundry.applications.instances.get(APP_ID);
  if (app?.rendered) return app.close();
  return openQuestLog();
}

/** Re-render the Quest Log after quest pages change (once per burst of updates). */
export const refreshQuestLog = foundry.utils.debounce(() => {
  const app = foundry.applications.instances.get(APP_ID);
  if (app?.rendered) app.render();
}, 50);
