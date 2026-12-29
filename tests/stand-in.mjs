/**
 * A tiny stand-in for Foundry's documents and hooks, with the module's real hooks for
 * conclusions, waiting (with the order of objectives), the chronicle, next quests and clue links registered.
 * For tests that follow a change from quest to quest.
 */
import { PAGE_TYPE } from "../scripts/constants.mjs";

const hooks = new Map();
const clone = value => structuredClone(value);
const isPlain = v => v && typeof v === "object" && !Array.isArray(v);
const merge = (target, changes) => {
  for (const [key, value] of Object.entries(changes)) {
    if (isPlain(value) && isPlain(target[key])) merge(target[key], value);
    else target[key] = clone(value);
  }
  return target;
};
/** Only what really changes, as Foundry sends it. */
const diff = (source, changes) => Object.fromEntries(Object.entries(changes)
  .filter(([key, value]) => JSON.stringify(source[key]) !== JSON.stringify(value)));

globalThis.Hooks = {
  on: (name, fn) => hooks.set(name, [...(hooks.get(name) ?? []), fn]),
  call: (name, ...args) => { for (const fn of hooks.get(name) ?? []) fn(...args); },
  once() {}, callAll() {}
};
let ids = 0;
globalThis.foundry = { abstract: { Document: class {} }, utils: {
  debounce: fn => fn, deepClone: clone, randomID: () => `id${++ids}`,
  mergeObject: (a, b, { inplace = true } = {}) => merge(inplace ? a : clone(a), b)
} };
export const pages = [];
globalThis.game = {
  user: { id: "gm", isGM: true }, users: [], actors: [],
  journal: { contents: [{ pages: { contents: pages } }] },
  settings: { get: (module, key) => (key === "session" ? 5 : "") },
  i18n: { localize: key => key, format: key => key, has: () => true }
};
globalThis.ui = { notifications: { error: msg => { throw new Error(msg); }, warn() {}, info() {} } };
globalThis.fromUuidSync = uuid => pages.find(p => p.uuid === uuid) ?? null;

/** How long an update takes: the way to the server and back. */
let trip = () => new Promise(resolve => setTimeout(resolve, 2));
export const noDelay = () => { trip = () => new Promise(resolve => setImmediate(resolve)); };

/** A quest page with its hooks: `update` works like Foundry's. */
export function quest(id, system = {}) {
  const page = {
    id, uuid: id, name: id, type: PAGE_TYPE,
    _source: { system: { status: "active", urgent: false, objectives: [], conclusions: [], clues: [], next: [], log: [], rewards: {}, characters: [], secret: "", brief: {}, obsidian: "", followUps: [], ...system } },
    get system() { return this._source.system; },
    async update(data, options = {}) {
      const system = { ...(data.system ?? {}) };
      for (const [key, value] of Object.entries(data)) if (key.startsWith("system.")) system[key.slice(7)] = value;
      const changes = { system: diff(this._source.system, clone(system)) };
      if (!Object.keys(changes.system).length) return;
      Hooks.call("preUpdateJournalEntryPage", this, changes, options, "gm");
      await trip();
      merge(this._source.system, changes.system);
      Hooks.call("updateJournalEntryPage", this, changes, options, "gm");
    }
  };
  pages.push(page);
  return page;
}

const { registerConclusions } = await import("../scripts/conclusions.mjs");
const { registerWaiting } = await import("../scripts/waiting.mjs");
const { registerChronicle } = await import("../scripts/chronicle.mjs");
const { registerNextQuests } = await import("../scripts/next-quests.mjs");
const { registerClues } = await import("../scripts/clues.mjs");
const { whenIdle } = await import("../scripts/queue.mjs");
registerConclusions();
registerWaiting();
registerChronicle();
registerNextQuests();
registerClues();

/** Everything a change set off in other quests is done - also what that set off in turn, and what waits for the end of it all. */
export async function settled() {
  for (let round = 0; round < 6; round++) {
    await whenIdle();
    await Promise.resolve();
  }
}

/** A fresh world: every quest deleted. */
export function clearQuests() {
  for (const page of pages) Hooks.call("deleteJournalEntryPage", page);
  pages.length = 0;
}
