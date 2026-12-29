/**
 * Follow-ups: consequences that come back later. The GM sees them in the Quest Log's
 * "Follow-ups" area; when a new session starts and something is due, it opens there by itself.
 */
import { MODULE_ID } from "./constants.mjs";
import { dueFollowUps, upcomingFollowUps, isDue, toggleById, patchById, plainToHtml } from "./logic.mjs";
import { allQuests } from "./visibility.mjs";
import { openSecrets, lockedText } from "./secret.mjs";
import { currentSession } from "./session.mjs";
import { inTurn } from "./queue.mjs";

/** The Follow-ups area, a partial of the Quest Log. */
export const FOLLOW_UPS_TEMPLATE = `modules/${MODULE_ID}/templates/follow-ups.hbs`;

const L = key => game.i18n.localize(key);
const F = (key, data) => game.i18n.format(key, data);

/** How many follow-ups are due right now, over all quests. */
export function dueCount(session = currentSession()) {
  return allQuests().reduce((sum, page) => sum + dueFollowUps(page.system.followUps, session).length, 0);
}

/** "Session 7", "Session 7 (2 ago)", or "No session". */
export function sessionTag(followUp, session) {
  if (!followUp.session) return L("MQL.FollowUp.NoSession");
  const tag = F("MQL.FollowUp.InSession", { n: followUp.session });
  return isDue(followUp, session) && followUp.session < session
    ? `${tag} · ${F("MQL.FollowUp.Overdue", { n: session - followUp.session })}` : tag;
}

/**
 * What the Follow-ups area of the Quest Log shows (GM only): what is due, and what is coming up.
 * Texts may be encrypted (secret mode) - they open once per quest.
 */
export async function followUpsContext(session = currentSession()) {
  const due = [];
  const upcoming = [];
  let locked = "";

  for (const page of allQuests()) {
    const list = page.system.followUps ?? [];
    const now = dueFollowUps(list, session);
    const later = upcomingFollowUps(list, session);
    if (!now.length && !later.length) continue;
    let texts = new Map(list.map(f => [f.id, f.text]));
    let placeholder = L("MQL.FollowUp.NoText");
    try {
      texts = new Map((await openSecrets(page)).followUps.map(f => [f.id, f.text]));
    } catch (err) {
      locked = lockedText(err);
      placeholder = L("MQL.Edit.Encrypted");
    }
    const entry = f => {
      const text = texts.get(f.id) ?? "";
      return {
        ...f,
        html: text.trim() ? plainToHtml(text) : "",
        placeholder,
        tag: sessionTag(f, session),
        overdue: isDue(f, session) && f.session < session
      };
    };
    const quest = { uuid: page.uuid, name: page.name };
    if (now.length) due.push({ ...quest, items: now.map(entry) });
    upcoming.push(...later.map(f => ({ ...entry(f), ...quest })));
  }

  // What is on its way: the next session first, those without one last
  upcoming.sort((a, b) => (a.session || Infinity) - (b.session || Infinity) || 0);
  return { due, upcoming, locked };
}

/** Tick a follow-up done (or not), or move it to the next session. Only flags and numbers change. */
export async function markFollowUp(uuid, id, kind) {
  const page = uuid ? await fromUuid(uuid) : null;
  if (!page || !game.user.isGM) return;
  await inTurn(() => {
    const list = foundry.utils.deepClone(page._source.system.followUps);
    const next = kind === "later" ? patchById(list, id, { session: currentSession() + 1 }) : toggleById(list, id, "done");
    return page.update({ "system.followUps": next });
  });
}

/** Open the Quest Log at the follow-ups (GM only). */
export function openFollowUps() {
  if (!game.user.isGM) return;
  return game.modules.get(MODULE_ID).api.openQuestLog(null, { area: "followUps" });
}

/** New session: open the reminders if anything is due (active GM only). */
export function onSessionChanged() {
  if (game.user !== game.users.activeGM) return;
  const n = dueCount();
  if (!n) return;
  ui.notifications.info(F("MQL.FollowUp.DueNotice", { n }));
  openFollowUps();
}
