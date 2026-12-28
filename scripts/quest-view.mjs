/**
 * The quest as players and GM read it - on the journal page and in the Quest Log window.
 * Both use the same template, the same context and the same buttons.
 */
import { MODULE_ID, STATUSES, STATUS_ICONS, STATUS_STAMPS, BRIEF_FIELDS } from "./constants.mjs";
import {
  visibleObjectives, progress, plainToHtml, toggleObjective, toggleById, isClosed, isUrgent, clueGroups, foundClues, playerBoard,
  hasRewards, itemLabel, rewardItemsFor, currencyLabel, isDue, escapeHtml, obsidianUrl, questTabs, waitsFor, plainLabel, doneBySubs,
  questsWaitedFor
} from "./logic.mjs";
import { obsidianVault, openInObsidian } from "./obsidian.mjs";
import { openSecrets } from "./secret.mjs";
import { personalInfo } from "./visibility.mjs";
import { linkInfo, openLink } from "./clues.mjs";
import { sourceOf, toggleConclusion } from "./conclusions.mjs";
import { textsContext, toggleText } from "./texts.mjs";
import { waitLabels } from "./waiting.mjs";
import { tiltFor, showBoards, markNewClues } from "./board.mjs";
import { currencies, handOutRewards } from "./rewards.mjs";
import { currentSession } from "./session.mjs";
import { sessionTag } from "./follow-ups.mjs";
import { questLog, deleteLogEntry } from "./chronicle.mjs";
import { seriesContext } from "./series.mjs";

export const VIEW_TEMPLATE = `modules/${MODULE_ID}/templates/quest-view.hbs`;

const L = key => game.i18n.localize(key);
const F = (key, data) => game.i18n.format(key, data);

/** The tab open per quest (Overview, Clues, Log, GM) - it stays open when the view re-renders. */
const openTabs = new Map();

/** Open a quest at one of its tabs next time it renders (if it has that tab). */
export function openQuestTab(uuid, tab) {
  if (uuid && tab) openTabs.set(uuid, tab);
}

const TAB_ICONS = {
  overview: "fa-solid fa-scroll", clues: "fa-solid fa-magnifying-glass", log: "fa-solid fa-clock-rotate-left", gm: "fa-solid fa-user-secret"
};

/**
 * May the current user open the quest giver's actor sheet? GM always; players need at least
 * Limited on the actor. Compendium actors only for the GM (not loaded synchronously).
 */
function canOpenGiver(uuid) {
  if (!uuid) return false;
  if (game.user.isGM) return true;
  try {
    const actor = fromUuidSync(uuid);
    return actor instanceof foundry.abstract.Document && actor.testUserPermission(game.user, "LIMITED");
  } catch {
    return false;
  }
}

/** Open the quest giver's sheet (checks the permission again, the view may be old). */
async function openGiver(page) {
  const uuid = page.system.giver.uuid;
  const actor = uuid ? await fromUuid(uuid) : null;
  if (!actor?.testUserPermission(game.user, "LIMITED")) {
    ui.notifications.warn("MQL.View.GiverNoAccess", { localize: true });
    return;
  }
  actor.sheet.render({ force: true });
}

/** Text with Foundry links (@UUID, [[/r]] …) enriched. */
function enrich(html, page, { secrets = false } = {}) {
  if (!html) return "";
  return foundry.applications.ux.TextEditor.implementation.enrichHTML(html, { relativeTo: page, secrets });
}

/**
 * Render context for one quest, for the current user.
 * @param {JournalEntryPage} page
 * @param {{showTitle?: boolean, headingLevel?: number}} [options]
 */
/** "Revealed by itself after: …" for a hidden objective that waits for others or for other quests, else "". */
function waitsLabel(objectives, index) {
  const needs = waitsFor(objectives, index).map(o => plainLabel(o.text).trim() || F("MQL.Edit.ObjectiveN", { n: objectives.indexOf(o) + 1 }));
  for (const q of questsWaitedFor(objectives[index])) {
    const quest = fromUuidSync(q.uuid);
    if (quest) needs.push(F(`MQL.Edit.AfterQuest.${q.when}`, { name: quest.name }));
  }
  return needs.length ? F("MQL.View.Waits", { list: needs.join(", ") }) : "";
}

