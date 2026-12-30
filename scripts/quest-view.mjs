/**
 * The quest as players and GM read it - on the journal page and in the Quest Log window.
 * Both use the same template, the same context and the same buttons.
 */
import { MODULE_ID, STATUSES, STATUS_ICONS, STATUS_STAMPS, BRIEF_FIELDS } from "./constants.mjs";
import {
  visibleObjectives, progress, plainToHtml, patchById, isClosed, isUrgent, clueGroups, foundClues, playerBoard,
  hasRewards, itemLabel, rewardItemsFor, currencyLabel, isDue, obsidianUrl, questTabs, countingAfter, doneBySubs
} from "./logic.mjs";
import { obsidianVault, openInObsidian } from "./obsidian.mjs";
import { openSecrets, openSecretConfig, lockedText } from "./secret.mjs";
import { personalInfo } from "./visibility.mjs";
import { linkInfo, openLink } from "./clues.mjs";
import { sourceOf, toggleConclusion } from "./conclusions.mjs";
import { textsContext, toggleText } from "./texts.mjs";
import { countdownsContext, turnCountdown, toggleCountdown } from "./countdowns.mjs";
import { deleteQuest } from "./deleting.mjs";
import { inTurn } from "./queue.mjs";
import { waitLabels } from "./waiting.mjs";
import { showBoards, markNewClues } from "./board.mjs";
import { currencies, handOutRewards } from "./rewards.mjs";
import { currentSession } from "./session.mjs";
import { sessionTag } from "./follow-ups.mjs";
import { questLog, deleteLogEntry } from "./chronicle.mjs";
import { seriesContext } from "./series.mjs";
import { nextStep, todoList } from "./next-step.mjs";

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

/** The filled button of the GM's bar: icon and what it does (nextStep). */
const NEXT_ICONS = { reveal: "fa-solid fa-eye", complete: "fa-solid fa-circle-check", "hand-out": "fa-solid fa-gift" };

/** Text with Foundry links (@UUID, [[/r]] …) enriched. */
function enrich(html, page, { secrets = false } = {}) {
  if (!html) return "";
  return foundry.applications.ux.TextEditor.implementation.enrichHTML(html, { relativeTo: page, secrets });
}

/** "Revealed by itself after: …" for a hidden objective that waits (waiting.mjs), else "". */
async function waitsLabel(page, objectives, index, conclusions) {
  const waits = await waitLabels(page, countingAfter(objectives, index), conclusions);
  return waits.length ? F("MQL.Wait.By.objective", { list: waits.map(wait => wait.label).join(", ") }) : "";
}

/** The status keys at the bottom of a quest and of its edit window. */
export function statusKeys(status) {
  return STATUSES.map(value => ({ value, label: L(`MQL.Status.${value}`), hint: L(`MQL.View.SetStatus.${value}`), on: value === status }));
}

/**
 * Render context for one quest, for the current user.
 * @param {JournalEntryPage} page
 * @param {{showTitle?: boolean, headingLevel?: number}} [options]
 */
