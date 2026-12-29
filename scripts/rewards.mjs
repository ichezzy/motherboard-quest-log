/**
 * Rewards: hand them out to the party or to single characters.
 *
 * Items go into the inventory (stacked if the actor has the same item already), currency goes
 * into Daggerheart's gold slots. The quest remembers what everyone got (`rewards.received`) -
 * that is all players ever see of the rewards. A chat message tells the table.
 * Opens by itself when the GM sets a quest with rewards to "completed".
 */
import { MODULE_ID, PAGE_TYPE, CURRENCY_KEYS } from "./constants.mjs";
import { hasRewards, rewardPlan, itemLabel, currencyLabel, splitAmount, canSplit, planLines, escapeHtml } from "./logic.mjs";
import { DIALOG_CLASSES, cancelButton } from "./dialogs.mjs";
import { questViewers } from "./visibility.mjs";
import { inTurn } from "./queue.mjs";

const L = key => game.i18n.localize(key);
const F = (key, data) => game.i18n.format(key, data);

const HAND_OUT_TEMPLATE = `modules/${MODULE_ID}/templates/hand-out.hbs`;
const DEFAULT_LABELS ={ coins: "Coins", handfuls: "Handfuls", bags: "Bags", chests: "Chests" };

/**
 * The currency slots switched on in Daggerheart's Homebrew setting, with their names.
 * @returns {Array<{key: string, label: string, icon: string}>}
 */
export function currencies() {
  let currency = null;
  try {
    const id = CONFIG.DH?.id ?? game.system.id;
    const key = CONFIG.DH?.SETTINGS?.gameSettings?.Homebrew ?? "Homebrew";
    currency = game.settings.get(id, key)?.currency ?? null;
  } catch { /* another system */ }
  return CURRENCY_KEYS
    .map(key => ({ key, label: currency?.[key]?.label || DEFAULT_LABELS[key], icon: currency?.[key]?.icon || "", enabled: currency?.[key]?.enabled !== false }))
    .filter(c => c.enabled);
}

/**
 * Who can get rewards: Daggerheart's active party (if there is one) and the player characters -
 * the party's members, else every character a player owns.
 * A personal quest's characters come first: they get the rewards (split among them), the party
 * and the other characters stay in the pickers.
 * @returns {{party: Actor|null, characters: Actor[], others: Actor[], personal: boolean}}
 */
export function recipients(page = null) {
  const party = game.actors.party ?? null;
  const members = (party?.system.partyMembers ?? []).filter(actor => actor?.type === "character");
  const characters = members.length
    ? members
    : game.actors.filter(actor => actor.type === "character" && actor.hasPlayerOwner);
  const own = (page?.system.characters ?? []).map(uuid => fromUuidSync(uuid)).filter(actor => actor?.type === "character");
  if (!own.length) return { party, characters, others: [], personal: false };
  return { party, characters: own, others: characters.filter(actor => !own.includes(actor)), personal: true };
}

/** Who gets what. A split goes over `who.characters`; the rest to the party - or, in a personal quest, its first character. */
function planFor(rewards, choices, who) {
  return rewardPlan(rewards, choices, {
    party: who.personal ? null : who.party?.id ?? null,
    characters: who.characters.map(a => a.id)
  });
}

/** Into the inventory: stacked onto the same item if the actor can stack it, else as copies. */
async function giveItem(actor, source, quantity) {
  const data = source.toObject();
  delete data._id;
  delete data.folder;
  delete data.sort;
  delete data.ownership;
  const stackable = data.system && "quantity" in data.system
    && !actor.system.metadata?.unquantifiable?.includes(data.type);
  if (stackable) {
    const same = actor.items.find(i => i.type === data.type && i.name === data.name);
    if (same) return same.update({ "system.quantity": (same.system.quantity ?? 0) + quantity });
    data.system.quantity = quantity;
    return actor.createEmbeddedDocuments("Item", [data]);
  }
  return actor.createEmbeddedDocuments("Item", Array.from({ length: quantity }, () => foundry.utils.deepClone(data)));
}

