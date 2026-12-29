/**
 * Prepared texts: written in advance, they join the quest's description later - when the GM opens
 * their eye, or by themselves once what they wait for has happened (waiting.mjs). Until then only the
 * GM sees them. In secret mode a text is stored encrypted until it is revealed, and again if it is
 * taken back (secret.mjs).
 */
import { openTexts, patchById } from "./logic.mjs";
import { openSecrets, saveSecrets } from "./secret.mjs";
import { waitLabels } from "./waiting.mjs";
import { inTurn } from "./queue.mjs";

const L = key => game.i18n.localize(key);
const F = (key, data) => game.i18n.format(key, data);

/** GM: show a prepared text to the players, or take it back. Opened before its time, nothing closes it by itself (waiting-logic.mjs). */
export async function toggleText(page, id) {
  if (!game.user.isGM) return;
  const revealed = !page._source.system.texts.find(t => t.id === id)?.revealed;
  try {
    await inTurn(async () => {
      const { texts } = await openSecrets(page);
      await saveSecrets(page, { texts: patchById(texts, id, { revealed, auto: false }) });
    });
  } catch (err) {
    ui.notifications.error(err.message);
  }
}

/**
 * The texts under the description, in the GM's order: players get the revealed ones, the GM all of
 * them with an eye, the closed ones with what they wait for.
 * @param {JournalEntryPage} page
 * @param {{texts: object[], conclusions: object[]}|null} secrets   from openSecrets; null for players and without the key
 * @param {(text: string) => Promise<string>} toHtml
 */
export async function textsContext(page, secrets, toHtml) {
  const isGM = game.user.isGM;
  const texts = isGM ? secrets?.texts ?? page.system.texts : openTexts(page.system.texts);
  return Promise.all(texts.map(async text => {
    const waits = isGM && !text.revealed ? await waitLabels(page, text.after, secrets?.conclusions) : [];
    return {
      id: text.id,
      gm: isGM,
      revealed: text.revealed,
      html: text.text?.trim() ? await toHtml(text.text) : "",
      note: L(secrets ? "MQL.Text.Empty" : "MQL.Edit.Encrypted"),
      // The eye: only with something to show, and not without the key in secret mode
      eye: isGM && Boolean(secrets) && Boolean(text.text?.trim()),
      eyeLabel: L(text.revealed ? "MQL.Text.Hide" : "MQL.Text.Show"),
      waits: waits.length ? F("MQL.Wait.By.text", { list: waits.map(wait => wait.label).join(", ") }) : ""
    };
  }));
}
