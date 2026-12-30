import { MODULE_ID, BRIEF_FIELDS } from "./constants.mjs";
import {
  addObjective, removeObjective, moveObjective, removeById, patchById, toggleSub, doneBySubs, countingAfter, restingAfter, rebase,
  blankConclusion, blankClue, removeConclusion, clueGroups, addRewardItem, blankFollowUp, isDue, blankNext, NEXT_WHEN,
  blankText, moveById
} from "./logic.mjs";
import { allQuests } from "./visibility.mjs";
import { currentSession } from "./session.mjs";
import { VIEW_TEMPLATE, questContext, activateQuestView, switchTab, statusKeys, setStatus } from "./quest-view.mjs";
import { openSecrets, secretValues, secretsWritable, secretModeOn, isEncrypted, pickBrief, openSecretConfig, lockedText } from "./secret.mjs";
import { parseQuestProfile } from "./profile.mjs";
import { linkInfo, linkFromDrop, openToPlayers } from "./clues.mjs";
import { currencies, resetHandOut } from "./rewards.mjs";
import { seriesField, renameSeries } from "./series.mjs";
import { sourceOf, conclusionChoices } from "./conclusions.mjs";
import { addWait, removeWait, waitRef, parseWait } from "./waiting-logic.mjs";
import { waitLabels, waitChoices } from "./waiting.mjs";
import {
  countdownFields, addCountdown, linkCountdown, editCountdown, toggleCountdown, setCountdownEnd, removeCountdown, returnCountdown
} from "./countdowns.mjs";
import { beforeDeleting } from "./deleting.mjs";
import { DIALOG_CLASSES, cancelButton } from "./dialogs.mjs";
import { notice } from "./notices.mjs";
import { inTurn } from "./queue.mjs";

const { JournalEntryPageHandlebarsSheet } = foundry.applications.sheets.journal;

export const EDIT_TEMPLATE = `modules/${MODULE_ID}/templates/quest-edit.hbs`;
const EDIT_TABS_TEMPLATE = `modules/${MODULE_ID}/templates/edit-tabs.hbs`;
const EDIT_FOOT_TEMPLATE = `modules/${MODULE_ID}/templates/edit-foot.hbs`;
const PASTE_TEMPLATE = `modules/${MODULE_ID}/templates/paste.hbs`;

const L = key => game.i18n.localize(key);
const F = (key, data) => game.i18n.format(key, data);

/** "Paste quest profile": the main button, for as many fields as the text has. */
function pasteLabel(n) {
  return n ? F(n === 1 ? "MQL.Paste.ApplyOne" : "MQL.Paste.ApplyMany", { n }) : L("MQL.Paste.Apply");
}

/** While something is pasted: a lamp for every field found in it, before anything is saved. old: what stands there now. */
function showPasted(element, old) {
  const text = element.querySelector("textarea[name='profile']");
  const main = element.querySelector("footer button[data-action='ok']");
  const update = () => {
    const { name, brief, count } = parseQuestProfile(text.value);
    for (const row of element.querySelectorAll(".mql-paste-fields [data-field]")) {
      const text = count ? { name, ...brief }[row.dataset.field] : null;
      const before = old[row.dataset.field]?.trim();
      row.classList.toggle("is-found", Boolean(text));
      row.classList.toggle("is-replacing", Boolean(text && before) && text.trim() !== before);
    }
    element.querySelector(".mql-alert").hidden = count > 0 || !text.value.trim();
    main.querySelector("span").textContent = pasteLabel(count && count + (name ? 1 : 0));
    main.disabled = !count;
  };
  text.addEventListener("input", update);
  update();
}

/** Can the browser make a field as high as its text? */
const FITS_BY_ITSELF = globalThis.CSS?.supports?.("field-sizing", "content") ?? false;

/** The edit window's tabs, in order. */
const EDIT_TABS = [
  { id: "basics", icon: "fa-solid fa-scroll", label: "MQL.Edit.Tabs.Basics" },
  { id: "objectives", icon: "fa-solid fa-list-ol", label: "MQL.Edit.Objectives" },
  { id: "clues", icon: "fa-solid fa-magnifying-glass", label: "MQL.Edit.Clues" },
  { id: "rewards", icon: "fa-solid fa-gift", label: "MQL.Edit.Rewards" },
  { id: "gm", icon: "fa-solid fa-user-secret", label: "MQL.View.Tabs.GM" }
];

/** Which countdowns a quest has, and their names: with others the window is drawn anew (After lists them, too). */
const countdownNames = page => JSON.stringify((page._source.system.countdowns ?? []).map(({ id, name, own }) => [id, name, own]));

/** Same conclusions, same texts, same order? */
function sameTexts(a, b) {
  return a.length === b.length && a.every((entry, i) => entry.id === b[i].id && (entry.text ?? "") === (b[i].text ?? "")
    && Boolean(entry.revealed) === Boolean(b[i].revealed));
}

/** A stored list to compare the form with (rebase): the texts always count as they stand in the form. */
const withoutTexts = (list = []) => foundry.utils.deepClone(list).map(({ text, ...entry }) => entry);

/**
 * One sheet, two modes - like Foundry's own pages:
 * view inside the journal, edit in a window of its own.
 *
 * The lists with buttons (conclusions and clues) have no `name` in the form: they are read from
 * the form and saved by their own handlers, so a form submit never races with them.
 */
/**
 * "Who sees it": the whole group, or the player characters picked for a personal quest.
 * Lists every character a player owns, plus the ones already picked (also deleted ones, to take them off).
 */