/** The dialog's form (templates/hand-out.hbs): a row of keys per item and per currency. */
function dialogData(rewards, money, { party, characters, others, personal }) {
  const option = (actor, selected = false) => ({ value: actor.id, label: actor.name, img: actor.img, tip: "", selected });
  const first = personal ? characters[0].id : party?.id ?? characters[0]?.id;
  const order = personal ? [...characters, party, ...others] : [party, ...characters];
  const actorOptions = order.filter(Boolean).map(actor => option(actor, actor.id === first));
  const restTo = personal ? characters[0] : party ?? characters[0];

  const rows = [];
  for (const item of rewards.items) {
    rows.push({ name: `item.${item.id}`, img: item.img || "icons/svg/item-bag.svg", label: itemLabel(item), options: actorOptions });
  }
  for (const c of money) {
    const amount = rewards.currency[c.key];
    if (!(amount > 0)) continue;
    const options = [];
    const split = splitOption(amount, c.label, restTo, characters);
    if (personal) {
      // A personal quest: split among its characters, or all to its one character.
      if (split) options.push({ ...split, selected: true });
      for (const actor of order.filter(Boolean)) options.push(option(actor, !split && actor === characters[0]));
    } else {
      if (party) options.push(option(party, true));
      if (split) options.push({ ...split, selected: !party });
      for (const actor of characters) options.push(option(actor, !party && !split && actor === characters[0]));
    }
    rows.push({ name: `currency.${c.key}`, icon: c.icon || "fa-solid fa-coins", label: `${amount} ${c.label}`, options });
  }
  // Every row has its keys below those of the row above, six at most in one line
  const columns = Math.min(6, Math.max(1, ...rows.map(row => row.options.length)));
  return { rows, columns, text: rewards.text?.trim() ?? "" };
}

/** "Split", in its tooltip "2 Bits each, 1 to Party" - only offered if every character gets at least one. */
function splitOption(amount, label, restTo, characters) {
  if (!canSplit(amount, characters.length)) return null;
  const { each, rest } = splitAmount(amount, characters.length);
  const tip = rest
    ? F("MQL.HandOut.SplitRest", { each, label, rest, name: restTo.name })
    : F("MQL.HandOut.SplitEven", { each, label });
  return { value: "split", label: L("MQL.HandOut.Split"), icon: "fa-solid fa-arrows-split-up-and-left", tip, selected: false };
}

/** Who gets what, as the dialog's keys stand right now. */
function choicesOf(form) {
  const data = foundry.utils.expandObject(new foundry.applications.ux.FormDataExtended(form).object);
  return { items: data.item ?? {}, currency: data.currency ?? {} };
}

/** Keep the receipt at the bottom of the dialog up to date. */
function showSummary(form, rewards, money, who) {
  const list = form.querySelector(".mql-receipt ul");
  if (!list) return;
  const plan = planFor(rewards, choicesOf(form), who);
  const lines = planLines(plan, id => id, money);
  list.innerHTML = lines.map(({ actor: id, text }) => {
    const actor = game.actors.get(id);
    return `<li><img src="${escapeHtml(actor?.img ?? "")}" alt=""><strong>${escapeHtml(actor?.name ?? "?")}</strong><span>${escapeHtml(text)}</span></li>`;
  }).join("");
}

/**
 * Hand out the rewards of a quest (GM only, once).
 * @param {JournalEntryPage} page
 */
