/**
 * Setting "Look": White Signal (dark metal, amber, the clue board as a circuit board) or Plain
 * (Foundry's own style). Works through two classes on <body>, see styles/skin-white-signal.css
 * and styles/board.css.
 */
import { MODULE_ID } from "./constants.mjs";
import { drawStrings } from "./board.mjs";

const LOOKS = {
  whiteSignal: "MQL.Settings.Look.WhiteSignal",
  plain: "MQL.Settings.Look.Plain"
};

export function registerLookSetting() {
  game.settings.register(MODULE_ID, "look", {
    name: "MQL.Settings.Look.Name",
    hint: "MQL.Settings.Look.Hint",
    scope: "world",
    config: true,
    type: String,
    choices: LOOKS,
    default: "whiteSignal",
    onChange: value => applyLook(value)
  });
}

/** Put the look on the page; boards redraw, because traces and strings have different shapes. */
export function applyLook(value = game.settings.get(MODULE_ID, "look")) {
  const whiteSignal = value === "whiteSignal";
  document.body.classList.toggle("mql-skin-ws", whiteSignal);
  document.body.classList.toggle("mql-board-ferrond", whiteSignal);
  for (const set of document.querySelectorAll(".mql-board-set")) drawStrings(set);
}