export async function questContext(page, { showTitle = true, headingLevel = 2 } = {}) {
  const system = page.system;
  const isGM = game.user.isGM;
  const status = system.status;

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
      briefLocked = lockedText(err);
    }
  }
  // "Open in Obsidian": only when the quest names a note. Without a vault name the button says so.
  const obsidianLink = secrets?.obsidian?.trim() ?? "";
  const obsidian = obsidianLink ? { url: obsidianUrl(obsidianLink, obsidianVault()) } : null;

  // Main objectives done by their sub-objectives: no tick box of their own
  const auto = new Set(system.objectives.filter((o, i) => doneBySubs(system.objectives, i)).map(o => o.id));
  const objectives = await Promise.all(visibleObjectives(system.objectives, isGM).map(async (o, i, list) => ({
    ...o,
    gm: isGM,
    auto: auto.has(o.id),
    waits: isGM && !o.revealed ? await waitsLabel(page, list, i, secrets?.conclusions) : "",
    html: await enrich(plainToHtml(o.text), page),
    revealLabel: L(o.revealed ? "MQL.View.HideObjective" : "MQL.View.RevealObjective")
  })));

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
      link: linkInfo(c)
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

  // Countdowns: Daggerheart's own (countdowns.mjs)
  const countdowns = countdownsContext(page);

  // Log: what the players saw happen, by session (chronicle.mjs).
  const log = questLog(system.log);

  // Tabs: Overview, Clues (with something on the board), Log (with entries), GM (brief or follow-ups).
  const hasOverview = Boolean(description || texts.length || countdowns.length || objectives.length || outcome || rewards.show);
  const hasClues = Boolean(clueSets.length || clues.length);
  const gmPanel = isGM && Boolean(brief.length || briefLocked || followUps.length);
  const { ids, active } = questTabs({ overview: hasOverview, clues: hasClues, log: log.length > 0, gm: gmPanel }, openTabs.get(page.uuid));
  // GM: found of all clues. Players: the cards on their board.
  const found = isGM ? clueSets.reduce((sum, set) => sum + set.found, 0) : 0;
  const total = isGM ? clueSets.reduce((sum, set) => sum + set.total, 0) : 0;
  const cards = isGM ? 0 : clueSets.length + foundClues(system.conclusions, system.clues).length;
  const due = followUps.filter(f => f.due && !f.done).length;

  // The to-do list: open first, done below. A closed quest keeps the order it had.
  const closed = isClosed(status);
  const todo = closed ? { open: objectives, done: [] } : todoList(objectives);
  const count = progress(system.objectives, isGM);
  // GM: what the quest asks for next (next-step.mjs), and a key for each status
  const next = isGM ? nextStep({ status, progress: count, seen: progress(system.objectives), rewards: hasRewards(plan), handedOut }) : null;
  const tabInfo = {
    overview: {},
    clues: { count: !isGM ? cards : total ? `${found}/${total}` : "", hint: isGM && total ? F("MQL.View.FoundCount", { found, total }) : "" },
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
    closed,
    urgent: isUrgent(page),
    optional: Boolean(system.optional),
    personal: personalInfo(page)?.label ?? "",
    statusLabel: L(`MQL.Status.${status}`),
    statusIcon: STATUS_ICONS[status],
    stamp: STATUS_STAMPS[status],
    statuses: isGM ? statusKeys(status) : [],
    next: next && { ...next, icon: NEXT_ICONS[next.action], label: F(`MQL.Next.${next.text}`, { n: next.n ?? 0 }) },
    giver: { name: system.giver.name, img: system.giver.img, canOpen: canOpenGiver(system.giver.uuid) },
    location: system.location ? await enrich(plainToHtml(system.location), page) : "",
    description,
    texts,
    countdowns,
    objectives,
    todo: { ...todo, title: L(closed ? "MQL.View.Objectives" : "MQL.View.ToDo") },
    known: Boolean(description || texts.length),
    // The series this quest is a part of, as far as this user sees it
    series: seriesContext(page),
    outcome,
    clueSets,
    clues,
    rewards,
    followUps,
    followUpsFirst: due > 0,
    log,
    progress: { ...count, label: count.total ? F("MQL.View.ProgressDone", count) : "" },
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
  if (!game.user.isGM) return;
  return inTurn(async () => {
    if (page.system.status !== status) await page.update({ "system.status": status });
  });
}

/** Flip a tick or an eye in one of a quest's lists - to the other side of what the GM saw when clicking. */
export function toggle(page, list, id, key) {
  if (!game.user.isGM) return;
  const stored = () => foundry.utils.deepClone(page._source.system[list]);
  const on = !stored().find(entry => entry.id === id)?.[key];
  return inTurn(() => page.update({ [`system.${list}`]: patchById(stored(), id, { [key]: on }) }));
}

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

/** Switch a quest's tab in place (no re-render), and remember it for the next render. */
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
  on("open-secret", () => openSecretConfig());
  on("toggle-follow-up", button => toggle(page, "followUps", button.dataset.id, "done"));
  on("toggle-found", button => toggle(page, "clues", button.dataset.id, "found"));

  on("toggle-conclusion", button => toggleConclusion(page, button.dataset.id));
  on("toggle-text", button => toggleText(page, button.dataset.id));
  on("countdown-down", button => turnCountdown(page, button.dataset.id, -1));
  on("countdown-up", button => turnCountdown(page, button.dataset.id, 1));
  on("toggle-countdown", button => toggleCountdown(page, button.dataset.id));

  // The bar at the bottom: the next step, and the status keys
  on("reveal", () => setStatus(page, "active"));
  on("complete", () => setStatus(page, "completed"));
  on("set-status", button => setStatus(page, button.dataset.status));
  on("edit", () => page.sheet.render({ force: true }));
  on("open-obsidian", button => {
    if (button.dataset.url) openInObsidian(button.dataset.url);
    else ui.notifications.warn("MQL.Obsidian.NoVault", { localize: true });
  });
  on("delete", () => deleteQuest(page));
  on("toggle-urgent", () => inTurn(() => page.update({ "system.urgent": !page.system.urgent })));
  on("toggle-optional", () => inTurn(() => page.update({ "system.optional": !page.system.optional })));
  on("toggle-done", button => toggle(page, "objectives", button.dataset.id, "done"));
  on("toggle-reveal", button => toggle(page, "objectives", button.dataset.id, "revealed"));
  on("delete-log", button => deleteLogEntry(page, button.dataset.id));
}