export async function handOutRewards(page) {
  if (!game.user.isGM) return;
  const rewards = page.system.rewards;
  if (rewards.handedOut) {
    ui.notifications.warn("MQL.HandOut.Already", { localize: true });
    return;
  }
  if (!hasRewards(rewards)) {
    ui.notifications.warn("MQL.HandOut.Nothing", { localize: true });
    return;
  }
  const who = recipients(page);
  const needsActor = rewards.items.length || Object.values(rewards.currency).some(n => n > 0);
  if (needsActor && !who.party && !who.characters.length) {
    ui.notifications.warn("MQL.HandOut.NoRecipients", { localize: true });
    return;
  }

  const money = currencies();
  const choices = await foundry.applications.api.DialogV2.wait({
    window: { title: F("MQL.HandOut.Title", { quest: page.name }), icon: "fa-solid fa-gift" },
    position: { width: 700 },
    classes: ["mql-hand-out", ...DIALOG_CLASSES],
    content: await foundry.applications.handlebars.renderTemplate(HAND_OUT_TEMPLATE, dialogData(rewards, money, who)),
    buttons: [
      { action: "give", label: L("MQL.HandOut.Give"), icon: "fa-solid fa-gift", default: true, callback: (event, button) => choicesOf(button.form) },
      cancelButton(L("MQL.HandOut.Later")) // the quest's bar keeps the button
    ],
    render: (event, dialog) => {
      const form = dialog.element.querySelector("form");
      if (!form) return;
      form.addEventListener("change", () => showSummary(form, rewards, money, who));
      showSummary(form, rewards, money, who);
    },
    rejectClose: false
  });
  if (!choices?.items) return;

  const plan = planFor(rewards, choices, who);

  const received = [];
  for (const [actorId, share] of plan) {
    const actor = game.actors.get(actorId);
    if (!actor) continue;
    const given = [];
    for (const item of share.items) {
      const source = item.uuid ? await fromUuid(item.uuid) : null;
      if (!source) {
        ui.notifications.warn(F("MQL.HandOut.Missing", { name: item.name }));
        continue;
      }
      await giveItem(actor, source, item.quantity);
      given.push(itemLabel(item));
    }
    if (Object.keys(share.currency).length) {
      const update = {};
      for (const [key, amount] of Object.entries(share.currency)) {
        update[`system.gold.${key}`] = (actor.system.gold?.[key] ?? 0) + amount;
      }
      await actor.update(update);
      given.push(currencyLabel(share.currency, money));
    }
    if (given.length) received.push({ actor: actor.name, text: given.join(", ") });
  }

  await inTurn(() => page.update({ "system.rewards.handedOut": true, "system.rewards.received": received }));

  const lines = received.map(r => `<li><strong>${escapeHtml(r.actor)}:</strong> ${escapeHtml(r.text)}</li>`).join("");
  const text = rewards.text?.trim() ? `<p>${escapeHtml(rewards.text)}</p>` : "";
  // A personal quest's rewards are told only to its players (and the GMs).
  const viewers = questViewers(page.system.characters);
  await ChatMessage.implementation.create({
    speaker: { alias: L("MQL.Title") },
    ...(viewers ? { whisper: game.users.filter(user => user.isGM || viewers.includes(user.id)).map(user => user.id) } : {}),
    content: `<div class="mql-chat-rewards mql-ui"><h3><i class="fa-solid fa-gift" inert></i> ${escapeHtml(F("MQL.HandOut.Chat", { quest: page.name }))}</h3>${lines ? `<ul>${lines}</ul>` : ""}${text}</div>`
  });
}

/** Let the rewards be handed out again (e.g. after a mistake - nothing is taken back). */
export function resetHandOut(page) {
  if (!game.user.isGM) return;
  return inTurn(() => page.update({ "system.rewards.handedOut": false, "system.rewards.received": [] }));
}

export function registerRewards() {
  // Completed with rewards left: open the hand-out right away (only for the GM who did it).
  Hooks.on("updateJournalEntryPage", (page, changes, options, userId) => {
    if (page.type !== PAGE_TYPE || userId !== game.user.id || !game.user.isGM) return;
    if (changes.system?.status !== "completed") return;
    const rewards = page.system.rewards;
    if (!rewards.handedOut && hasRewards(rewards)) handOutRewards(page);
  });
}