export async function questContext(page, { showTitle = true, headingLevel = 2 } = {}) {
  const system = page.system;
  const isGM = game.user.isGM;
  const status = system.status;

  // Main objectives done by their sub-objectives: no tick box of their own
  const auto = new Set(system.objectives.filter((o, i) => doneBySubs(system.objectives, i)).map(o => o.id));
  const objectives = await Promise.all(visibleObjectives(system.objectives, isGM).map(async (o, i, list) => ({
    ...o,
    gm: isGM,
    auto: auto.has(o.id),
    // GM: still hidden, waiting for other objectives (order.mjs)
    waits: isGM && !o.revealed ? waitsLabel(list, i) : "",
    html: await enrich(plainToHtml(o.text), page),
    revealLabel: L(o.revealed ? "MQL.View.HideObjective" : "MQL.View.RevealObjective")
  })));

  // GM brief and conclusions: only ever opened for the GM (encrypted in secret mode).
  const brief = [];
  let briefLocked = "";
  let secrets = null;
  if (isGM) {
    try {
      secrets = await openSecrets(page);
      for (const key of BRIEF_FIELDS) {
        const text = secrets.brief[key];
        if (!text?.trim()) continue;
        brief.push({ key, label: L(`MQL.Quest.FIELDS.brief.${key}.label`), html: await enrich(plainToHtml(text), page) });
      }
    } catch (err) {
      briefLocked = err.message;
    }
  }
  // "Open in Obsidian": only when the quest names a note. Without a vault name the button says so.
  const obsidianLink = secrets?.obsidian?.trim() ?? "";
  const obsidian = obsidianLink ? { url: obsidianUrl(obsidianLink, obsidianVault()) } : null;

  const clue = async c => {
    // A clue may be a conclusion itself, of this quest or another one (conclusions.mjs)
    const from = c.source ? await sourceOf(page, c, secrets?.conclusions) : null;
    const text = from ? from.text : c.text;
    // GM: not found yet, waiting for something to happen (waiting.mjs)
    const needs = isGM && !c.found && !c.source ? await waitLabels(page, c.after, secrets?.conclusions) : [];
    return {
      ...c,
      gm: isGM,
      waits: needs.length ? F("MQL.Wait.By.clue", { list: needs.map(need => need.label).join(", ") }) : "",
      from,
      html: text?.trim() ? await enrich(plainToHtml(text), page) : "",
      link: linkInfo(c),
      tilt: tiltFor(c.id)
    };
  };
  // Detective board. GM: every conclusion with all its clues. Players: the conclusions they have
  // figured out with the found clues that led there; the other found clues as loose cards - never
  // which of them belong together.
  const board = isGM
    ? { sets: clueGroups(secrets?.conclusions ?? system.conclusions, system.clues), loose: [] }
    : playerBoard(system.conclusions, system.clues);
  const clueSets = await Promise.all(board.sets.map(async set => ({
    ...set,
    gm: isGM,
    html: set.text?.trim() ? await enrich(plainToHtml(set.text), page) : "",
    // The eye: only with a text to show, and not without the key in secret mode
    eye: isGM && !briefLocked && Boolean(set.text?.trim()),
    eyeLabel: L(set.revealed ? "MQL.View.ConclusionHide" : "MQL.View.ConclusionShow"),
    countLabel: isGM ? F("MQL.View.FoundCount", { found: set.found, total: set.total }) : "",
    tilt: tiltFor(set.id) / 2,
    clues: await Promise.all(set.clues.map(clue))
  })));
  const clues = await Promise.all(board.loose.map(clue));

  // Rewards: the GM sees the plan; everyone sees what was received once it is handed out.
  // Items the GM revealed show up for the players before the hand-out, too.
  const plan = system.rewards;
  const handedOut = plan.handedOut;
  const shown = plan.items.filter(item => item.revealed).length;
  const rewards = {
    handedOut,
    received: handedOut ? plan.received : [],
    text: (isGM || handedOut) && plan.text?.trim() ? await enrich(plainToHtml(plan.text), page) : "",
    items: handedOut ? [] : rewardItemsFor(plan.items, isGM).map(item => ({ ...item, label: itemLabel(item), img: item.img || "icons/svg/item-bag.svg" })),
    currency: isGM && !handedOut ? currencyLabel(plan.currency, currencies()) : "",
    canHandOut: isGM && !handedOut && hasRewards(plan),
    // GM view: nothing of it is visible to the players yet.
    gmOnly: isGM && !handedOut && !shown,
    help: isGM && !handedOut ? L(shown ? "MQL.View.RewardsPartly" : "MQL.View.RewardsGMOnly") : ""
  };
  rewards.show = isGM ? hasRewards(plan) || handedOut
    : handedOut ? Boolean(rewards.received.length || rewards.text) : rewards.items.length > 0;

  // Follow-ups: GM only.
  const session = currentSession();
  const placeholder = L(briefLocked ? "MQL.Edit.Encrypted" : "MQL.FollowUp.NoText");
  const followUps = isGM
    ? await Promise.all((secrets?.followUps ?? system.followUps).map(async f => ({
      ...f,
      html: f.text?.trim() ? await enrich(plainToHtml(f.text), page) : "",
      placeholder,
      tag: sessionTag(f, session),
      due: isDue(f, session)
    })))
    : [];

  const description = system.description ? await enrich(system.description, page, { secrets: isGM }) : "";
  // Prepared texts: under the description, as if they had been a part of it
  const texts = await textsContext(page, secrets, text => enrich(plainToHtml(text), page));
  const outcome = system.outcome?.trim() ? await enrich(plainToHtml(system.outcome), page) : "";

  // Log: what the players saw happen, by session (chronicle.mjs).
  const log = questLog(system.log);

  // Tabs: Overview, Clues (with something on the board), Log (with entries), GM (brief or follow-ups).
  const hasOverview = Boolean(description || texts.length || objectives.length || outcome || rewards.show);
  const hasClues = Boolean(clueSets.length || clues.length);
  const gmPanel = isGM && Boolean(brief.length || briefLocked || followUps.length);
  const { ids, active } = questTabs({ overview: hasOverview, clues: hasClues, log: log.length > 0, gm: gmPanel }, openTabs.get(page.uuid));
  // GM: found of all clues. Players: the cards on their board.
  const found = isGM ? clueSets.reduce((sum, set) => sum + set.found, 0) : 0;
  const total = isGM ? clueSets.reduce((sum, set) => sum + set.total, 0) : 0;
  const cards = isGM ? 0 : clueSets.length + foundClues(system.conclusions, system.clues).length;
  const due = followUps.filter(f => f.due && !f.done).length;
  const tabInfo = {
    overview: {},
    clues: { count: isGM ? `${found}/${total}` : cards, hint: isGM ? F("MQL.View.FoundCount", { found, total }) : "" },
    log: { count: system.log.length, hint: L("MQL.View.Tabs.LogHint") },
    gm: { hint: L("MQL.View.GMOnly"), badge: due || "", badgeHint: due ? F("MQL.View.Tabs.Due", { n: due }) : "" }
  };
  const tabs = ids.length > 1
    ? ids.map(id => ({ id, label: L(`MQL.View.Tabs.${id === "gm" ? "GM" : id[0].toUpperCase() + id.slice(1)}`), icon: TAB_ICONS[id], active: id === active, ...tabInfo[id] }))
    : null;

  return {
    uuid: page.uuid,
    name: page.name,
    showTitle,
    headingLevel: Math.min(Math.max(Number(headingLevel) || 2, 1), 6),
    isGM,
    status,
    hidden: status === "hidden",
    closed: isClosed(status),
    urgent: isUrgent(page),
    optional: Boolean(system.optional),
    personal: personalInfo(page)?.label ?? "",
    statusLabel: L(`MQL.Status.${status}`),
    statusIcon: STATUS_ICONS[status],
    stamp: STATUS_STAMPS[status],
    statuses: isGM ? STATUSES.map(value => ({ value, label: L(`MQL.Status.${value}`), selected: value === status })) : [],
    giver: { name: system.giver.name, img: system.giver.img, canOpen: canOpenGiver(system.giver.uuid) },
    location: system.location ? await enrich(plainToHtml(system.location), page) : "",
    description,
    texts,
    objectives,
    // The series this quest is a part of, as far as this user sees it
    series: seriesContext(page),
    outcome,
    clueSets,
    clues,
    rewards,
    followUps,
    log,
    progress: progress(system.objectives, isGM),
    tabs,
    tab: { [active]: true },
    hasOverview,
    hasClues,
    gmPanel,
    brief,
    briefLocked,
    obsidian
  };
}

