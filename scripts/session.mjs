/**
 * The session number, for follow-ups ("remind me in session 7").
 *
 * The GM starts a session with "Start session" - a button in the Ferrond group of the scene
 * controls on the left (if the Motherboard: Ferrond module is active). The number can also be
 * changed in the Quest Log at any time. Before the click, the dialog shows what comes back.
 */
import { MODULE_ID } from "./constants.mjs";
import { escapeHtml } from "./logic.mjs";
import { DIALOG_CLASSES, cancelButton } from "./dialogs.mjs";
import { dueCount, followUpsContext } from "./follow-ups.mjs";
import { notice } from "./notices.mjs";

const SESSION_TEMPLATE = `modules/${MODULE_ID}/templates/session.hbs`;
export const SESSION_CHANGED = `${MODULE_ID}.sessionChanged`;

/** As many follow-ups as the dialog names; the rest is counted. */
const SHOWN = 4;

const L = key => game.i18n.localize(key);
const F = (key, data) => game.i18n.format(key, data);

export function registerSessionSettings() {
  // 0 = not set yet
  game.settings.register(MODULE_ID, "session", {
    scope: "world",
    config: false,
    type: Number,
    default: 0,
    onChange: value => Hooks.callAll(SESSION_CHANGED, value)
  });
}

/** The current session number (0 = not set yet). */
export function currentSession() {
  return Number(game.settings.get(MODULE_ID, "session")) || 0;
}

/** "1 follow-up is due", "3 follow-ups are due". */
function dueText(n) {
  return F(n === 1 ? "MQL.FollowUp.DueOne" : "MQL.FollowUp.DueMany", { n });
}

export async function setSession(number) {
  const n = Math.max(0, Math.floor(Number(number) || 0));
  if (!game.user.isGM || n === currentSession()) return;
  await game.settings.set(MODULE_ID, "session", n);
  if (!n) return;
  const due = dueCount(n);
  notice({ title: F("MQL.Session.Current", { n }), lines: due ? [{ icon: "fa-solid fa-bell", text: dueText(due) }] : [] });
}

/** What is due by session n: a slip for each follow-up, with its quest. */
async function comesBack(n) {
  const { due } = await followUpsContext(n);
  const items = due.flatMap(quest => quest.items.map(item => ({ ...item, quest: quest.name })));
  if (!items.length) return `<p class="mb-hint">${escapeHtml(L("MQL.Session.NothingDue"))}</p>`;
  const rows = items.slice(0, SHOWN).map(({ html, placeholder, quest }) =>
    `<li><small>${escapeHtml(quest)}</small>${html || `<em>${escapeHtml(placeholder)}</em>`}</li>`);
  if (items.length > SHOWN) rows.push(`<li>${escapeHtml(F("MQL.Delete.More", { n: items.length - SHOWN }))}</li>`);
  return `<h3>${escapeHtml(dueText(items.length))}</h3><ul>${rows.join("")}</ul>`;
}

/**
 * A small dialog with the session counter.
 * @param {(n: number) => string} label   the main button, for the number on the counter
 * @returns {Promise<number|null>}
 */
async function askNumber({ title, note = "", value, label, icon }) {
  const result = await foundry.applications.api.DialogV2.wait({
    window: { title, icon: "fa-solid fa-calendar-day" },
    position: { width: 460 },
    classes: ["mql-session-dialog", ...DIALOG_CLASSES],
    content: await foundry.applications.handlebars.renderTemplate(SESSION_TEMPLATE, { note, value }),
    buttons: [
      { action: "ok", label: label(value), icon, default: true, callback: (event, button) => button.form.elements.session.valueAsNumber },
      cancelButton()
    ],
    render: (event, dialog) => activateCounter(dialog.element, label),
    rejectClose: false
  });
  return Number.isInteger(result) && result > 0 ? result : null;
}

/** The counter's keys; the main button and the slips follow the number. */
function activateCounter(element, label) {
  const input = element.querySelector("input[name='session']");
  const back = element.querySelector(".mql-comes-back");
  const main = element.querySelector("footer button[data-action='ok']");
  let turn = 0;
  const update = async () => {
    const n = input.valueAsNumber;
    const valid = Number.isInteger(n) && n > 0;
    main.disabled = !valid;
    element.querySelector("[data-mql-step='-1']").disabled = !valid || n <= 1;
    if (!valid) return;
    main.querySelector("span").textContent = label(n);
    const mine = ++turn; // the texts may have to be opened first: only the newest number counts
    const html = await comesBack(n);
    if (mine === turn) back.innerHTML = html;
  };
  input.addEventListener("input", update);
  for (const button of element.querySelectorAll("[data-mql-step]")) {
    button.addEventListener("click", () => {
      input.value = Math.max(1, (input.valueAsNumber || 0) + Number(button.dataset.mqlStep));
      update();
    });
  }
  update();
}

/** "Start session": the next number, ready to confirm (or to change). */
export async function startSession() {
  if (!game.user.isGM) return;
  const current = currentSession();
  const n = await askNumber({
    title: L("MQL.Session.StartTitle"),
    note: current ? F("MQL.Session.Last", { n: current }) : L("MQL.Session.StartFirst"),
    value: current + 1,
    label: number => F("MQL.Session.Start", { n: number }),
    icon: "fa-solid fa-play"
  });
  if (n) await setSession(n);
}

/** Quest Log button: set the session number by hand. */
export async function editSession() {
  if (!game.user.isGM) return;
  const n = await askNumber({
    title: L("MQL.Session.Title"),
    value: currentSession() || 1,
    label: number => F("MQL.Session.Set", { n: number }),
    icon: "fa-solid fa-check"
  });
  if (n) await setSession(n);
}
