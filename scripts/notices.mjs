/**
 * The module's notices: a strip of sheet metal at the top of the screen instead of Foundry's blue bar.
 * They go through Foundry's own queue - it stacks them, a click takes one away, after five seconds they
 * are gone. A notice about a quest has a key that opens it in the Quest Log.
 * Warnings and errors stay as Foundry shows them.
 */
import { MODULE_ID } from "./constants.mjs";
import { escapeHtml } from "./logic.mjs";

/** As many lines as one notice shows; what goes beyond is counted. */
const SHOWN = 4;

const OPEN = "mql-notice-open";

/**
 * The notice as HTML. Only inline elements: Foundry puts it into a paragraph.
 * @param {object} notice
 * @param {string} [notice.title]   whom or what it is about (a quest's name)
 * @param {Array<{icon?: string, kind?: string, text?: string, tone?: string}>} [notice.lines]   plain text
 * @param {string} [notice.uuid]    a quest to open, and at which of its tabs
 * @param {string} [notice.tab]
 */
export function noticeHtml({ title = "", lines = [], uuid = "", tab = "" }) {
  const rows = lines.slice(0, SHOWN).map(({ icon = "", kind = "", text = "", tone = "" }) => [
    `<span class="mql-notice-line${tone ? ` is-${tone}` : ""}">`,
    icon ? `<i class="${escapeHtml(icon)}" inert></i>` : "",
    "<span>",
    kind ? `<b>${escapeHtml(kind)}</b> ` : "",
    escapeHtml(text),
    "</span></span>"
  ].join(""));
  if (lines.length > SHOWN) rows.push(`<span class="mql-notice-line"><span>${escapeHtml(game.i18n.format("MQL.Delete.More", { n: lines.length - SHOWN }))}</span></span>`);
  return [
    `<span class="mql-notice mql-ui">`,
    `<span class="mql-notice-body">`,
    title ? `<strong>${escapeHtml(title)}</strong> ` : "",
    rows.join(" "),
    "</span>",
    uuid ? ` <button type="button" class="mb-btn is-ghost is-small ${OPEN}" data-uuid="${escapeHtml(uuid)}" data-tab="${escapeHtml(tab)}">${escapeHtml(game.i18n.localize("MQL.Notify.Open"))}</button>` : "",
    "</span>"
  ].join("");
}

/** Show a notice (see noticeHtml). A string is a single line. */
export function notice(what) {
  ui.notifications.info(noticeHtml(typeof what === "string" ? { lines: [{ icon: "fa-solid fa-circle-info", text: what }] } : what));
}

/** The key on a notice. Foundry has taken the notice off the page by the time the click gets here. */
export function registerNotices() {
  document.addEventListener("click", event => {
    const button = event.target.closest?.(`.${OPEN}`);
    if (button) game.modules.get(MODULE_ID).api.openQuestLog(button.dataset.uuid, { tab: button.dataset.tab });
  });
}