/* -------------------------------------------- */
/*  Buttons                                     */
/* -------------------------------------------- */

export function setStatus(page, status) {
  if (!game.user.isGM || page.system.status === status) return;
  return page.update({ "system.status": status });
}

/** GM: delete a quest after asking - its edit window closes by itself. */
async function deleteQuest(page) {
  if (!game.user.isGM) return;
  const ok = await foundry.applications.api.DialogV2.confirm({
    window: { title: L("MQL.View.DeleteTitle"), icon: "fa-solid fa-trash" },
    classes: ["mql-ui", "mb-gm"],
    content: `<div class="mb-gm-main"><p class="mb-desc">${F("MQL.View.DeleteConfirm", { name: escapeHtml(page.name) })}</p></div>`,
    rejectClose: false
  });
  if (ok) await page.delete();
}

function toggle(page, id, key) {
  if (!game.user.isGM) return;
  const list = foundry.utils.deepClone(page._source.system.objectives);
  return page.update({ "system.objectives": toggleObjective(list, id, key) });
}

/** Switch a quest's tab in place (no re-render), and remember it for the next render. */
/**
 * Show one tab: mark its button (data-mql-tab) and show only its panel (data-mql-panel) under `root`.
 * Used by the quest view and the edit window.
 */
export function switchTab(root, id) {
  for (const button of root.querySelectorAll("[data-mql-tab]")) {
    const on = button.dataset.mqlTab === id;
    button.classList.toggle("is-active", on);
    button.setAttribute("aria-selected", String(on));
  }
  for (const panel of root.querySelectorAll("[data-mql-panel]")) panel.hidden = panel.dataset.mqlPanel !== id;
}