function audienceContext(selected = []) {
  const chosen = new Set(selected ?? []);
  const playersOf = actor => game.users.filter(user => !user.isGM && actor.testUserPermission(user, "OWNER")).map(user => user.name);
  const actors = game.actors.filter(actor => actor.type === "character" && actor.hasPlayerOwner);
  for (const uuid of chosen) {
    const actor = fromUuidSync(uuid);
    if (actor && !actors.includes(actor)) actors.push(actor);
  }
  const characters = actors.sort((a, b) => a.name.localeCompare(b.name)).map(actor => {
    const players = playersOf(actor);
    return {
      uuid: actor.uuid,
      name: actor.name,
      img: actor.img,
      on: chosen.has(actor.uuid),
      tooltip: players.length ? F("MQL.Edit.PlayedBy", { names: players.join(", ") }) : L("MQL.Edit.NoPlayerYet"),
      warning: chosen.has(actor.uuid) && !players.length ? F("MQL.Edit.NoPlayer", { name: actor.name }) : ""
    };
  });
  for (const uuid of chosen) {
    if (fromUuidSync(uuid)) continue;
    characters.push({ uuid, name: L("MQL.Edit.DeletedCharacter"), img: "", on: true, tooltip: L("MQL.Edit.DeletedHint"), warning: "" });
  }
  return { group: chosen.size === 0, characters, warnings: characters.map(c => c.warning).filter(Boolean) };
}

export class QuestSheet extends JournalEntryPageHandlebarsSheet {
  static DEFAULT_OPTIONS = {
    classes: ["mql-sheet"],
    window: { icon: "fa-solid fa-list-check" },
    position: { width: 866, height: 886 }
  };

  static EDIT_PARTS = {
    header: super.EDIT_PARTS.header,
    // The cover and the tabs: stay put while the content scrolls, and are outside the .standard-form.
    tabs: { template: EDIT_TABS_TEMPLATE },
    content: {
      template: EDIT_TEMPLATE,
      // "scrollable" as a class: Foundry cuts off the content of page sheets otherwise
      classes: ["standard-form", "scrollable"],
      scrollable: [""]
    },
    // Not Foundry's "Save Changes": everything is saved as it changes, so the button is the way out.
    footer: { template: EDIT_FOOT_TEMPLATE }
  };

  /**
   * No `root: true`: with it Foundry would only take the template's children,
   * and the <article class="mql-quest"> the styles hang on would be lost.
   */
  static VIEW_PARTS = {
    content: { template: VIEW_TEMPLATE }
  };

  /**
   * Motherboard UI for the edit window only: in view mode the page sits inside the journal,
   * and the quest view brings its own .mql-ui.
   * @inheritDoc
   */
  _initializeApplicationOptions(options) {
    options = super._initializeApplicationOptions(options);
    if (options.mode !== "view") options.classes.push("mql-ui", "mb-gm", "mb-page-sheet");
    return options;
  }

  /** The edit window says "Quest: …" - nothing about the journal it is stored in. */
  get title() {
    return this.isView ? super.title : game.i18n.format("MQL.Edit.WindowTitle", { name: this.document.name });
  }

  /** Field that gets the focus after the next render (a freshly added row). */
  #focus = null;

  /** Objectives, clues and texts whose After picker is open: kept while the sheet re-renders. */
  #openAfter = new Set();

  /** The open tab of the edit window: kept while the sheet re-renders after each save. */
  #tab = EDIT_TABS[0].id;

  /** Can brief and conclusions be read and saved in this browser right now? */
  #secretsOpen = false;

  /** The countdowns the window was drawn with (what is in it, not where they stand). */
  #countdowns = "";

  /**
   * A countdown can tick at any time: then only its row changes, and what is being typed elsewhere stays.
   * @inheritDoc
   */
  _canRender(options) {
    const { renderContext, renderData } = options;
    if (this.rendered && !this.isView && renderContext === "updateJournalEntryPage" && renderData?.system) {
      const only = Object.keys(renderData).every(key => ["_id", "_stats", "system"].includes(key))
        && Object.keys(renderData.system).every(key => ["countdowns", "log"].includes(key));
      if (only && countdownNames(this.document) === this.#countdowns) {
        this.showCountdowns();
        return false;
      }
    }
    return super._canRender(options);
  }

  /** @inheritDoc */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const page = this.document;
    const fields = page.system.schema.fields;
    context.systemFields = fields;
    if (this.isView) {
      Object.assign(context, await questContext(page, {
        showTitle: page.title?.show !== false,
        headingLevel: page.title?.level ?? 1
      }));
      return context;
    }

    const source = page._source.system;
    context.giver = source.giver;
    context.hasGiver = Boolean(source.giver.uuid || source.giver.name || source.giver.img);
    context.audience = audienceContext(source.characters);
    context.statuses = statusKeys(source.status);
    context.secretOn = secretModeOn();

    // Encrypted without key: show no secret fields, so saving can't overwrite them with blanks.
    let secrets = null;
    try {
      secrets = await openSecrets(page);
      if (!(await secretsWritable(page))) context.briefLocked = L("MQL.Secret.LockedHere");
    } catch (err) {
      context.briefLocked = lockedText(err);
    }
    this.#secretsOpen = Boolean(secrets) && !context.briefLocked;
    context.secretsLocked = !this.#secretsOpen;
    context.briefFields = this.#secretsOpen
      ? BRIEF_FIELDS.map(key => ({ field: fields.brief.fields[key], value: secrets.brief[key] }))
      : [];
    context.obsidianField = this.#secretsOpen ? { field: fields.obsidian, value: secrets.obsidian } : null;

