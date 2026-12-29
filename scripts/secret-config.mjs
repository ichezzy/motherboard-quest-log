import { MODULE_ID } from "./constants.mjs";
import { cryptoAvailable } from "./crypto.mjs";
import {
  secretModeOn, keyReady, secretStatus, setup, unlock, encryptOpen, turnOff, forget, SECRET_CHANGED
} from "./secret.mjs";
import { ask } from "./dialogs.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
const L = key => game.i18n.localize(key);
const F = (key, data) => game.i18n.format(key, data);

/** Window "Secret mode" (Settings → Motherboard: Quest Log). */
export class SecretConfig extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "mql-secret",
    classes: ["mql-secret", "mql-ui", "mb-gm"],
    window: { title: "MQL.Secret.Name", icon: "fa-solid fa-key", resizable: true },
    position: { width: 546, height: "auto" }
  };

  static PARTS = {
    content: { template: `modules/${MODULE_ID}/templates/secret.hbs` }
  };

  /** @inheritDoc */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const on = secretModeOn();
    const ready = on && (await keyReady());
    const crypto = cryptoAvailable();
    const status = secretStatus();
    return Object.assign(context, {
      crypto,
      on,
      ready,
      // The switch rests while this browser can't change anything
      switchLocked: !crypto || (on && !ready),
      status,
      openText: F(status.open === 1 ? "MQL.Secret.StateOpenOne" : "MQL.Secret.StateOpen", { n: status.open })
    });
  }

  /** @inheritDoc */
  async _onRender(context, options) {
    await super._onRender(context, options);
    const el = this.element;
    const field = name => el.querySelector(`[name='${name}']`);
    const run = {
      setup: async () => {
        const word = field("word").value;
        if (word.length < 8) return this.#wrong("word", L("MQL.Secret.TooShort"));
        if (word !== field("repeat").value) return this.#wrong("repeat", L("MQL.Secret.Mismatch"));
        await setup(word);
      },
      unlock: async () => {
        try {
          await unlock(field("word").value);
        } catch (err) {
          return this.#wrong("word", err.message);
        }
      },
      encrypt: () => encryptOpen(),
      forget: async () => {
        if (await ask({
          title: L("MQL.Secret.ForgetTitle"), icon: "fa-solid fa-eraser", yes: L("MQL.Secret.ForgetYes"),
          question: L("MQL.Secret.ForgetQuestion"), note: L("MQL.Secret.ForgetNote")
        })) await forget();
      },
      "turn-off": async () => {
        if (await ask({
          title: L("MQL.Secret.Name"), icon: "fa-solid fa-lock-open", yes: L("MQL.Secret.TurnOffYes"),
          question: L("MQL.Secret.TurnOffTitle"), note: L("MQL.Secret.TurnOffQuestion")
        })) await turnOff();
      }
    };
    // Done: SECRET_CHANGED draws the window again. Something wrong: it says so and keeps what was typed.
    const act = async (event, name) => {
      event.preventDefault();
      try {
        await run[name]();
      } catch (err) {
        this.#wrong(null, err.message);
      }
    };
    for (const button of el.querySelectorAll("[data-mql-action]")) button.addEventListener("click", event => act(event, button.dataset.mqlAction));
    for (const input of el.querySelectorAll("[data-mql-enter]")) {
      input.addEventListener("keydown", event => {
        if (event.key === "Enter" && !event.isComposing) act(event, input.dataset.mqlEnter);
      });
      input.addEventListener("input", () => this.#wrong());
    }
  }

  /** What went wrong, right where the word is typed; without a text, all is well again. */
  #wrong(name = null, text = "") {
    const alert = this.element?.querySelector(".mql-alert");
    if (!alert) return;
    alert.textContent = text;
    alert.hidden = !text;
    for (const input of this.element.querySelectorAll("input")) {
      if (text && input.name === name) input.setAttribute("aria-invalid", "true");
      else input.removeAttribute("aria-invalid");
    }
    if (name) this.element.querySelector(`[name='${name}']`)?.focus();
  }
}

/** Keep an open window current when the key arrives (e.g. after "ready"). */
Hooks.on(SECRET_CHANGED, () => {
  const app = foundry.applications.instances.get("mql-secret");
  if (app?.rendered) app.render();
});
