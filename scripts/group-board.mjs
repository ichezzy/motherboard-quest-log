/**
 * The Group Board: one board for the players (and the GM) for the whole campaign.
 *
 * It lives in a journal of its own that every player owns, so players can change it without
 * the GM online (Foundry lets the owners of a journal create, change and delete its pages).
 * Every card is a page of its own (card-model.mjs). The journal stays out of the sidebar
 * (directory.mjs); the active GM creates it when it is missing.
 *
 * Cards: notes the group writes, found clues and figured-out conclusions from the quests (the
 * "Found clues" drawer), and actors, journals, items and quests dragged in from the sidebar. Strings (pages too) tie two
 * cards together: drag from one card's pin to another card, click a trace to cut it.
 * The mouse wheel and the bar in the corner zoom; each user keeps their own zoom.
 */
import { MODULE_ID, PAGE_TYPE, CARD_TYPE, STRING_TYPE, BOARD_TYPES, BOARD_SIZE, CARD_WIDTH, SHELF_KINDS } from "./constants.mjs";
import { CardData, StringData } from "./card-model.mjs";
import { freeSpot, placeCard, firstView, dropSpot, linkKind, cardText, clueKey, clueShelf, stringKey, liveStrings, clampZoom, zoomBox } from "./group-logic.mjs";
import {
  cardElement, updateCard, enableDragging, enablePanning, fitText, showCard, scaleOf,
  drawTraces, enableHighlight, enableConnecting, enableZoom, viewCentre
} from "./board-surface.mjs";
import { foundClues, figuredOut, clueLabel, escapeHtml } from "./logic.mjs";
import { ask } from "./dialogs.mjs";
import { allQuests, canSee, personalInfo } from "./visibility.mjs";
import { linkInfo, linkFromDrop, openLink } from "./clues.mjs";
import { openQuestLog } from "./quest-log.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
const { JournalEntryPageHandlebarsSheet } = foundry.applications.sheets.journal;

const L = key => game.i18n.localize(key);
const F = (key, data) => game.i18n.format(key, data);
const APP_ID = "mql-group-board";
const BOARD_FLAG = "groupBoard";

/** Did this user open or close the "Found clues" drawer since the last reload? Until then it opens while something in it waits. */
let drawerChoice = null;

/** Where this browser remembers the board's zoom. */
const ZOOM_KEY = `${MODULE_ID}.groupBoardZoom`;

/* ---------- The journal ---------- */

/** Is this the Group Board's journal? */
export function isBoardJournal(journal) {
  return Boolean(journal?.flags?.[MODULE_ID]?.[BOARD_FLAG]);
}

/** The Group Board's journal, if it exists yet. */
export function boardJournal() {
  return game.journal.find(isBoardJournal) ?? null;
}

/** Active GM: create the journal if it is missing - every player owns it. */
let creating = null;
function ensureBoardJournal() {
  if (game.user !== game.users.activeGM || boardJournal()) return Promise.resolve();
  creating ??= CONFIG.JournalEntry.documentClass.create({
    name: L("MQL.Group.JournalName"),
    ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER },
    flags: { [MODULE_ID]: { [BOARD_FLAG]: true } }
  }).finally(() => { creating = null; });
  return creating;
}

/**
 * Does the running world know the board's page types? Foundry reads them from module.json when
 * the world is launched - right after an update without a relaunch it doesn't, and every new card
 * would fail with "not a valid type".
 */
export function boardTypesKnown() {
  return foundry.documents.JournalEntryPage.TYPES.includes(CARD_TYPE);
}

/** Is this page part of the Group Board? */
export function isBoardPage(page) {
  return BOARD_TYPES.has(page?.type) && isBoardJournal(page.parent);
}

/**
 * The board's pages inside a journal (only if someone opens the hidden journal, e.g. with
 * "Show quest journals"): a short line instead of Foundry's bare fallback sheet.
 */
class BoardPageSheet extends JournalEntryPageHandlebarsSheet {
  static DEFAULT_OPTIONS = {
    classes: ["mql-board-page-sheet"],
    window: { icon: "fa-solid fa-diagram-project" }
  };

