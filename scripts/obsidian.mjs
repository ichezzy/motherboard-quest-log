/**
 * "Open in Obsidian": a button in the GM bar that opens the quest's note in the GM's Obsidian vault.
 * The vault name is a world setting (empty at first); the note link is a field of the quest,
 * kept with the GM brief (encrypted in secret mode). obsidianUrl() in logic.mjs builds the link.
 */
import { MODULE_ID } from "./constants.mjs";

const SETTING = "obsidianVault";

export function registerObsidian() {
  game.settings.register(MODULE_ID, SETTING, {
    name: "MQL.Settings.Obsidian.Name",
    hint: "MQL.Settings.Obsidian.Hint",
    scope: "world",
    config: true,
    restricted: true,
    type: String,
    default: ""
  });
}

/** The vault's name as Obsidian shows it, or "". */
export function obsidianVault() {
  return String(game.settings.get(MODULE_ID, SETTING) ?? "").trim();
}

/**
 * Hand an obsidian:// link to the operating system.
 * A plain link would make Foundry open a new, empty tab (it opens every link in a tab), and
 * sending the page itself there would make Foundry think it is closing. So: a hidden frame in
 * the browser; the Foundry desktop app hands links from a new window to the system by itself.
 * @param {string} url
 */
export function openInObsidian(url) {
  if (!url) return;
  if (navigator.userAgent.includes("Electron")) {
    window.open(url, "_blank");
    return;
  }
  const frame = document.createElement("iframe");
  frame.hidden = true;
  frame.src = url;
  document.body.append(frame);
  setTimeout(() => frame.remove(), 2000);
}
