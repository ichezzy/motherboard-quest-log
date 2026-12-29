/**
 * Deleting something that has set other things off (waiting.mjs, next-quests.mjs, conclusions.mjs): the GM
 * decides whether those go back with it - as if it had never happened - or stay. Without any, deleting an
 * entry doesn't ask.
 */
import { escapeHtml, nextFires, cameFrom } from "./logic.mjs";
import { setOffBy } from "./waiting.mjs";
import { clueIn } from "./conclusions.mjs";
import { inTurn, whenIdle } from "./queue.mjs";

const L = key => game.i18n.localize(key);
const F = (key, data) => game.i18n.format(key, data);

/** As many as the dialog lists by name, and as much of each. */
const SHOWN = 6;
const LENGTH = 80;

/** One thing that was set off, as the dialog lists it. */
function named({ kind, label, quest }) {
  const text = label.length > LENGTH ? `${label.slice(0, LENGTH).trimEnd()} …` : label;
  return F(quest ? "MQL.Delete.EntryIn" : "MQL.Delete.Entry", { kind: L(`MQL.Delete.Kind.${kind}`), label: text, quest });
}

/**
 * @param {string} lead      the dialog's first line
 * @param {Array<{kind: string, label: string, quest: string}>} list   what was set off; quest: if it is in another one
 * @returns {Promise<"back"|"keep"|null>}   null: cancelled
 */
async function ask(title, lead, list) {
  const rows = list.slice(0, SHOWN).map(entry => `<li>${escapeHtml(named(entry))}</li>`);
  if (list.length > SHOWN) rows.push(`<li>${escapeHtml(F("MQL.Delete.More", { n: list.length - SHOWN }))}</li>`);
  const how = await foundry.applications.api.DialogV2.wait({
    window: { title, icon: "fa-solid fa-trash" },
    position: { width: 640 },
    classes: ["mql-ui", "mb-gm"],
    content: `<div class="mb-gm-main"><p class="mb-desc">${lead}</p><p class="mb-desc">${L("MQL.Delete.SetOff")}</p><ul class="mql-set-off">${rows.join("")}</ul></div>`,
    buttons: [
      { action: "back", label: L("MQL.Delete.Back"), icon: "fa-solid fa-rotate-left", default: true },
      { action: "keep", label: L("MQL.Delete.Keep"), icon: "fa-solid fa-trash" },
      { action: "cancel", label: L("Cancel"), icon: "fa-solid fa-xmark" }
    ],
    rejectClose: false
  });
  return how === "back" || how === "keep" ? how : null;
}

/**
 * Before an objective, a clue or a conclusion is deleted.
 * @param {JournalEntryPage} page
 * @param {string} kind     "objective", "clue" or "conclusion"
 * @param {string[]} refs   what goes (waitRef); a conclusion's clues go with it
 * @returns {Promise<object|null>}   the options for the update; null: cancelled
 */
export async function beforeDeleting(page, kind, refs) {
  const list = [...setOffBy(page, refs), ...clueIn(page, refs)];
  if (!list.length) return {};
  const how = await ask(L(`MQL.Delete.Title.${kind}`), L(`MQL.Delete.Lead.${kind}`), list);
  return how && (how === "keep" ? { mqlKeep: true } : {});
}

/** Delete a quest, after asking. Its edit window closes by itself. */
export async function deleteQuest(page) {
  if (!game.user.isGM) return;
  const title = L("MQL.View.DeleteTitle");
  const lead = F("MQL.View.DeleteConfirm", { name: escapeHtml(page.name) });
  const next = page.system.next.filter(row => nextFires(row.when, page.system.status)).map(row => fromUuidSync(row.quest))
    .filter(quest => quest && quest.system.status !== "hidden" && cameFrom(quest.system, page.uuid)).map(quest => ({ kind: "quest", label: quest.name, quest: "" }));
  const list = page.system.status === "hidden" ? [] : [...next, ...setOffBy(page), ...clueIn(page)];
  if (!list.length) {
    const ok = await foundry.applications.api.DialogV2.confirm({
      window: { title, icon: "fa-solid fa-trash" },
      classes: ["mql-ui", "mb-gm"],
      content: `<div class="mb-gm-main"><p class="mb-desc">${lead}</p></div>`,
      rejectClose: false
    });
    if (ok) await page.delete();
    return;
  }
  const how = await ask(title, lead, list);
  if (!how) return;
  // Hiding a quest takes back everything it set off elsewhere.
  if (how === "back") {
    await inTurn(() => page.update({ "system.status": "hidden" }));
    await whenIdle();
  }
  await page.delete();
}