  static EDIT_PARTS = {
    header: super.EDIT_PARTS.header,
    content: { template: `modules/${MODULE_ID}/templates/board-page.hbs` },
    footer: super.EDIT_PARTS.footer
  };

  static VIEW_PARTS = {
    content: { template: `modules/${MODULE_ID}/templates/board-page.hbs` }
  };

  /** @inheritDoc */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    return Object.assign(context, { text: this.document.type === CARD_TYPE ? this.document.system.text : "" });
  }
}

/* ---------- The window ---------- */

const TEMPLATES = `modules/${MODULE_ID}/templates`;

/** Documents that can go on the board, and the Quest Log's own drag data for found clues. */
const CLUE_DRAG = "mql-clue";

export class GroupBoard extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: APP_ID,
    classes: ["mql-group-board", "mql-ui"],
    window: { title: "MQL.Group.Title", icon: "fa-solid fa-diagram-project", resizable: true },
    position: { width: 1026, height: 726 },
    actions: {
      addNote: GroupBoard.#onAddNote,
      toggleDrawer: GroupBoard.#onToggleDrawer,
      pinClue: GroupBoard.#onPinClue,
      showClue: GroupBoard.#onShowClue
    }
  };

  /** Three parts: the head and the drawer redraw on their own, the board keeps its cards. */
  static PARTS = {
    head: { template: `${TEMPLATES}/group-board-head.hbs` },
    board: { template: `${TEMPLATES}/group-board.hbs`, scrollable: [".mql-gb-viewport"] },
    drawer: { template: `${TEMPLATES}/group-board-drawer.hbs`, scrollable: [".mql-gb-drawer-list"] }
  };

  /** Card elements by page id. */
  #cards = new Map();

  /** A note created here: its text field gets the focus as soon as it shows up. */
  #focusNext = null;

  /** Is the "Found clues" drawer open? */
  #drawerOpen = drawerChoice ?? false;

  /** How many found clues are not on the board yet. */
  #openClues = 0;

  /** A redraw of the traces is waiting for the next frame. */
  #traceFrame = null;

  /** This user's zoom (1 = 100 %), kept for the next time the board opens. */
  #zoom = clampZoom(localStorage.getItem(ZOOM_KEY) ?? 1);

  get journal() {
    return boardJournal();
  }

  /** Is opening the drawer what to do next? Then its button is the filled one. */
  get #callClues() {
    return this.canEdit && this.#openClues > 0 && !this.#drawerOpen;
  }

  get canEdit() {
    return boardTypesKnown() && Boolean(this.journal?.isOwner);
  }

  /** @inheritDoc */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const typesKnown = boardTypesKnown();
    const canEdit = this.canEdit;
    const { groups, open } = clueShelf(shelfQuests(), new Set(this.#cardPages()
      .filter(p => SHELF_KINDS.has(p.system.kind)).map(p => clueKey(p.system.quest, p.system.clue))));
    this.#openClues = open;
    if (options.isFirstRender && drawerChoice === null) this.#drawerOpen = canEdit && open > 0;
    return Object.assign(context, {
      ready: Boolean(this.journal) && typesKnown,
      hasCards: this.#cardPages().length > 0,
      callClues: this.#callClues,
      restart: !typesKnown,
      canEdit,
      board: BOARD_SIZE,
      zoom: zoomBox(this.#zoom),
      drawerOpen: this.#drawerOpen,
      openClues: open,
      openCluesHint: game.i18n.format("MQL.Group.OpenClues", { n: open }),
      shelf: groups.map(group => ({
        ...group,
        clues: group.clues.map(clue => ({
          ...clue,
          isConclusion: clue.kind === "conclusion",
          // The link under the text - unless the clue has no text and is called after its link anyway.
          link: clue.text?.trim() ? linkInfo(clue) : null,
          canPin: canEdit && !clue.pinned,
          draggable: canEdit && !clue.pinned
        }))
      }))
    });
  }

  /** @inheritDoc */
  async _onRender(context, options) {
    await super._onRender(context, options);
    if (options.parts.includes("drawer")) this.#activateDrawer();
    if (!options.parts.includes("board")) return;

    this.#cards.clear();
    const viewport = this.element.querySelector(".mql-gb-viewport");
    const surface = this.element.querySelector(".mql-gb-surface");
    if (!surface) return;

    const pages = this.#cardPages();
    for (const page of pages) this.#addCard(page);
    this.#drawTraces();
    document.fonts?.ready.then(() => this.rendered && this.#queueTraces()); // fonts change the cards' height

    enablePanning(viewport, surface);
    enableZoom(viewport, surface, this.element.querySelector(".mql-gb-zoombar"), {
      zoom: this.#zoom,
      onZoom: zoom => {
        this.#zoom = zoom;
        localStorage.setItem(ZOOM_KEY, String(zoom));
      }
    });
    enableHighlight(surface);
    // Links on cards open for everyone, also for those who may only look.
    surface.addEventListener("click", event => {
      const link = event.target.closest("[data-open]");
      if (link) {
        event.preventDefault();
        openCardLink(link.dataset.uuid, link.dataset.open);
        return;
      }
      if (!this.canEdit) return;
      const remove = event.target.closest(".mql-gb-remove");
      if (remove) this.#remove(remove.closest(".mql-gb-card")?.dataset.id);
      const trace = event.target.closest(".mql-gb-string-hit");
      if (trace) this.#cut(trace.closest(".mql-gb-string")?.dataset.id);
    });
    if (this.canEdit) {
      enableDragging(surface, { onDrop: (id, x, y) => this.#move(id, x, y), onMove: () => this.#queueTraces() });
      enableConnecting(surface, { onConnect: (from, to) => this.#connect(from, to) });
      surface.addEventListener("change", event => this.#onTextChange(event));
      surface.addEventListener("input", event => {
        if (!event.target.matches(".mql-gb-text")) return;
        fitText(event.target);
        this.#queueTraces(); // the note grows: its lower edge moves
      });
      surface.addEventListener("keydown", event => {
        // Ctrl+Enter finishes a note.
        if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && event.target.matches(".mql-gb-text")) event.target.blur();
      });
      this.#dropZone(viewport, surface);
    }
    // First look: where the cards are.
    if (options.isFirstRender) {
      const { left, top } = firstView(pages.map(p => p.system));
      viewport.scrollLeft = left * this.#zoom;
      viewport.scrollTop = top * this.#zoom;
    }
  }

  /** Clues in the drawer can be dragged onto the board. */
  #activateDrawer() {
    for (const row of this.element.querySelectorAll(".mql-gb-shelf-clue[draggable='true']")) {
      row.addEventListener("dragstart", event => {
        event.dataTransfer.setData("text/plain", JSON.stringify({ type: CLUE_DRAG, quest: row.dataset.quest, clue: row.dataset.clue }));
        event.dataTransfer.effectAllowed = "copy";
      });
    }
  }

  /** Drop documents from the sidebar (and clues from the drawer) onto the board. */
  #dropZone(viewport, surface) {
    viewport.addEventListener("dragover", event => {
      event.preventDefault();
      viewport.classList.add("is-drop-target");
    });
    viewport.addEventListener("dragleave", event => {
      if (!viewport.contains(event.relatedTarget)) viewport.classList.remove("is-drop-target");
    });
    viewport.addEventListener("drop", event => {
      event.preventDefault();
      viewport.classList.remove("is-drop-target");
      const spot = dropSpot(event.clientX, event.clientY, surface.getBoundingClientRect(), scaleOf(surface));
      this.#onDrop(event, spot).catch(err => console.error("motherboard-quest-log | Group Board", err));
    });
  }

  async #onDrop(event, spot) {
    const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);
    if (data?.type === CLUE_DRAG) return this.#pinClue(data.quest, data.clue, spot);
    const link = await linkFromDrop(data);
    if (!link) {
      ui.notifications.warn("MQL.Group.CantPin", { localize: true });
      return;
    }
    const known = this.#cardPages().find(p => p.system.kind === "link" && p.system.uuid === link.uuid);
    if (known) return this.#showCard(known.id);

    const doc = link.doc;
    const isQuest = doc.type === PAGE_TYPE;
    const withImage = ["Actor", "Item"].includes(doc.documentName) && doc.img && !doc.img.startsWith("icons/svg/");
    await this.#createCard({
      name: link.name,
      system: {
        kind: "link", ...spot, uuid: link.uuid, label: link.name,
        img: withImage ? doc.img : "", quest: isQuest ? link.uuid : "", questName: isQuest ? link.name : ""
      }
    });
  }

  /** The cards, oldest first (newer ones lie on top). */
  #cardPages() {
    const pages = this.journal?.pages.contents.filter(p => p.type === CARD_TYPE) ?? [];
    return pages.sort((a, b) => a.sort - b.sort || (a._stats.createdTime ?? 0) - (b._stats.createdTime ?? 0));
  }

  /** The strings between the cards. */
  #stringPages() {
    // Oldest first, on every screen: later traces make way for earlier ones (routeBetween).
    const pages = this.journal?.pages.contents.filter(p => p.type === STRING_TYPE) ?? [];
    return pages.sort((a, b) => (a._stats.createdTime ?? 0) - (b._stats.createdTime ?? 0) || a.id.localeCompare(b.id));
  }

  /** Draw the traces between the cards anew. */
  #drawTraces() {
    const surface = this.element?.querySelector(".mql-gb-surface");
    if (!surface) return;
    const strings = this.#stringPages().map(p => ({ id: p.id, from: p.system.from, to: p.system.to }));
    const shown = [...this.#cards].filter(([, el]) => !el.classList.contains("is-away")).map(([id]) => id);
    drawTraces(surface, liveStrings(strings, new Set(shown)), { editable: this.canEdit, cut: L("MQL.Group.Cut") });
  }

  /** Draw the traces anew once per frame, however many cards move. */
  #queueTraces() {
    if (this.#traceFrame) return;
    this.#traceFrame = requestAnimationFrame(() => {
      this.#traceFrame = null;
      if (this.rendered) this.#drawTraces();
    });
  }

  #addCard(page) {
    const surface = this.element?.querySelector(".mql-gb-surface");
    if (!surface) return;
    const el = cardElement(cardView(page), {
      editable: this.canEdit,
      labels: { remove: L("MQL.Group.Remove"), placeholder: L("MQL.Group.NotePlaceholder"), connect: L("MQL.Group.Connect") }
    });
    surface.append(el);
    this.#cards.set(page.id, el);
    this.#showEmpty();
    const text = el.querySelector(".mql-gb-text");
    if (text) fitText(text);
    if (page.id === this.#focusNext) {
      this.#focusNext = null;
      text?.focus();
    }
  }

  /** The hint in the middle: only while there is no card. */
  #showEmpty() {
    this.element?.querySelector(".mql-gb-empty")?.toggleAttribute("hidden", this.#cards.size > 0);
  }

  /** A card or string page was created, changed or deleted - here or by someone else. */
  syncPage(page, deleted = false) {
    if (!this.rendered) return;
    this.#queueTraces();
    if (page.type !== CARD_TYPE) return;
    const el = this.#cards.get(page.id);
    if (deleted) {
      el?.remove();
      this.#cards.delete(page.id);
      this.#showEmpty();
    } else if (el) {
      updateCard(el, cardView(page));
    } else {
      this.#addCard(page);
    }
  }

  /** A quest changed: clue and quest cards show what they know now. */
  syncLinkedCards() {
    if (!this.rendered) return;
    for (const page of this.#cardPages()) {
      const el = this.#cards.get(page.id);
      if (el && page.system.kind !== "note") updateCard(el, cardView(page));
    }
    this.#queueTraces();
  }

  #showCard(id) {
    const el = this.#cards.get(id);
    const viewport = this.element.querySelector(".mql-gb-viewport");
    if (el && viewport) showCard(viewport, el);
  }

  /** Where a card added by button lands: the middle of what this user sees right now. */
  #centreSpot() {
    const middle = viewCentre(this.element.querySelector(".mql-gb-viewport"), this.element.querySelector(".mql-gb-surface"));
    const centre = placeCard(middle.x - CARD_WIDTH / 2, middle.y - 60, { width: CARD_WIDTH, height: 120 });
    return freeSpot(this.#cardPages().map(p => p.system), centre.x, centre.y);
  }

  /** Create a card page on top of the others. */
  async #createCard({ name, system }, { focus = false } = {}) {
    const journal = this.journal;
    if (!journal || !this.canEdit) return;
    const last = Math.max(0, ...journal.pages.contents.map(p => p.sort));
    const id = foundry.utils.randomID();
    if (focus) this.#focusNext = id;
    await journal.createEmbeddedDocuments("JournalEntryPage", [{
      _id: id, name: name || L("MQL.Group.Kind.note"), type: CARD_TYPE, sort: last + CONST.SORT_INTEGER_DENSITY, system
    }], { keepId: true });
  }

  /** The card of a pinned clue or conclusion, if it is on the board. */
  #pinned(questUuid, clueId) {
    const key = clueKey(questUuid, clueId);
    return this.#cardPages().find(p => SHELF_KINDS.has(p.system.kind) && clueKey(p.system.quest, p.system.clue) === key);
  }

  /** Pin a found clue or a conclusion - once: if it is on the board already, show it. */
  async #pinClue(questUuid, clueId, spot = null) {
    const known = this.#pinned(questUuid, clueId);
    if (known) return this.#showCard(known.id);
    const quest = visibleQuest(questUuid);
    const clue = quest ? shelfEntries(quest).find(c => c.id === clueId) : null;
    if (!clue) return;
    await this.#createCard({
      name: clueLabel(clue).slice(0, 80),
      system: {
        kind: clue.kind, ...(spot ?? this.#centreSpot()),
        text: clue.text, uuid: clue.uuid ?? "", label: linkInfo(clue)?.name ?? clue.name ?? "",
        quest: quest.uuid, questName: quest.name, clue: clue.id
      }
    });
  }

  async #move(id, x, y) {
    const page = this.journal?.pages.get(id);
    if (!page) return;
    await page.update({ "system.x": x, "system.y": y });
  }

  async #onTextChange(event) {
    const field = event.target;
    if (!field.matches(".mql-gb-text")) return;
    const page = this.journal?.pages.get(field.closest(".mql-gb-card")?.dataset.id);
    if (page && page.system.text !== field.value) await page.update({ "system.text": field.value });
  }

  async #remove(id) {
    const page = id ? this.journal?.pages.get(id) : null;
    if (!page) return;
    // Clues and links can be pinned again; a note with text asks first - it may be someone else's.
    const text = page.system.kind === "note"
      ? this.#cards.get(id)?.querySelector(".mql-gb-text")?.value ?? page.system.text : "";
    if (text.trim()) {
      const ok = await ask({
        title: L("MQL.Group.RemoveTitle"), icon: "fa-solid fa-trash", yes: L("MQL.Group.RemoveTitle"),
        question: L("MQL.Group.RemoveConfirm"),
        body: `<p class="mql-slip">${escapeHtml(text.trim())}</p>`
      });
      if (!ok) return;
    }
    // The card's strings go with it.
    const strings = this.#stringPages().filter(p => p.system.from === id || p.system.to === id).map(p => p.id);
    await this.journal.deleteEmbeddedDocuments("JournalEntryPage", [id, ...strings]);
  }

  /** Tie two cards together - once: a second string between the same two cards is left out. */
  async #connect(from, to) {
    if (!from || !to || from === to || !this.canEdit) return;
    const key = stringKey(from, to);
    if (this.#stringPages().some(p => stringKey(p.system.from, p.system.to) === key)) return;
    await this.journal.createEmbeddedDocuments("JournalEntryPage", [{
      name: L("MQL.Group.Trace"), type: STRING_TYPE, system: { from, to }
    }]);
  }

  /** Cut a string (no question: it is drawn again in a moment). */
  async #cut(id) {
    const page = id ? this.journal?.pages.get(id) : null;
    if (page?.type === STRING_TYPE) await page.delete();
  }

  /** "Add note": a new note in the middle of what this user sees right now. */
  static async #onAddNote() {
    await this.#createCard({ name: L("MQL.Group.Kind.note"), system: { kind: "note", ...this.#centreSpot(), text: "" } }, { focus: true });
  }

  static #onToggleDrawer(event, button) {
    this.#drawerOpen = drawerChoice = !this.#drawerOpen;
    this.element.querySelector(".mql-gb-drawer")?.toggleAttribute("hidden", !this.#drawerOpen);
    button.setAttribute("aria-pressed", String(this.#drawerOpen));
    button.classList.toggle("is-ghost", !this.#callClues);
    this.element.querySelector("[data-action='addNote']")?.classList.toggle("is-ghost", this.#callClues);
  }

  static async #onPinClue(event, button) {
    const row = button.closest(".mql-gb-shelf-clue");
    await this.#pinClue(row?.dataset.quest, row?.dataset.clue);
  }

  static #onShowClue(event, button) {
    const row = button.closest(".mql-gb-shelf-clue");
    const page = this.#pinned(row?.dataset.quest, row?.dataset.clue);
    if (page) this.#showCard(page.id);
  }
}

/* ---------- What a card shows ---------- */

/**
 * What a quest has for the drawer: the conclusions the group has figured out, then its found clues.
 * A clue that is another quest's conclusion is left out if that quest shows it already.
 */
function shelfEntries(page) {
  const { conclusions, clues } = page.system;
  return [
    ...figuredOut(conclusions).map(({ id, text }) => ({ id, text, kind: "conclusion" })),
    ...foundClues(conclusions, clues).filter(c => !(c.source && visibleQuest(c.quest))).map(c => ({ ...c, kind: "clue" }))
  ];
}

/** Quests whose found clues the group may pin: the ones this user sees, never hidden ones. */
function shelfQuests() {
  return allQuests()
    .filter(page => canSee(page) && page.system.status !== "hidden")
    .map(page => ({
      uuid: page.uuid,
      name: page.name,
      personal: personalInfo(page)?.label ?? "",
      clues: shelfEntries(page)
    }));
}

/** A quest page, if this user may see it. */
function visibleQuest(uuid) {
  if (!uuid) return null;
  try {
    const page = fromUuidSync(uuid);
    return page?.type === PAGE_TYPE && canSee(page) && page.system.status !== "hidden" ? page : null;
  } catch {
    return null;
  }
}

/** Is what this card was pinned from no longer found, though its quest is still there? */
function takenBack({ kind, quest, clue }) {
  const page = quest ? fromUuidSync(quest) : null;
  if (page?.type !== PAGE_TYPE) return false;
  const { conclusions, clues } = page.system;
  return !(kind === "conclusion" ? figuredOut(conclusions) : clues.filter(c => c.found)).some(entry => entry.id === clue);
}

/**
 * What a card shows to this user. Clue, conclusion and quest cards follow their quest while the user may
 * see it; otherwise they keep what was pinned. A clue or conclusion that has been taken back in its quest
 * is out of sight for players, with its traces - it returns to its place if it is found again.
 */
function cardView(page) {
  const s = page.system;
  const view = { id: page.id, kind: s.kind, x: s.x, y: s.y };
  if (s.kind === "note") return { ...view, head: L("MQL.Group.Kind.note"), text: s.text };

  const quest = visibleQuest(s.quest);
  if (SHELF_KINDS.has(s.kind)) {
    const live = s.kind === "conclusion"
      ? figuredOut(quest?.system.conclusions).find(c => c.id === s.clue)
      : quest?.system.clues.find(c => c.id === s.clue && c.found);
    const clue = live ?? { text: s.text, uuid: s.uuid, name: s.label };
    const back = takenBack(s);
    const head = L(`MQL.Group.Kind.${s.kind}`);
    return {
      ...view,
      faded: back && game.user.isGM,
      away: back && !game.user.isGM,
      head: back ? F("MQL.Group.TakenBack", { kind: head }) : head,
      text: cardText(clue.text),
      link: linkInfo(clue),
      quest: s.quest ? { uuid: s.quest, name: quest?.name ?? s.questName, canOpen: Boolean(quest) } : null
    };
  }

  const isQuest = Boolean(s.quest);
  const info = linkInfo({ uuid: s.uuid, name: s.label });
  const link = info && (isQuest
    ? { ...info, name: quest?.name ?? s.questName ?? info.name, icon: "fa-solid fa-list-check", canOpen: Boolean(quest) }
    : info);
  let img = s.img;
  if (img && !isQuest) {
    try {
      img = fromUuidSync(s.uuid)?.img || img;
    } catch { /* gone: keep the pinned picture */ }
  }
  const look = linkKind(s.uuid, isQuest);
  return { ...view, look, head: L(`MQL.Group.Kind.${look}`), img, link };
}

/** Open what a card links to: quests in the Quest Log, everything else as clues do. */
async function openCardLink(uuid, what) {
  if (!uuid) return;
  if (what === "quest") return openQuestLog(uuid);
  const doc = await fromUuid(uuid);
  if (doc?.type === PAGE_TYPE) return openQuestLog(uuid);
  return openLink(uuid);
}

/** Open the Group Board (only one at a time). */
export function openGroupBoard() {
  const app = foundry.applications.instances.get(APP_ID) ?? new GroupBoard();
  return app.render({ force: true });
}

/** Keybinding: open, or close if it is open already. */
export function toggleGroupBoard() {
  const app = foundry.applications.instances.get(APP_ID);
  if (app?.rendered) return app.close();
  return openGroupBoard();
}

/** Redraw the head (count) and the drawer, once per burst of changes. */
const refreshShelf = foundry.utils.debounce(() => {
  openBoard()?.render({ parts: ["head", "drawer"] });
}, 100);

function openBoard() {
  const app = foundry.applications.instances.get(APP_ID);
  return app?.rendered ? app : null;
}

/** New board pages never show up as a choice in Foundry's "Add page" dialog. */
function hideFromCreateDialog() {
  const cls = CONFIG.JournalEntryPage.documentClass;
  const original = cls.createDialog;
  cls.createDialog = function (data = {}, createOptions = {}, options = {}) {
    if (!options.types) options = { ...options, types: this.TYPES.filter(type => !BOARD_TYPES.has(type)) };
    return original.call(this, data, createOptions, options);
  };
}

/** "init": page types, keybinding, live updates. */
export function registerGroupBoard() {
  CONFIG.JournalEntryPage.dataModels[CARD_TYPE] = CardData;
  CONFIG.JournalEntryPage.dataModels[STRING_TYPE] = StringData;
  foundry.applications.apps.DocumentSheetConfig.registerSheet(
    foundry.documents.JournalEntryPage,
    MODULE_ID,
    BoardPageSheet,
    { types: [CARD_TYPE, STRING_TYPE], makeDefault: true, label: "MQL.Group.Title" }
  );
  hideFromCreateDialog();

  game.keybindings.register(MODULE_ID, "toggleBoard", {
    name: "MQL.Keybinding.ToggleBoard",
    editable: [],
    onDown: () => {
      toggleGroupBoard();
      return true;
    }
  });

  Hooks.once("ready", () => {
    ensureBoardJournal().catch(err => console.error("motherboard-quest-log | Group Board", err));
  });
  // A GM who takes over (the old one left) sets the board up too.
  Hooks.on("userConnected", () => {
    ensureBoardJournal().catch(err => console.error("motherboard-quest-log | Group Board", err));
  });

  for (const event of ["create", "update", "delete"]) {
    Hooks.on(`${event}JournalEntryPage`, page => {
      if (isBoardPage(page)) {
        openBoard()?.syncPage(page, event === "delete");
        // A clue went on the board or off it: the drawer and its count change.
        if (event !== "update" && SHELF_KINDS.has(page.system?.kind)) refreshShelf();
      } else if (page.type === PAGE_TYPE) {
        // A quest changed: found clues, names, who may see it.
        refreshShelf();
        openBoard()?.syncLinkedCards();
      }
    });
  }
  // The journal itself came or went, or its owners changed: draw the window anew.
  for (const event of ["create", "update", "delete"]) {
    Hooks.on(`${event}JournalEntry`, journal => {
      if (isBoardJournal(journal)) openBoard()?.render();
    });
  }
}
