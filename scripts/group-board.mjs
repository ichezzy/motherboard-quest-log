/**
 * The Group Board: one board for the players (and the GM) for the whole campaign.
 *
 * It lives in a journal of its own that every player owns, so players can change it without
 * the GM online (Foundry lets the owners of a journal create, change and delete its pages).
 * Every card is a page of its own (card-model.mjs). The journal stays out of the sidebar
 * (directory.mjs); the active GM creates it when it is missing.
 */
import { MODULE_ID, CARD_TYPE, STRING_TYPE, BOARD_TYPES, BOARD_SIZE, CARD_WIDTH } from "./constants.mjs";
import { CardData, StringData } from "./card-model.mjs";
import { freeSpot, placeCard, firstView } from "./group-logic.mjs";
import { cardElement, updateCard, enableDragging, enablePanning, fitText } from "./board-surface.mjs";

const { ApplicationV2, HandlebarsApplicationMixin, DialogV2 } = foundry.applications.api;
const { JournalEntryPageHandlebarsSheet } = foundry.applications.sheets.journal;

const L = key => game.i18n.localize(key);
const APP_ID = "mql-group-board";
const BOARD_FLAG = "groupBoard";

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

export class GroupBoard extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: APP_ID,
    classes: ["mql-group-board", "mql-ui"],
    window: { title: "MQL.Group.Title", icon: "fa-solid fa-diagram-project", resizable: true },
    position: { width: 1000, height: 700 },
    actions: {
      addNote: GroupBoard.#onAddNote
    }
  };

  static PARTS = {
    board: {
      template: `modules/${MODULE_ID}/templates/group-board.hbs`,
      scrollable: [".mql-gb-viewport"]
    }
  };

  /** Card elements by page id. */
  #cards = new Map();

  /** A note created here: its text field gets the focus as soon as it shows up. */
  #focusNext = null;

  get journal() {
    return boardJournal();
  }

  get canEdit() {
    return boardTypesKnown() && Boolean(this.journal?.isOwner);
  }

  /** @inheritDoc */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const journal = this.journal;
    const typesKnown = boardTypesKnown();
    return Object.assign(context, {
      ready: Boolean(journal) && typesKnown,
      restart: !typesKnown,
      canEdit: typesKnown && this.canEdit,
      world: game.world.title,
      board: BOARD_SIZE
    });
  }

  /** @inheritDoc */
  async _onRender(context, options) {
    await super._onRender(context, options);
    this.#cards.clear();
    const viewport = this.element.querySelector(".mql-gb-viewport");
    const surface = this.element.querySelector(".mql-gb-surface");
    if (!surface) return;

    const pages = this.#cardPages();
    for (const page of pages) this.#addCard(page);

    enablePanning(viewport, surface);
    if (this.canEdit) {
      enableDragging(surface, { onDrop: (id, x, y) => this.#move(id, x, y) });
      surface.addEventListener("change", event => this.#onTextChange(event));
      surface.addEventListener("input", event => {
        if (event.target.matches(".mql-gb-text")) fitText(event.target);
      });
      surface.addEventListener("keydown", event => {
        // Ctrl+Enter finishes a note.
        if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && event.target.matches(".mql-gb-text")) event.target.blur();
      });
      surface.addEventListener("click", event => {
        const button = event.target.closest(".mql-gb-remove");
        if (button) this.#remove(button.closest(".mql-gb-card")?.dataset.id);
      });
    }
    // First look: where the cards are.
    if (options.isFirstRender) {
      const { left, top } = firstView(pages.map(p => p.system));
      viewport.scrollLeft = left;
      viewport.scrollTop = top;
    }
  }

  /** The cards, oldest first (newer ones lie on top). */
  #cardPages() {
    const pages = this.journal?.pages.contents.filter(p => p.type === CARD_TYPE) ?? [];
    return pages.sort((a, b) => a.sort - b.sort || (a._stats.createdTime ?? 0) - (b._stats.createdTime ?? 0));
  }

  #cardData(page) {
    return { id: page.id, kind: page.system.kind, x: page.system.x, y: page.system.y, text: page.system.text };
  }

  #addCard(page) {
    const surface = this.element?.querySelector(".mql-gb-surface");
    if (!surface) return;
    const el = cardElement(this.#cardData(page), {
      editable: this.canEdit,
      labels: { kind: L(`MQL.Group.Note`), remove: L("MQL.Group.Remove"), placeholder: L("MQL.Group.NotePlaceholder") }
    });
    surface.append(el);
    this.#cards.set(page.id, el);
    const text = el.querySelector(".mql-gb-text");
    if (text) fitText(text);
    if (page.id === this.#focusNext) {
      this.#focusNext = null;
      text?.focus();
    }
  }

  /** A card page was created, changed or deleted - here or by someone else. */
  syncPage(page, deleted = false) {
    if (!this.rendered || page.type !== CARD_TYPE) return;
    const el = this.#cards.get(page.id);
    if (deleted) {
      el?.remove();
      this.#cards.delete(page.id);
    } else if (el) {
      updateCard(el, this.#cardData(page));
    } else {
      this.#addCard(page);
    }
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
    // An empty note just goes; one with text asks first - it may be someone else's.
    const text = this.#cards.get(id)?.querySelector(".mql-gb-text")?.value ?? page.system.text;
    if (text.trim()) {
      const ok = await DialogV2.confirm({
        window: { title: "MQL.Group.RemoveTitle", icon: "fa-solid fa-trash" },
        classes: ["mql-ui", "mb-gm"],
        content: `<div class="mb-gm-main"><p class="mb-desc">${L("MQL.Group.RemoveConfirm")}</p></div>`
      });
      if (!ok) return;
    }
    await page.delete();
  }

  /** "Add note": a new note in the middle of what this user sees right now. */
  static async #onAddNote() {
    const journal = this.journal;
    if (!journal || !this.canEdit) return;
    const viewport = this.element.querySelector(".mql-gb-viewport");
    const centre = placeCard(
      viewport.scrollLeft + viewport.clientWidth / 2 - CARD_WIDTH / 2,
      viewport.scrollTop + viewport.clientHeight / 2 - 60,
      { width: CARD_WIDTH, height: 120 }
    );
    const { x, y } = freeSpot(this.#cardPages().map(p => p.system), centre.x, centre.y);
    const last = Math.max(0, ...journal.pages.contents.map(p => p.sort));
    const id = foundry.utils.randomID();
    this.#focusNext = id;
    await journal.createEmbeddedDocuments("JournalEntryPage", [{
      _id: id,
      name: L("MQL.Group.Note"),
      type: CARD_TYPE,
      sort: last + CONST.SORT_INTEGER_DENSITY,
      system: { kind: "note", x, y, text: "" }
    }], { keepId: true });
  }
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
      if (isBoardPage(page)) openBoard()?.syncPage(page, event === "delete");
    });
  }
  // The journal itself came or went, or its owners changed: draw the window anew.
  for (const event of ["create", "update", "delete"]) {
    Hooks.on(`${event}JournalEntry`, journal => {
      if (isBoardJournal(journal)) openBoard()?.render();
    });
  }
}