    const conclusions = this.#secretsOpen ? secrets.conclusions : source.conclusions;
    // Conclusions can be clues, too: of this quest and the others (conclusions.mjs)
    const choices = this.#secretsOpen ? await conclusionChoices(page, conclusions) : [];
    // After - what objectives, clues and texts can wait for: this quest first, the others by name (their
    // things are loaded when picked)
    context.waitQuests = [{ value: "", label: L("MQL.Edit.ThisQuest") }, ...this.#otherQuests()
      .map(other => ({ value: other.uuid, label: `${other.name} (${L(`MQL.Status.${other.system.status}`)})` }))];
    const waits = await waitChoices(page, "", conclusions);
    context.objectives = await this.#objectiveRows(source.objectives, waits, conclusions);
    context.clueGroups = await Promise.all(clueGroups(conclusions, source.clues).map(async group => {
      const taken = new Set(group.clues.filter(clue => clue.source).map(clue => `${clue.quest}|${clue.source}`)).add(`|${group.id}`);
      return {
        ...group,
        text: this.#secretsOpen ? group.text : "",
        eye: this.#secretsOpen && (group.revealed || Boolean(group.text?.trim())),
        countLabel: F("MQL.View.FoundCount", { found: group.found, total: group.total }),
        clues: await Promise.all(group.clues.map(async clue => ({
          ...clue,
          link: linkInfo(clue),
          from: clue.source ? await sourceOf(page, clue, conclusions) : null,
          ...(await this.#waitRow(clue, "clue", waits, conclusions))
        }))),
        choices: choices
          .map(({ label, options }) => ({
            label, options: options.map(o => ({ value: `${o.quest}|${o.id}`, label: o.label })).filter(o => !taken.has(o.value))
          }))
          .filter(choice => choice.options.length)
      };
    }));

    const rewards = source.rewards;
    context.rewards = {
      items: rewards.items.map(item => ({ ...item, img: item.img || "icons/svg/item-bag.svg" })),
      currency: currencies().map(c => ({ ...c, name: `system.rewards.currency.${c.key}`, value: rewards.currency[c.key] ?? 0 })),
      text: rewards.text,
      handedOut: rewards.handedOut,
      received: rewards.received
    };

    const session = currentSession();
    const followUps = this.#secretsOpen ? secrets.followUps : source.followUps;
    context.followUps = followUps.map(f => ({ ...f, text: this.#secretsOpen ? f.text : "", due: isDue(f, session) }));
    const sessionHint = session ? F("MQL.Edit.SessionNow", { n: session }) : L("MQL.Edit.SessionNotSet");
    context.followUpsHelp = `${L("MQL.Edit.FollowUpsHint")} ${sessionHint}`;

    context.countdowns = countdownFields(page);
    this.#countdowns = countdownNames(page);

    context.next = this.#nextRows(source.next);
    context.series = seriesField(page);

    // Prepared texts: under the description, as in the quest view (texts.mjs)
    const texts = this.#secretsOpen ? secrets.texts : source.texts;
    context.texts = await Promise.all(texts.map(async (text, index) => ({
      ...text,
      text: this.#secretsOpen ? text.text : "",
      label: F("MQL.Text.N", { n: index + 1 }),
      eye: this.#secretsOpen && Boolean(text.revealed || text.text?.trim()),
      ...(await this.#waitRow(text, "text", waits, conclusions))
    })));

    const found = context.clueGroups.reduce((sum, group) => sum + group.found, 0);
    const total = context.clueGroups.reduce((sum, group) => sum + group.total, 0);
    const due = context.followUps.filter(f => f.due && !f.done).length;
    const tabInfo = {
      objectives: { count: source.objectives.length || "" },
      clues: total ? { count: `${found}/${total}`, hint: F("MQL.View.FoundCount", { found, total }) } : {},
      gm: { hint: L("MQL.View.GMOnly"), badge: due || "", badgeHint: due ? F("MQL.View.Tabs.Due", { n: due }) : "" }
    };
    context.tabs = EDIT_TABS.map(tab => ({ ...tab, label: L(tab.label), active: tab.id === this.#tab, ...tabInfo[tab.id] }));
    context.tab = { [this.#tab]: true };
    return context;
  }

  /**
   * In secret mode the brief and the Obsidian note are never saved in plain text: they are merged
   * with the stored secret parts and encrypted before the update - only if they really changed.
   * @inheritDoc
   */
  async _processSubmitData(event, form, submitData, options) {
    const system = submitData.system;
    const page = this.document;
    if (system && ("brief" in system || "obsidian" in system) && (secretModeOn() || isEncrypted(page))) {
      const submitted = system.brief ?? {};
      const link = system.obsidian;
      delete system.brief;
      delete system.obsidian;
      if (this.#secretsOpen) {
        const parts = await openSecrets(page);
        const brief = pickBrief({ ...parts.brief, ...submitted });
        const obsidian = link ?? parts.obsidian;
        const changed = BRIEF_FIELDS.some(f => brief[f] !== parts.brief[f]) || (obsidian !== parts.obsidian);
        if (changed) Object.assign(system, await secretValues({ ...parts, brief, obsidian }));
      }
    }
    // The form's objectives, on top of what has opened by itself since it was drawn.
    const base = foundry.utils.deepClone(page._source.system.objectives);
    return inTurn(() => {
      const objectives = system?.objectives && Object.values(system.objectives);
      if (objectives) system.objectives = rebase(base, objectives, page._source.system.objectives);
      return super._processSubmitData(event, form, submitData, options);
    });
  }

  /**
   * Own listeners instead of `actions`: in view mode the sheet lives inside the journal,
   * not in a window of its own - this way the buttons work the same in both modes.
   * @inheritDoc
   */
  async _onRender(context, options) {
    await super._onRender(context, options);
    if (this.isView) activateQuestView(this.element, this.document);
    else this.#activateEdit();
  }

  /* -------------------------------------------- */
  /*  Edit mode                                   */
  /* -------------------------------------------- */

  #activateEdit() {
    const el = this.element;
    const page = this.document;
    const on = (action, fn) => {
      for (const button of el.querySelectorAll(`[data-mql-action='${action}']`)) {
        button.addEventListener("click", event => {
          event.preventDefault();
          fn(button);
        });
      }
    };
    // Tabs: switched in place, no render.
    for (const button of el.querySelectorAll("[data-mql-tab]")) {
      button.addEventListener("click", event => {
        event.preventDefault();
        this.#tab = button.dataset.mqlTab;
        switchTab(el, this.#tab);
        el.querySelector(".mql-edit")?.scrollTo({ top: 0 });
        this.#fitFields();
      });
    }

    const rowId = button => button.closest("[data-id]")?.dataset.id;
    const conclusionId = button => button.closest(".mql-conclusion-edit")?.dataset.id;

    on("add-objective", () => {
      const id = foundry.utils.randomID();
      this.#focus = `.mql-objective-row[data-id='${id}'] [data-field='text']`;
      this.#saveObjectives(addObjective(this.#readObjectives(), id));
    });
    on("delete-objective", async button => {
      const id = rowId(button);
      const how = await beforeDeleting(page, "objective", [waitRef("objective", id)]);
      if (how) this.#saveObjectives(removeObjective(this.#readObjectives(), id), how);
    });
    on("move-up", button => this.#saveObjectives(moveObjective(this.#readObjectives(), rowId(button), -1)));
    on("move-down", button => this.#saveObjectives(moveObjective(this.#readObjectives(), rowId(button), 1)));
    // After: open the picker in place; a pick saves right away.
    on("after-picker", button => {
      const id = rowId(button);
      const open = !this.#openAfter.has(id);
      if (open) this.#openAfter.add(id);
      else this.#openAfter.delete(id);
      button.setAttribute("aria-expanded", String(open));
      const picker = button.closest("[data-id]")?.querySelector(".mql-after-picker");
      if (picker) picker.hidden = !open;
    });
    this.#activateWaits(el.querySelector("[data-mql-list='objectives']"), () => this.#readObjectives(), list => this.#saveObjectives(list));
    on("toggle-sub", button => this.#saveObjectives(toggleSub(this.#readObjectives(), rowId(button))));
    on("clear-giver", () => page.update({ "system.giver": { uuid: null, name: "", img: null } }));
    on("pick-portrait", () => new foundry.applications.apps.FilePicker.implementation({
      type: "image",
      current: page._source.system.giver.img ?? "",
      callback: img => page.update({ "system.giver.img": img })
    }).browse());
    on("toggle-urgent", () => inTurn(() => page.update({ "system.urgent": !page.system.urgent })));
    on("toggle-optional", () => inTurn(() => page.update({ "system.optional": !page.system.optional })));
    on("set-status", button => setStatus(page, button.dataset.status));
    on("save-close", async () => {
      await this.submit();
      await this.close();
    });
    on("open-secret", () => openSecretConfig());
    this.#activateFields();

    // Who sees it: saved right away, like the lists (no name attributes).
    on("audience-group", () => page.update({ "system.characters": [] }));
    on("audience-character", button => {
      const uuid = button.dataset.uuid;
      const list = page._source.system.characters ?? [];
      page.update({ "system.characters": list.includes(uuid) ? list.filter(u => u !== uuid) : [...list, uuid] });
    });
    on("paste-profile", () => this.#pasteProfile());

    // Clues: saved by their own handlers, never by the form.
    on("add-conclusion", () => {
      const id = foundry.utils.randomID();
      this.#focus = `.mql-conclusion-edit[data-id='${id}'] .mql-conclusion-head textarea`;
      this.#saveClues({ conclusions: [...this.#readConclusions(), blankConclusion(id)] });
    });
    on("delete-conclusion", async button => {
      const id = conclusionId(button);
      const clues = this.#readClues().filter(clue => clue.conclusion === id).map(clue => waitRef("clue", clue.id));
      const how = await beforeDeleting(page, "conclusion", [waitRef("conclusion", id), ...clues]);
      if (how) this.#saveClues(removeConclusion({ conclusions: this.#readConclusions(), clues: this.#readClues() }, id), how);
    });
    on("add-clue", button => {
      const id = foundry.utils.randomID();
      this.#focus = `.mql-clue-row[data-id='${id}'] [data-field='text']`;
      this.#saveClues({ clues: [...this.#readClues(), blankClue(id, conclusionId(button))] });
    });
    on("delete-clue", async button => {
      const id = rowId(button);
      const how = await beforeDeleting(page, "clue", [waitRef("clue", id)]);
      if (how) this.#saveClues({ clues: removeById(this.#readClues(), id) }, how);
    });
    this.#activateWaits(el.querySelector("[data-mql-list='clues']"), () => this.#readClues(), clues => this.#saveClues({ clues }));
    on("clear-link", button => this.#saveClues({ clues: patchById(this.#readClues(), rowId(button), { uuid: "", name: "", held: false }) }));

    // The eye: the group has figured this conclusion out, or not.
    on("reveal-conclusion", button => {
      const conclusions = this.#readConclusions();
      const conclusion = conclusions.find(c => c.id === conclusionId(button));
      if (conclusion) this.#saveClues({ conclusions: patchById(conclusions, conclusion.id, { revealed: !conclusion.revealed }) });
    });
    // A conclusion as a clue: picking one adds it.
    for (const select of el.querySelectorAll("select[data-mql-conclusion-clue]")) {
      select.addEventListener("change", event => {
        event.stopPropagation(); // not a form submit
        const [quest, source] = select.value.split("|");
        if (!source) return;
        this.#saveClues({ clues: [...this.#readClues(), { ...blankClue(foundry.utils.randomID(), conclusionId(select)), quest, source }] });
      });
    }

    const clueSet = el.querySelector("[data-mql-list='clues']");
    clueSet?.addEventListener("change", event => {
      event.stopPropagation(); // not a form submit
      this.#saveClues();
    });
    // Drop on a clue: link it. Drop on a conclusion: a new clue with that link.
    for (const zone of el.querySelectorAll(".mql-clue-row:not([data-source]), .mql-conclusion-edit")) this.#dropZone(zone, event => this.#onDropClue(event, zone));

    // Reward items: own handlers too. Currency and text are normal form fields.
    on("delete-reward", button => this.#saveRewardItems(removeById(this.#readRewardItems(), rowId(button))));
    // The eye: players see this item before the hand-out, or not.
    on("reveal-reward", button => {
      const items = this.#readRewardItems();
      const item = items.find(i => i.id === rowId(button));
      if (item) this.#saveRewardItems(patchById(items, item.id, { revealed: !item.revealed }));
    });
    on("reset-hand-out", () => resetHandOut(page));
    const rewardList = el.querySelector("[data-mql-list='reward-items']");
    if (rewardList) {
      rewardList.addEventListener("change", event => {
        event.stopPropagation(); // not a form submit
        this.#saveRewardItems(this.#readRewardItems());
      });
      this.#dropZone(rewardList, event => this.#onDropReward(event));
    }

    // Prepared texts: own handlers (they are secret until they are revealed).
    on("add-text", () => {
      const id = foundry.utils.randomID();
      this.#focus = `.mql-text-row[data-id='${id}'] textarea`;
      this.#saveSecretList("texts", [...this.#readTexts(), blankText(id)]);
    });
    on("delete-text", button => this.#saveSecretList("texts", removeById(this.#readTexts(), rowId(button))));
    on("text-up", button => this.#saveSecretList("texts", moveById(this.#readTexts(), rowId(button), -1)));
    on("text-down", button => this.#saveSecretList("texts", moveById(this.#readTexts(), rowId(button), 1)));
    // The eye: opened before its time, nothing closes it by itself (waiting-logic.mjs).
    on("reveal-text", button => {
      const texts = this.#readTexts();
      const text = texts.find(t => t.id === rowId(button));
      if (text) this.#saveSecretList("texts", patchById(texts, text.id, { revealed: !text.revealed, auto: false }));
    });
    const textSet = el.querySelector("[data-mql-list='texts']");
    this.#activateWaits(textSet, () => this.#readTexts(), texts => this.#saveSecretList("texts", texts));
    textSet?.addEventListener("change", event => {
      event.stopPropagation(); // not a form submit
      this.#saveSecretList("texts", this.#readTexts());
    });

    this.#activateCountdowns(on, rowId);

    // Next quests: own handlers too - a pick saves right away.
    on("add-next", () => this.#saveNext([...this.#readNext(), blankNext(foundry.utils.randomID())]));
    on("delete-next", button => this.#saveNext(removeById(this.#readNext(), rowId(button))));
    el.querySelector("[data-mql-list='next']")?.addEventListener("change", event => {
      event.stopPropagation(); // not a form submit
      if (event.target.matches("[data-field='series']")) renameSeries(page, event.target.value);
      else this.#saveNext(this.#readNext());
    });

    // Follow-ups: own handlers as well (their texts are secret).
    on("add-follow-up", () => {
      const id = foundry.utils.randomID();
      const session = currentSession();
      this.#focus = `.mql-follow-up-row[data-id='${id}'] [data-field='text']`;
      this.#saveSecretList("followUps", [...this.#readFollowUps(), blankFollowUp(id, session ? session + 1 : null)]);
    });
    on("delete-follow-up", button => this.#saveSecretList("followUps", removeById(this.#readFollowUps(), rowId(button))));
    el.querySelector("[data-mql-list='follow-ups']")?.addEventListener("change", event => {
      event.stopPropagation(); // not a form submit
      this.#saveSecretList("followUps", this.#readFollowUps());
    });

    const giver = el.querySelector("[data-mql-drop='giver']");
    if (giver) this.#dropZone(giver, event => this.#onDropGiver(event));

    if (this.#focus) {
      el.querySelector(this.#focus)?.focus();
      this.#focus = null;
    }
  }

  /** Countdowns: each change goes to Daggerheart's countdown if it is in the bar (countdowns.mjs). */
  #activateCountdowns(on, rowId) {
    const page = this.document;
    on("add-countdown", () => {
      const id = foundry.utils.randomID();
      this.#focus = `.mql-countdown-row[data-id='${id}'] [data-field='name']`;
      addCountdown(page, id);
    });
    on("reveal-countdown", button => toggleCountdown(page, rowId(button)));
    on("return-countdown", button => returnCountdown(page, rowId(button)));
    on("delete-countdown", async button => {
      const id = rowId(button);
      const row = page._source.system.countdowns.find(entry => entry.id === id);
      const ended = row.ended ? [{ kind: "ended", label: L(`MQL.Status.${page._source.system.status}`), quest: "" }] : [];
      const how = await beforeDeleting(page, row.own ? "countdown" : "linked", [waitRef("countdown", id)], ended);
      if (how) removeCountdown(page, id, how);
    });
    this.element.querySelector("[data-mql-list='countdowns']")?.addEventListener("change", async event => {
      event.stopPropagation(); // not a form submit
      const field = event.target;
      if (field.matches("[data-mql-countdown-link]")) return void (field.value && linkCountdown(page, field.value));
      const id = rowId(field);
      const what = field.dataset.field;
      if (what === "end") return void setCountdownEnd(page, id, field.value);
      const value = field.type === "number" ? Number.parseInt(field.value, 10) : field.value.trim();
      if (!field.matches("select")) field.defaultValue = field.value; // done typing: from here on it shows what is stored
      if (value !== "" && !Number.isNaN(value)) await editCountdown(page, id, { [what]: value });
      this.showCountdowns(); // also when nothing has changed: empty, or more than its start
    });
  }

  /** Bring the countdowns up to date in place - all but the field that is being typed in. */
  showCountdowns() {
    const section = this.element?.querySelector("[data-mql-list='countdowns']");
    if (!section) return;
    const { rows, choices } = countdownFields(this.document);
    for (const row of rows) {
      const li = section.querySelector(`[data-id='${row.id}']`);
      if (!li) continue;
      li.classList.toggle("is-out", row.out);
      li.classList.toggle("mql-unrevealed", !row.revealed);
      for (const field of li.querySelectorAll("[data-field]")) {
        const value = String(row[field.dataset.field]);
        const typing = field === document.activeElement && !field.matches("select") && field.value !== field.defaultValue;
        if (!typing) field.value = value;
        if (!field.matches("select")) field.defaultValue = value;
        if (field.dataset.field !== "end") field.disabled = row.fixed;
      }
      const eye = li.querySelector("[data-mql-action='reveal-countdown']");
      if (eye) {
        eye.setAttribute("aria-pressed", String(row.revealed));
        eye.dataset.tooltip = row.eyeLabel;
        eye.setAttribute("aria-label", row.eyeLabel);
        eye.querySelector("i").className = `fa-solid ${row.revealed ? "fa-eye" : "fa-eye-slash"}`;
      }
      for (const note of li.querySelectorAll("[data-note]")) note.hidden = !row[note.dataset.note];
    }
    const link = section.querySelector("[data-mql-countdown-link]");
    link.replaceChildren(link.options[0], ...choices.map(({ value, label }) => new Option(label, value)));
    link.value = "";
    link.hidden = !choices.length;
  }

  /**
   * Fields as high as their text. Lines (.is-line) stay one paragraph: Enter saves them, and in the last
   * line of a list it also adds the next one.
   */
  #activateFields() {
    for (const field of this.element.querySelectorAll("textarea.is-line")) {
      field.addEventListener("input", () => {
        if (!field.value.includes("\n")) return; // pasted
        const at = field.selectionEnd;
        field.value = field.value.replace(/[\r\n]/g, " ");
        field.setSelectionRange(at, at);
      });
      field.addEventListener("keydown", event => {
        if (event.key !== "Enter" || event.isComposing) return;
        event.preventDefault();
        const row = field.closest("li[data-id]");
        const add = field.dataset.mqlEnter && field.value.trim() && !row?.nextElementSibling
          ? row?.parentElement.parentElement.querySelector(`[data-mql-action='${field.dataset.mqlEnter}']`) : null;
        field.blur();
        add?.click();
      });
    }
    if (FITS_BY_ITSELF) return;
    for (const field of this.element.querySelectorAll("textarea")) field.addEventListener("input", () => this.#fitFields([field]));
    this.#fitFields();
  }

  /** For browsers that can't do it in CSS yet (field-sizing). A hidden tab has no height: again when it opens. */
  #fitFields(fields = this.element.querySelectorAll("textarea")) {
    if (FITS_BY_ITSELF) return;
    for (const field of fields) {
      field.style.height = "auto";
      if (field.scrollHeight) field.style.height = `${field.scrollHeight + field.offsetHeight - field.clientHeight}px`;
    }
  }

  /** Highlight while dragging over, call `onDrop` on drop. */
  #dropZone(zone, onDrop) {
    zone.addEventListener("dragover", event => {
      event.preventDefault();
      event.stopPropagation();
      zone.classList.add("mql-drag-over");
    });
    zone.addEventListener("dragleave", event => {
      event.stopPropagation();
      zone.classList.remove("mql-drag-over");
    });
    zone.addEventListener("drop", event => {
      event.preventDefault();
      event.stopPropagation();
      zone.classList.remove("mql-drag-over");
      onDrop(event);
    });
  }

  /**
   * Objectives as they stand in the form right now - including text that was typed
   * but not saved yet (the click on a button comes before the pending save).
   */
  #readObjectives() {
    return [...this.element.querySelectorAll(".mql-objective-row")].map(row => {
      const value = field => row.querySelector(`[data-field='${field}']`);
      // A tick box, or a hidden field (sub; done of a main objective done by its sub-objectives)
      const flag = field => {
        const input = value(field);
        return input?.type === "checkbox" ? input.checked : input?.value === "true";
      };
      return {
        id: row.dataset.id,
        text: value("text")?.value ?? "",
        revealed: flag("revealed"),
        done: flag("done"),
        optional: flag("optional"),
        sub: flag("sub"),
        after: [...row.querySelectorAll("input[data-field='after']")].map(input => input.value)
      };
    });
  }

  #readConclusions() {
    return [...this.element.querySelectorAll(".mql-conclusion-edit")].map(box => ({
      id: box.dataset.id,
      text: box.querySelector(".mql-conclusion-head [data-field='text']")?.value ?? "",
      revealed: box.dataset.revealed === "true"
    }));
  }

  #readClues() {
    const stored = this.document._source.system.clues ?? [];
    return [...this.element.querySelectorAll(".mql-clue-row")].map(row => {
      const id = row.dataset.id;
      const kept = stored.find(clue => clue.id === id);
      // A clue that is a conclusion has nothing to type or tick: it follows that conclusion.
      if (kept && row.dataset.source) return { ...kept };
      return {
        ...blankClue(id, row.closest(".mql-conclusion-edit")?.dataset.id ?? ""),
        text: row.querySelector("[data-field='text']")?.value ?? "",
        uuid: row.dataset.uuid ?? "",
        name: row.dataset.name ?? "",
        found: Boolean(row.querySelector("input[data-field='found']")?.checked),
        after: [...(kept?.after ?? [])],
        auto: Boolean(kept?.auto),
        held: Boolean(kept?.held && kept.uuid === row.dataset.uuid) // only for this link (clues.mjs)
      };
    });
  }

  /**
   * Save conclusions and clues (missing ones are read from the form). Conclusion texts are
   * secret: they only change when they can be saved the right way, and only if they changed.
   * @param {object} [options]   for the update (mqlKeep: waiting.mjs)
   */
  async #saveClues({ conclusions, clues } = {}, options = {}) {
    const page = this.document;
    conclusions ??= this.#readConclusions();
    clues ??= this.#readClues();
    const base = foundry.utils.deepClone(page._source.system.clues);
    const known = withoutTexts(page._source.system.conclusions);
    try {
      await inTurn(async () => {
        const system = { clues: rebase(base, clues, page._source.system.clues) };
        if (this.#secretsOpen) {
          const parts = await openSecrets(page);
          const merged = rebase(known, conclusions, parts.conclusions);
          if (!sameTexts(parts.conclusions, merged)) Object.assign(system, await secretValues({ ...parts, conclusions: merged }));
        }
        await page.update({ system }, options);
      });
    } catch (err) {
      ui.notifications.error(err.message);
    }
  }

  /** A document dropped on a clue (links it) or on a conclusion (new clue with that link). */
  async #onDropClue(event, zone) {
    const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);
    const link = await linkFromDrop(data);
    if (!link) {
      ui.notifications.warn("MQL.Edit.ClueDropOnly", { localize: true });
      return;
    }
    const patch = { uuid: link.uuid, name: link.name };
    // Players may see it already: then it is found already.
    if (openToPlayers(link.doc)) patch.found = true;
    const clues = this.#readClues();
    if (zone.classList.contains("mql-clue-row")) return this.#saveClues({ clues: patchById(clues, zone.dataset.id, patch) });
    const clue = { ...blankClue(foundry.utils.randomID(), zone.dataset.id), ...patch };
    this.#focus = `.mql-clue-row[data-id='${clue.id}'] [data-field='text']`;
    return this.#saveClues({ clues: [...clues, clue] });
  }

  /**
   * Next-quest rows: each with the quests to pick from (all others, by name; their status shown,
   * hidden ones first - those are the ones that wait) and the ways this one may end.
   */
  #nextRows(next = []) {
    const quests = this.#otherQuests().sort((a, b) => (b.system.status === "hidden") - (a.system.status === "hidden"));
    return next.map(row => {
      const options = quests.map(page => ({
        value: page.uuid,
        label: `${page.name} (${L(`MQL.Status.${page.system.status}`)})`,
        selected: page.uuid === row.quest
      }));
      // A quest that is gone: still shown, so the row doesn't quietly point elsewhere.
      if (row.quest && !options.some(option => option.selected)) options.unshift({ value: row.quest, label: L("MQL.Edit.NextGone"), selected: true });
      return {
        ...row,
        options,
        whens: NEXT_WHEN.map(when => ({ value: when, label: L(`MQL.Edit.NextWhen.${when}`), selected: when === row.when }))
      };
    });
  }

  /** All quests but this one, by name. */
  #otherQuests() {
    const own = this.document.uuid;
    return allQuests()
      .filter(page => page.uuid !== own)
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true }));
  }

  #readNext() {
    return [...this.element.querySelectorAll(".mql-next-row")].map(row => ({
      id: row.dataset.id,
      quest: row.querySelector("select[data-field='quest']")?.value ?? "",
      when: row.querySelector("select[data-field='when']")?.value ?? "completed"
    }));
  }

  #saveNext(list) {
    return inTurn(() => this.document.update({ "system.next": list }));
  }

  #readFollowUps() {
    return [...this.element.querySelectorAll(".mql-follow-up-row")].map(row => {
      const session = Number.parseInt(row.querySelector("input[data-field='session']")?.value, 10);
      return {
        id: row.dataset.id,
        text: row.querySelector("[data-field='text']")?.value ?? "",
        session: session > 0 ? session : null,
        done: Boolean(row.querySelector("input[data-field='done']")?.checked)
      };
    });
  }

  #readTexts() {
    const stored = this.document._source.system.texts ?? [];
    return [...this.element.querySelectorAll(".mql-text-row")].map(row => {
      const kept = stored.find(text => text.id === row.dataset.id);
      return {
        ...blankText(row.dataset.id),
        text: row.querySelector("textarea[data-field='text']")?.value ?? "",
        revealed: row.dataset.revealed === "true",
        after: [...(kept?.after ?? [])],
        auto: Boolean(kept?.auto)
      };
    });
  }

  /**
   * Save the follow-ups or the prepared texts. If only the rest of them changed (a session number, a tick,
   * what a text waits for), the texts stay where they are (nothing to encrypt); new or changed ones - and
   * ones that open or close - are saved the secret way.
   * @param {"followUps"|"texts"} name
   */
  async #saveSecretList(name, list) {
    const page = this.document;
    const base = withoutTexts(page._source.system[name]);
    try {
      await inTurn(async () => {
        const saved = page._source.system[name] ?? [];
        const stored = new Map(saved.map(entry => [entry.id, entry.text]));
        const merged = rebase(base, list, saved);
        let system = { [name]: merged.map(entry => ({ ...entry, text: stored.get(entry.id) ?? "" })) };
        if (this.#secretsOpen) {
          const parts = await openSecrets(page);
          if (!sameTexts(parts[name], merged)) system = await secretValues({ ...parts, [name]: merged });
        }
        await page.update({ system });
      });
    } catch (err) {
      ui.notifications.error(err.message);
    }
  }

  #readRewardItems() {
    return [...this.element.querySelectorAll(".mql-reward-row")].map(row => ({
      id: row.dataset.id,
      uuid: row.dataset.uuid ?? "",
      name: row.dataset.name ?? "",
      img: row.dataset.img ?? "",
      revealed: row.dataset.revealed === "true",
      quantity: Math.max(1, Number.parseInt(row.querySelector("input[data-field='quantity']")?.value, 10) || 1)
    }));
  }

  #saveRewardItems(items) {
    return this.document.update({ "system.rewards.items": items });
  }

  /** An item dropped on the rewards: a new line, or one more of it. */
  async #onDropReward(event) {
    const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);
    const item = data?.type === "Item" && data.uuid ? await fromUuid(data.uuid) : null;
    if (!item) {
      ui.notifications.warn("MQL.Edit.RewardDropOnly", { localize: true });
      return;
    }
    const entry = { id: foundry.utils.randomID(), uuid: item.uuid, name: item.name, img: item.img };
    return this.#saveRewardItems(addRewardItem(this.#readRewardItems(), entry));
  }

  /**
   * "Paste quest profile": Markdown from the notes → GM brief fields (and the quest name
   * from the heading). Fields found replace what is there, the others stay.
   */
  async #pasteProfile() {
    const page = this.document;
    try {
      const { brief } = await openSecrets(page);
      const fields = [
        { id: "name", label: L("MQL.Paste.Name") },
        ...BRIEF_FIELDS.map(id => ({ id, label: L(`MQL.Quest.FIELDS.brief.${id}.label`) }))
      ];
      const parsed = await foundry.applications.api.DialogV2.wait({
        window: { title: L("MQL.Paste.Title"), icon: "fa-solid fa-paste" },
        position: { width: 640 },
        classes: ["mql-paste-dialog", ...DIALOG_CLASSES],
        content: await foundry.applications.handlebars.renderTemplate(PASTE_TEMPLATE, { fields }),
        buttons: [
          { action: "ok", label: pasteLabel(0), icon: "fa-solid fa-paste", default: true, callback: (event, button) => parseQuestProfile(button.form.elements.profile.value) },
          cancelButton()
        ],
        render: (event, dialog) => showPasted(dialog.element, { ...brief, name: page.name === L("MQL.Log.NewQuestName") ? "" : page.name }),
        rejectClose: false
      });
      if (!parsed?.count) return;

      const parts = await openSecrets(page);
      parts.brief = { ...parts.brief, ...parsed.brief };
      const update = { system: await secretValues(parts) };
      if (parsed.name) update.name = parsed.name;
      await page.update(update);
      notice({ title: page.name, lines: [{ icon: "fa-solid fa-paste", text: F("MQL.Paste.Done", { n: parsed.count + (parsed.name ? 1 : 0) }) }] });
    } catch (err) {
      ui.notifications.error(err.message);
    }
  }

  /**
   * Objective rows for the edit window, each with what it waits for. Links to objectives that stand below
   * it right now rest: not shown, but kept until it is moved back. Links to things that are gone go on save.
   * @param {object[]} objectives
   * @param {object[]} choices      what there is to wait for in this quest (waitChoices)
   * @param {object[]} conclusions  this quest's, opened already
   */
  #objectiveRows(objectives = [], choices = [], conclusions = []) {
    return Promise.all(objectives.map(async (objective, index) => {
      // In this quest: only objectives above it, so a chain can't go round. And not how the quest ends:
      // too late for one of its own objectives.
      const above = new Set(objectives.slice(0, index).map(o => o.id));
      const own = choices.map(({ label, options }) => ({ label, options: options.filter(({ value }) => {
        const { kind, id } = parseWait(value);
        return kind === "objective" ? above.has(id) : kind !== "quest";
      }) }));
      const row = await this.#waitRow({ ...objective, after: countingAfter(objectives, index) }, "objective", own, conclusions);
      return {
        ...objective,
        ...row,
        afterRefs: [...row.waits.map(wait => wait.ref), ...restingAfter(objectives, index)],
        auto: doneBySubs(objectives, index),
        canIndent: index > 0,
        subLabel: L(objective.sub ? "MQL.Edit.Outdent" : "MQL.Edit.Indent")
      };
    }));
  }

  /**
   * What the template needs for an entry that can wait (waitToggle and waitPicker in quest-edit.hbs).
   * @param {{id: string, after?: string[]}} entry
   * @param {string} kind          what the entry is itself - it can't wait for itself
   * @param {object[]} choices     what there is to wait for in this quest (waitChoices)
   * @param {object[]} conclusions this quest's, opened already
   */
  async #waitRow(entry, kind, choices, conclusions) {
    const waits = await waitLabels(this.document, entry.after, conclusions);
    const taken = new Set((entry.after ?? []).map(parseWait).filter(Boolean).map(wait => waitRef(wait.kind, wait.id, wait.quest))).add(waitRef(kind, entry.id));
    return {
      waits: waits.map(wait => ({ ...wait, hint: F(wait.met ? "MQL.Wait.RemoveMet" : "MQL.Wait.Remove", { label: wait.label }) })),
      waitsTooltip: waits.length ? F(`MQL.Wait.By.${kind}`, { list: waits.map(wait => wait.label).join(", ") }) : L(`MQL.Wait.None.${kind}`),
      waitChoices: choices.map(({ label, options }) => ({ label, options: options.filter(o => !taken.has(o.value)) })).filter(group => group.options.length),
      afterOpen: this.#openAfter.has(entry.id)
    };
  }

  /**
   * The pickers for what an entry waits for, in one list of the form: first the quest, then what has
   * to happen in it. A pick saves right away.
   * @param {HTMLElement} list
   * @param {() => object[]} read             the entries as they stand in the form
   * @param {(entries: object[]) => any} save
   */
  #activateWaits(list, read, save) {
    for (const picker of list?.querySelectorAll("[data-mql-waits]") ?? []) {
      const id = picker.closest("[data-id]").dataset.id;
      const quest = picker.querySelector("[data-field='wait-quest']");
      const what = picker.querySelector("[data-field='wait-for']");
      const [first, ...own] = what.children;
      picker.addEventListener("change", async event => {
        event.stopPropagation(); // not a form submit, and not a change to the list
        if (event.target === what) {
          if (what.value) save(addWait(read(), id, what.value));
          return;
        }
        const uuid = quest.value;
        const groups = uuid ? await waitChoices(this.document, uuid) : null;
        if (quest.value !== uuid) return; // picked another one in the meantime
        what.replaceChildren(first, ...(groups ? groups.map(({ label, options }) => {
          const group = document.createElement("optgroup");
          group.label = label;
          group.append(...options.map(o => new Option(o.label, o.value)));
          return group;
        }) : own));
        what.value = "";
      });
      for (const button of picker.querySelectorAll("[data-mql-action='remove-wait']")) {
        button.addEventListener("click", event => {
          event.preventDefault();
          save(removeWait(read(), id, button.dataset.ref));
        });
      }
    }
  }

  /** @param {object} [options]   for the update (mqlKeep: waiting.mjs) */
  #saveObjectives(objectives, options = {}) {
    const page = this.document;
    const base = foundry.utils.deepClone(page._source.system.objectives);
    return inTurn(() => page.update({ "system.objectives": rebase(base, objectives, page._source.system.objectives) }, options));
  }

  /** An actor dropped on the portrait becomes the quest giver. */
  async #onDropGiver(event) {
    const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);
    if (data?.type !== "Actor" || !data.uuid) {
      ui.notifications.warn("MQL.Edit.DropActorOnly", { localize: true });
      return;
    }
    const actor = await fromUuid(data.uuid);
    if (!actor) return;
    await this.document.update({ "system.giver": { uuid: actor.uuid, name: actor.name, img: actor.img } });
  }
}
