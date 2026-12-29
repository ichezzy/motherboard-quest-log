/**
 * Every question of the module, in one form: what will happen in large type, the consequence below
 * it, and a main button that names the action ("Delete quest", not "Yes").
 */
import { escapeHtml } from "./logic.mjs";

/** The class list of every dialog here: the module's root class, and the kit's for GM forms. */
export const DIALOG_CLASSES = ["mql-ui", "mb-gm"];

/** The question itself, as dialog content. question, note, body: HTML - escape names before. */
export function askHtml({ img = "", question, note = "", body = "" }) {
  return `<div class="mb-gm-main">
    <div class="mql-ask">
      ${img ? `<img src="${escapeHtml(img)}" alt="">` : ""}
      <div><p class="mql-ask-question">${question}</p>${note ? `<p class="mql-ask-note">${note}</p>` : ""}</div>
    </div>
    ${body}
  </div>`;
}

/** The second button: plain, not filled like the main one. */
export function cancelButton(label = game.i18n.localize("Cancel")) {
  return { action: "cancel", label, icon: "fa-solid fa-xmark", type: "button" };
}

/**
 * Ask before something is lost for good. Enter leaves things as they are.
 * @returns {Promise<boolean>}   true only for the main button
 */
export async function ask({ title, icon, yes, yesIcon = icon, ...content }) {
  const answer = await foundry.applications.api.DialogV2.confirm({
    window: { title, icon },
    position: { width: 460 },
    classes: DIALOG_CLASSES,
    content: askHtml(content),
    yes: { label: yes, icon: yesIcon, default: false },
    no: { label: game.i18n.localize("Cancel"), default: true },
    rejectClose: false
  });
  return answer === true;
}