function showTab(root, uuid, id) {
  openTabs.set(uuid, id);
  switchTab(root, id);
  const tab = root.querySelector(`[data-mql-tab='${id}'].is-new`);
  if (tab) {
    tab.classList.remove("is-new");
    markNewClues(root.querySelector("[data-mql-panel='clues']"), uuid);
  }
}

/**
 * Wire up the buttons of a rendered quest view.
 * @param {HTMLElement|null} root   Element that contains the <article class="mql-quest">
 * @param {JournalEntryPage} page
 */
export function activateQuestView(root, page) {
  if (!root || !page) return;

  const on = (action, fn) => {
    for (const button of root.querySelectorAll(`[data-mql-action='${action}']`)) {
      button.addEventListener("click", event => {
        event.preventDefault();
        event.stopPropagation();
        fn(button);
      });
    }
  };

  on("open-giver", () => openGiver(page));
  on("open-link", button => openLink(button.dataset.uuid));
  on("open-quest", button => game.modules.get(MODULE_ID).api.openQuestLog(button.dataset.uuid, { tab: button.dataset.tab }));

  // The board: strings between the cards, and a short glow for clues this browser hasn't seen yet.
  // In a closed Clues tab they wait - the tab gets a dot, and they light up once it is opened.
  showBoards(root);
  const cluesPanel = root.querySelector("[data-mql-panel='clues']");
  if (cluesPanel && !cluesPanel.hidden) markNewClues(cluesPanel, page.uuid);
  else if (cluesPanel && markNewClues(cluesPanel, page.uuid, { peek: true })) {
    root.querySelector("[data-mql-tab='clues']")?.classList.add("is-new");
  }
  for (const button of root.querySelectorAll("[data-mql-tab]")) {
    button.addEventListener("click", event => {
      event.preventDefault();
      showTab(root, page.uuid, button.dataset.mqlTab);
    });
  }

  if (!game.user.isGM) return;

  on("hand-out", () => handOutRewards(page));
  // Texts stay as stored (plain, or empty in secret mode) - only the tick changes.
  on("toggle-follow-up", button => page.update({
    "system.followUps": toggleById(foundry.utils.deepClone(page._source.system.followUps), button.dataset.id, "done")
  }));
  on("toggle-found", button => page.update({
    "system.clues": toggleById(foundry.utils.deepClone(page._source.system.clues), button.dataset.id, "found")
  }));

  on("toggle-conclusion", button => toggleConclusion(page, button.dataset.id));
  on("toggle-text", button => toggleText(page, button.dataset.id));

  on("reveal", () => setStatus(page, "active"));
  on("hide", () => setStatus(page, "hidden"));
  on("edit", () => page.sheet.render({ force: true }));
  on("open-obsidian", button => {
    if (button.dataset.url) openInObsidian(button.dataset.url);
    else ui.notifications.warn("MQL.Obsidian.NoVault", { localize: true });
  });
  on("delete", () => deleteQuest(page));
  on("toggle-urgent", () => page.update({ "system.urgent": !page.system.urgent }));
  on("toggle-optional", () => page.update({ "system.optional": !page.system.optional }));
  on("toggle-done", button => toggle(page, button.dataset.id, "done"));
  on("toggle-reveal", button => toggle(page, button.dataset.id, "revealed"));
  on("delete-log", button => deleteLogEntry(page, button.dataset.id));

  root.querySelector("select[data-mql-status]")?.addEventListener("change", event => {
    setStatus(page, event.currentTarget.value);
  });
}
