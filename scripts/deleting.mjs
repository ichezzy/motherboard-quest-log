/**
 * Deleting something that has set other things off (waiting.mjs, next-quests.mjs, conclusions.mjs): the GM
 * decides whether those go back with it - as if it had never happened - or stay. Without any, deleting an
 * entry doesn't ask.
 */
import { escapeHtml, nextFires, cameFrom } from "./logic.mjs";
import { DIALOG_CLASSES, ask, askHtml, cancelButton } from "./dialogs.mjs";
import { setOffBy } from "./waiting.mjs";
import { clueIn } from "./conclusions.mjs";
import { inTurn, whenIdle } from "./queue.mjs";

const L = key => game.i18n.localize(key);
const F = (key, data) => game.i18n.format(key, data);

/** As many as the dialog lists by name, and as much of each. */
const SHOWN = 6;
const LENGTH = 80;

/** One thing that was set off, as the dialog lists it: what it is, and in which quest if that is another one. */
function row({ kind, label, quest }) {
  const text = label.length > LENGTH ? `${label.slice(0, LENGTH).trimEnd()} …` : label;
  const where = [L(`MQL.Delete.Kind.${kind}`), quest].filter(Boolean).join(" · ");
  return `<li><small>${escapeHtml(where)}</small>${escapeHtml(text)}</li>`;
}

/**
 * @param {string} question   HTML
 * @param {Array<{kind: string, label: string, quest: string}>} list   what was set off; quest: if it is in another one
 * @returns {Promise<"back"|"keep"|null>}   null: cancelled
 */
async function askBack({ title, question, img = "" }, list) {
  const rows = list.slice(0, SHOWN).map(row);
  if (list.length > SHOWN) rows.push(`<li>${escapeHtml(F("MQL.Delete.More", { n: list.length - SHOWN }))}</li>`);
  const how = await foundry.applications.api.DialogV2.wait({
    window: { title, icon: "fa-solid fa-trash" },
    position: { width: 660 },
    classes: DIALOG_CLASSES,
    content: askHtml({ question, img, body: `<div class="mql-set-off"><h3>${L("MQL.Delete.SetOff")}</h3><ul>${rows.join("")}</ul></div>` }),
    buttons: [
      { action: "back", label: L("MQL.Delete.Back"), icon: "fa-solid fa-rotate-left" },
      { action: "keep", label: L("MQL.Delete.Keep"), icon: "fa-solid fa-trash", type: "button" },
      { ...cancelButton(), default: true } // Enter leaves everything as it is
    ],
    rejectClose: false
  });
  return how === "back" || how === "keep" ? how : null;
}

/**
 * Before an objective, a clue, a conclusion or a countdown is deleted.
 * @param {JournalEntryPage} page
 * @param {string} kind     "objective", "clue", "conclusion", "countdown" - or "linked": one that stays in Daggerheart
 * @param {string[]} refs   what goes (waitRef); a conclusion's clues go with it
 * @param {object[]} [more]   what else it has set off
 * @returns {Promise<object|null>}   the options for the update; null: cancelled
 */
export async function beforeDeleting(page, kind, refs, more = []) {
  const list = [...more, ...setOffBy(page, refs), ...clueIn(page, refs)];
  if (!list.length) return {};
  const how = await askBack({ title: L(`MQL.Delete.Title.${kind}`), question: L(`MQL.Delete.Lead.${kind}`) }, list);
  return how && (how === "keep" ? { mqlKeep: true } : {});
}

/** Delete a quest, after asking. Its edit window closes by itself. */
export async function deleteQuest(page) {
  if (!game.user.isGM) return;
  const about = {
    title: L("MQL.View.DeleteTitle"),
    question: F("MQL.View.DeleteConfirm", { name: escapeHtml(page.name) }),
    img: page.system.giver?.img ?? ""
  };
  const next = page.system.next.filter(row => nextFires(row.when, page.system.status)).map(row => fromUuidSync(row.quest))
    .filter(quest => quest && quest.system.status !== "hidden" && cameFrom(quest.system, page.uuid)).map(quest => ({ kind: "quest", label: quest.name, quest: "" }));
  const list = page.system.status === "hidden" ? [] : [...next, ...setOffBy(page), ...clueIn(page)];
  if (!list.length) {
    if (await ask({ ...about, note: L("MQL.View.DeleteNote"), icon: "fa-solid fa-trash", yes: L("MQL.View.DeleteTitle") })) await page.delete();
    return;
  }
  const how = await askBack(about, list);
  if (!how) return;
  // Hiding a quest takes back everything it set off elsewhere.
  if (how === "back") {
    await inTurn(() => page.update({ "system.status": "hidden" }));
    await whenIdle();
  }
  await page.delete();
}
