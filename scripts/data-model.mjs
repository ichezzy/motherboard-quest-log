import { STATUSES, BRIEF_FIELDS, CURRENCY_KEYS } from "./constants.mjs";
import { migrateChained } from "./logic.mjs";

const {
  HTMLField, StringField, BooleanField, NumberField, ArrayField, SchemaField, ObjectField, DocumentUUIDField, FilePathField
} = foundry.data.fields;

const idField = () => new StringField({ required: true, blank: false, initial: () => foundry.utils.randomID() });
const textField = () => new StringField({ required: true, blank: true, initial: "" });

/**
 * Data of a journal page of type "Quest".
 * The quest title is the normal page name (`page.name`).
 */
export class QuestData extends foundry.abstract.TypeDataModel {
  static LOCALIZATION_PREFIXES = ["MQL.Quest"];

  /** @inheritDoc */
  static migrateData(source) {
    // The chain tick of 0.12's first test build became the After field.
    if (Array.isArray(source.objectives)) source.objectives = migrateChained(source.objectives);
    return super.migrateData(source);
  }

  static defineSchema() {
    return {
      // "hidden" = players don't see the quest at all. Page ownership follows the status (see visibility.mjs).
      status: new StringField({
        required: true,
        blank: false,
        initial: "hidden",
        choices: Object.fromEntries(STATUSES.map(s => [s, `MQL.Status.${s}`]))
      }),

      // At most one quest is urgent (see visibility.mjs). Players see it; cleared when the quest closes.
      urgent: new BooleanField({ initial: false }),

      // Quest Guide: "Optional doesn't mean worse." The group may leave it; players see the mark.
      optional: new BooleanField({ initial: false }),

      // A personal quest: only the players of these characters see it (actor UUIDs). Empty = the whole group.
      // The page's ownership follows (visibility.mjs).
      characters: new ArrayField(new StringField({ required: true, blank: false })),

      // Name and portrait are stored on the quest, so players see them without access to the actor.
      giver: new SchemaField({
        uuid: new DocumentUUIDField(),
        name: new StringField({ required: true, blank: true, initial: "" }),
        img: new FilePathField({ categories: ["IMAGE"], base64: false, required: false, nullable: true, initial: null })
      }),

      // Plain text; @UUID[…]{…} links are enriched when shown.
      location: new StringField({ required: true, blank: true, initial: "" }),

      // What the group knows. Sanitized by the server (htmlFields in module.json).
      description: new HTMLField({ required: true, blank: true, initial: "" }),

      // Written in advance, each joins the description once it is revealed: by the GM (the eye), or by itself
      // when what it waits for has happened (texts.mjs; `after` and `auto` as for clues). Plain text with line
      // breaks and @UUID links. In secret mode the text is empty here until then, and lives in `secret`.
      texts: new ArrayField(new SchemaField({
        id: idField(),
        text: textField(),
        revealed: new BooleanField({ initial: false }),
        after: new ArrayField(new StringField({ required: true, blank: false })),
        auto: new BooleanField({ initial: false })
      })),

      objectives: new ArrayField(new SchemaField({
        id: new StringField({ required: true, blank: false, initial: () => foundry.utils.randomID() }),
        text: new StringField({ required: true, blank: true, initial: "" }),
        revealed: new BooleanField({ initial: false }),
        done: new BooleanField({ initial: false }),
        optional: new BooleanField({ initial: false }),
        // A sub-objective: belongs to the nearest objective above that is none (logic.mjs, mainIndex)
        sub: new BooleanField({ initial: false }),
        // Waits for these things to happen, here (objectives: only ones above it) or in other quests:
        // revealed by itself then, hidden and unticked when one is taken back (waiting.mjs)
        after: new ArrayField(new StringField({ required: true, blank: false })),
        // Open because of those things, so it goes back with them
        auto: new BooleanField({ initial: false })
      })),

      // Daggerheart's countdowns that belong to this quest (countdown-logic.mjs): a copy of each, with the same id,
      // that follows it. Its own ones are in Daggerheart's bar only while the quest is active.
      countdowns: new ArrayField(new SchemaField({
        id: idField(),
        own: new BooleanField({ initial: true }),
        name: textField(),
        current: new NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 1 }),
        start: new NumberField({ required: true, nullable: false, integer: true, min: 1, initial: 1 }),
        // What makes it tick: "custom" (by hand) or one of Daggerheart's own (actionRoll, fear …)
        tick: new StringField({ required: true, blank: false, initial: "custom" }),
        // The eye: players see it, here and in Daggerheart
        revealed: new BooleanField({ initial: false }),
        // What the quest does when it runs out: nothing, "failed" or "completed" - and whether this one has ended it
        end: textField(),
        ended: new BooleanField({ initial: false }),
        // How often it has run out
        ran: new NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 0 }),
        // The rest of Daggerheart's data (kind, picture, looping), for when it goes back into the bar
        data: new ObjectField()
      })),

      // What the group decided in the end. Plain text; players see it once it is filled in.
      outcome: new StringField({ required: true, blank: true, initial: "" }),

      // Three Clue Rule: what the group should figure out. GM only until it has: then the GM opens the
      // eye (`revealed`) and players see it (conclusions.mjs). In secret mode the text is empty here
      // and lives in `secret` - except for revealed ones.
      conclusions: new ArrayField(new SchemaField({
        id: idField(),
        text: textField(),
        revealed: new BooleanField({ initial: false })
      })),

      // The clues that lead to a conclusion. Players only see found ones, and which belong together
      // only once the conclusion is revealed.
      // A linked journal page or Data Carrier counts as found once a player may see it (clues.mjs).
      clues: new ArrayField(new SchemaField({
        id: idField(),
        conclusion: textField(),
        text: textField(),
        uuid: textField(),
        name: textField(),
        found: new BooleanField({ initial: false }),
        // The clue is a conclusion itself: its id, and its quest if that is another one ("" = this one).
        // Found and text follow it (conclusions.mjs).
        source: textField(),
        quest: textField(),
        // Waits for these things to happen, here or in other quests: found by itself then (waiting.mjs) …
        after: new ArrayField(new StringField({ required: true, blank: false })),
        // … and marked, so it is taken back by itself, too. Not for clues the GM ticked before their time.
        auto: new BooleanField({ initial: false }),
        // Taken back, though players can still see what it links to: the link doesn't find it again (clues.mjs).
        held: new BooleanField({ initial: false })
      })),

      // What the group gets. GM only until it is handed out (rewards.mjs); then players see `received`.
      rewards: new SchemaField({
        items: new ArrayField(new SchemaField({
          id: idField(),
          uuid: textField(),
          name: textField(),
          img: textField(),
          quantity: new NumberField({ required: true, nullable: false, integer: true, min: 1, initial: 1 }),
          // Players see this item before the hand-out (everything else only once it is handed out).
          revealed: new BooleanField({ initial: false })
        })),
        // Daggerheart's four currency slots (Ferrond: Bits, Bytes, Chunks).
        currency: new SchemaField(Object.fromEntries(CURRENCY_KEYS.map(key =>
          [key, new NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 0 })]))),
        // Contacts, favours, reputation - plain text.
        text: textField(),
        handedOut: new BooleanField({ initial: false }),
        // One line per recipient, written at the hand-out.
        received: new ArrayField(new SchemaField({ actor: textField(), text: textField() }))
      }),

      // Quests that come after this one: revealed by themselves when it ends as `when` says (next-quests.mjs)
      next: new ArrayField(new SchemaField({
        id: idField(),
        quest: new StringField({ required: true, blank: true, initial: "" }),
        when: new StringField({ required: true, blank: false, choices: ["completed", "failed", "any"], initial: "completed" })
      })),

      // The name of the series of quests this one begins (series.mjs). Empty = called after its first quest.
      series: textField(),

      // Consequences that come back later: "in session 7". GM only - in secret mode the text
      // is empty here and lives in `secret`. Reminder: follow-ups.mjs.
      followUps: new ArrayField(new SchemaField({
        id: idField(),
        text: textField(),
        session: new NumberField({ required: false, nullable: true, integer: true, min: 1, initial: null }),
        done: new BooleanField({ initial: false })
      })),

      // What happened, as the players saw it: one entry per event (new objective, clue found, closed …),
      // with the session it happened in. Written with the change itself (chronicle.mjs); the GM can delete entries.
      log: new ArrayField(new SchemaField({
        id: idField(),
        kind: new StringField({ required: true, blank: false, initial: "revealed" }),
        // The objective's, clue's, conclusion's or text's id - so taking it back removes the entry again
        ref: textField(),
        text: textField(),
        // For "closed": completed, failed or abandoned
        status: textField(),
        // 0 = before the session count started
        session: new NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 0 }),
        time: new NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 0 })
      })),

      // GM only. Plain text with line breaks. Empty in secret mode - then it lives in `secret`.
      brief: new SchemaField(Object.fromEntries(
        BRIEF_FIELDS.map(key => [key, new StringField({ required: true, blank: true, initial: "" })])
      )),

      // Where the quest lives in the GM's Obsidian notes: [[Note#Heading]], a path or an obsidian:// URL.
      // GM only - like the brief, empty in secret mode and then in `secret` (obsidian.mjs).
      obsidian: new StringField({ required: true, blank: true, initial: "" }),

      // Secret mode: brief, Obsidian note, conclusions, prepared texts and follow-ups, encrypted as one package (see secret.mjs).
      // Empty = everything is in plain text.
      secret: new StringField({ required: true, blank: true, initial: "" })
    };
  }
}
