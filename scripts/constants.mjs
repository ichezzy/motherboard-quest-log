/**
 * Shared constants. No Foundry globals in here, so the tests can import it.
 */

export const MODULE_ID = "motherboard-quest-log";

/** The journal page sub-type, as Foundry stores it. */
export const PAGE_TYPE = `${MODULE_ID}.quest`;

export const SOCKET = `module.${MODULE_ID}`;

/** "hidden" is the only status players never see. */
export const STATUSES = ["hidden", "active", "completed", "failed", "abandoned"];

export const CLOSED_STATUSES = new Set(["completed", "failed", "abandoned"]);

export const STATUS_ICONS = {
  hidden: "fa-solid fa-eye-slash",
  active: "fa-solid fa-circle-dot",
  completed: "fa-solid fa-circle-check",
  failed: "fa-solid fa-circle-xmark",
  abandoned: "fa-solid fa-hourglass-end"
};

/** Log entries (chronicle.mjs): icon and tone (the plate's edge) per kind; a closed quest by its status. */
export const LOG_LOOK = {
  revealed: { icon: "fa-solid fa-scroll" },
  "objective-revealed": { icon: "fa-solid fa-circle-plus" },
  "objective-done": { icon: "fa-solid fa-square-check", tone: "ok" },
  clue: { icon: "fa-solid fa-magnifying-glass" },
  conclusion: { icon: "fa-solid fa-lightbulb", tone: "ok" },
  text: { icon: "fa-solid fa-align-left" },
  countdown: { icon: "fa-solid fa-hourglass-start" },
  "countdown-out": { icon: "fa-solid fa-hourglass-end", tone: "hot" },
  urgent: { icon: "fa-solid fa-fire", tone: "hot" },
  rewards: { icon: "fa-solid fa-gift", tone: "ok" },
  completed: { icon: STATUS_ICONS.completed, tone: "ok" },
  failed: { icon: STATUS_ICONS.failed, tone: "bad" },
  abandoned: { icon: STATUS_ICONS.abandoned }
};

/** A status as a small stamp (Motherboard UI): the kit's colours, a neutral one for the rest. */
export const STATUS_STAMPS = {
  hidden: "is-muted",
  active: "is-active",
  completed: "is-ok",
  failed: "is-failed",
  abandoned: "is-muted"
};

/** Tabs of the Quest Log window. "hidden" is GM only. */
export const TABS = ["active", "closed", "hidden"];

export const TAB_ICONS = {
  active: "fa-solid fa-circle-dot",
  closed: "fa-solid fa-box-archive",
  hidden: "fa-solid fa-eye-slash"
};

/**
 * The GM brief: the eight fields of the quest profile from the Quest Guide
 * (Hook, Who wants what, What the group can do, The twist, The choice, Reward,
 * Consequences later, Secret).
 */
export const BRIEF_FIELDS = ["hook", "wants", "approach", "twist", "choice", "reward", "consequences", "secret"];

/** Same values as CONST.DOCUMENT_OWNERSHIP_LEVELS (kept here for the tests). */
export const OWNERSHIP = { NONE: 0, OBSERVER: 2, OWNER: 3 };

/** The Data Carrier module: shares the secret word; its pages and loot items can be clues. */
export const DATA_CARRIER = "motherboard-data-carrier-journal";

/** Three Clue Rule from the Quest Guide: at least three clues per conclusion. */
export const MIN_CLUES = 3;

/** Daggerheart's currency slots (Homebrew setting; Ferrond names them Bits, Bytes, Chunks). */
export const CURRENCY_KEYS = ["coins", "handfuls", "bags", "chests"];

/** Quest Guide: two to four threads at a time - more open quests get a hint for the GM. */
export const MAX_THREADS = 4;

/* ---------- Group Board (the players' own board) ---------- */

/** Journal page sub-types of the Group Board: one page per card, one per string between two cards. */
export const CARD_TYPE = `${MODULE_ID}.card`;
export const STRING_TYPE = `${MODULE_ID}.string`;
export const BOARD_TYPES = new Set([CARD_TYPE, STRING_TYPE]);

/** What a card can be: a note, a found clue, a conclusion the group has figured out, a link (actor, journal, item, quest). */
export const CARD_KINDS = ["note", "clue", "conclusion", "link"];
/** Cards pinned from a quest, out of the "Found clues" drawer. */
export const SHELF_KINDS = new Set(["clue", "conclusion"]);

/** The board's size in pixels, a card's width, and the grid cards snap to. */
export const BOARD_SIZE = { width: 2400, height: 1600 };
export const CARD_WIDTH = 208;
export const BOARD_GRID = 8;
