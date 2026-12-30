/**
 * Playtest quests: a small quest line with everything set up already - quests that follow each
 * other, objectives, clues and texts that wait, conclusions as clues, countdowns. For testing in a running world.
 *
 * Only on test copies: tools/deploy.ps1 copies this folder to the server, releases leave it out.
 * In Foundry, as GM, run this in a script macro:
 *
 *   (await import("/modules/motherboard-quest-log/playtest/quests.mjs")).playtest();
 *
 * It asks which character the quests are for. They are personal quests, so nobody else sees them,
 * and they live in a journal of their own: setting them up again starts over, removing them takes
 * the journal, the quests' cards on the Group Board and their countdowns away. No other quest and no other
 * countdown is touched. All countdowns start hidden: players see them once their eye is opened.
 */
import { MODULE_ID, PAGE_TYPE, CARD_TYPE, STRING_TYPE } from "../scripts/constants.mjs";
import { blankCountdown, countdownFor } from "../scripts/countdown-logic.mjs";

const JOURNAL_NAME = "Quest Log - playtest";
const FLAG = "playtest";
/** On the journal: the countdown that is in Daggerheart from the start, for linking. */
const COUNTDOWN_FLAG = "playtestCountdown";

const objective = (id, text, extra = {}) => ({ id, text, revealed: true, ...extra });
const clue = (id, conclusion, text, found = false) => ({ id, conclusion, text, found });
const waitingClue = (id, conclusion, text, ...after) => ({ ...clue(id, conclusion, text), after });
const text = (id, content, ...after) => ({ id, text: content, after });
const conclusionClue = (id, conclusion, source, quest = "") => ({ id, conclusion, source, quest });
const countdown = (id, name, start, extra = {}) => ({ ...blankCountdown(id, name, start), ...extra });

/** The keys of the quests below. */
export const QUEST_KEYS = ["t1", "t2", "t3", "t4", "t5", "t6", "t7", "t8"];
/** ... and of their countdowns. */
export const COUNTDOWN_KEYS = ["road", "storm", "power"];

/**
 * The quests, ready to create.
 *   T1 → T3 (completed) or T4 (failed) → T5: a series
 *   T2: objectives that wait for T1, a clue that is a conclusion of T1
 *   Clues that wait: T1's objective → a clue in T1 → (with an objective of T2) a clue in T2;
 *   T1's conclusion → a clue in T2; T2's objective → a clue in T1
 *   Objectives that wait: T1's conclusion → one in T1; T2's clue → one in T2; T2's objective → one in T6
 *   Texts that wait: T1's objective, conclusion and end → three in T1 (and one without a chain);
 *   T1's clue → one in T2
 *   T6: a long name with both tags, for the tracker; T2's objective → a sub-objective that brings its
 *   main one along, with another one prepared under it
 *   T7: two countdowns against each other - the road brings the next objective, the storm a text
 *   T8: a countdown that fails its quest; it brings a text in T7, too
 * @param {Record<string, string>} uuid   each quest's uuid, by key
 * @param {string[]} characters           whose quests they are (actor uuids)
 * @param {string[]} [together]           the same, for the quest that belongs to more than one character
 * @param {Record<string, string>} [ids]  the countdowns' ids, by key: they share Daggerheart's bar with all others
 * @returns {Record<string, {name: string, system: object}>}
 */
export function questLine(uuid, characters, together = characters, ids = Object.fromEntries(COUNTDOWN_KEYS.map(k => [k, k]))) {
  const whenT1 = "quest:completed:" + uuid.t1;
  return {
    t1: {
      name: "T1 · Licht aus in Block Neun",
      system: {
        status: "active", characters, location: "Block Neun, Treppenhaus Ost",
        description: "<p>Jede Nacht um 03:12 geht in Block Neun das Licht aus – für genau zwölf Minuten. Die Hausmeisterin Ilka Brandt hat drei Sicherungen getauscht und glaubt nicht mehr an Zufall.</p>",
        texts: [
          text("u1", "Hinter den Zählern klingt die Wand hohl. Jemand hat hier einen Schacht zugemauert – und vor Kurzem wieder geöffnet.", "objective:a2:"),
          text("u2", "Ilka wird blass: Im dritten Stock hängt ein Beatmungsgerät am Netz.\n\nWer hier Strom abzweigt, weiß vielleicht gar nicht, was er anrichtet.", "conclusion:c1:"),
          text("u3", `Auf der Kellertreppe liegt eine Taschenuhr. Sie tickt, aber sie hat keine Zeiger – genau wie in „@UUID[${uuid.t2}]{Die Uhr ohne Zeiger}“.`),
          text("u4", "Seit drei Nächten brennt in Block Neun durchgehend Licht. Vor jeder Tür steht eine Dose Pfirsiche, und niemand will es gewesen sein.", "quest:completed:")
        ],
        objectives: [
          objective("a1", "Mit Ilka Brandt sprechen", { done: true }),
          objective("a2", "Den Zählerkeller untersuchen"),
          objective("a3", "Dem Kabel des Stromdiebs folgen", { revealed: false, after: ["conclusion:c1:"] })
        ],
        conclusions: [
          { id: "c1", text: "Jemand zapft nachts den Strom von Block Neun ab" },
          { id: "c2", text: "Das Kabel führt ins alte Pumpwerk" }
        ],
        clues: [
          clue("k1", "c1", "Um 03:12 laufen alle Zähler im Keller rückwärts.", true),
          clue("k2", "c1", "Frische Klemmen am Hauptkabel – sauber gesetzt, von jemandem vom Fach.", true),
          waitingClue("k3", "c1", "Ilkas Nachtliste: jede Nacht dieselben zwölf Minuten.", "objective:a2:"),
          clue("k4", "c2", "Nasse Stiefelspuren, die im Keller an der Wand enden.", true),
          waitingClue("k5", "c2", "Ein Bauplan von Block Neun mit einem Schacht, den es nicht geben dürfte.", "objective:b2:" + uuid.t2),
          clue("k6", "c2", "Kinder erzählen, das Pumpwerk summt nachts."),
          clue("k7", "c2", "Der Nachtwächter bekommt Geld dafür, den Hof nicht zu betreten."),
          conclusionClue("k8", "c2", "c1")
        ],
        next: [
          { id: "n1", quest: uuid.t3, when: "completed" },
          { id: "n2", quest: uuid.t4, when: "failed" }
        ],
        brief: {
          hook: "Ilka zahlt aus eigener Tasche: Im dritten Stock hängt ein Beatmungsgerät am Netz.",
          twist: "Der Dieb versorgt eine Notunterkunft, von der niemand wissen darf."
        }
      }
    },
    t2: {
      name: "T2 · Die Uhr ohne Zeiger",
      system: {
        status: "active", characters, location: "Uhrmacherei Lohm",
        description: "<p>Die Uhrmacherin Thessa Lohm hat eine Uhr ohne Zeiger verkauft. Seitdem wird sie beobachtet.</p>",
        texts: [
          text("v1", "Thessa legt Ilkas Nachtliste neben ihr Auftragsbuch. Die Zeiten stimmen auf die Minute überein.", "clue:k3:" + uuid.t1)
        ],
        objectives: [
          objective("b1", "Thessa Lohm nach dem Käufer fragen"),
          objective("b2", "Thessas Bauplan aus Block Neun holen", { revealed: false, after: [whenT1] }),
          objective("b3", "Den Taktgeber im Pumpwerk abstellen", { revealed: false, after: ["b1", whenT1] }),
          objective("b4", "Den Kunden „03:12“ im Uhrenviertel suchen", { revealed: false, after: ["clue:m2:"] })
        ],
        conclusions: [{ id: "d1", text: "Thessas Uhr gibt dem Stromdieb den Takt" }],
        clues: [
          clue("m1", "d1", "Die Uhr tickt nachts genau zwölf Minuten lang.", true),
          waitingClue("m2", "d1", "Im Auftragsbuch steht statt eines Namens nur „03:12“.", "objective:b1:", "clue:k3:" + uuid.t1),
          conclusionClue("m3", "d1", "c1", uuid.t1),
          waitingClue("m4", "d1", "Thessa erkennt die Klemmen: Sie hat sie selbst verkauft.", "conclusion:c1:" + uuid.t1)
        ]
      }
    },
    t3: {
      name: "T3 · Stimmen im Pumpwerk",
      system: {
        status: "hidden", characters, location: "Altes Pumpwerk",
        description: "<p>Hinter der Kellerwand von Block Neun beginnt ein Schacht. An seinem Ende summt das Pumpwerk – und jemand singt dazu.</p>",
        objectives: [
          objective("e1", "Durch den Schacht ins Pumpwerk steigen"),
          objective("e2", "Den Sänger finden", { revealed: false, after: [whenT1] })
        ],
        next: [{ id: "n3", quest: uuid.t5, when: "any" }]
      }
    },
    t4: {
      name: "T4 · Kalte Nächte",
      system: {
        status: "hidden", characters, location: "Block Neun, dritter Stock",
        description: "<p>Das Licht in Block Neun geht nicht mehr an. Ilka sammelt Decken und Batterien.</p>",
        objectives: [objective("f1", "Eine Notversorgung für den dritten Stock auftreiben")],
        next: [{ id: "n4", quest: uuid.t5, when: "any" }]
      }
    },
    t5: {
      name: "T5 · Der letzte Zähler",
      system: {
        status: "hidden", characters, location: "Netzamt",
        description: "<p>Im Netzamt hängt ein Zähler, der zu keinem Haus gehört. Er läuft trotzdem.</p>",
        objectives: [objective("g1", "Herausfinden, was der letzte Zähler misst")]
      }
    },
    t6: {
      name: "T6 · Das ausgesprochen ausführliche Gutachten über den nächtlichen Stromverbrauch der gesamten Nachbarschaft",
      system: {
        status: "active", optional: true, characters: together, location: "Netzamt",
        description: "<p>Das Netzamt will es ganz genau wissen.</p>",
        objectives: [
          objective("h1", "Drei Nachbarn befragen"),
          objective("h2", "Thessas Aussage zu Protokoll geben", { revealed: false, after: ["objective:b1:" + uuid.t2] }),
          objective("h3", "Das Gutachten schreiben", { revealed: false }),
          objective("h4", "Messwerte eintragen", { sub: true }),
          objective("h5", "Thessas Zeiten mit den Messwerten vergleichen", { sub: true, revealed: false, after: ["objective:b1:" + uuid.t2] })
        ]
      }
    },
    t7: {
      name: "T7 · Medizin durch den Sturm",
      system: {
        status: "active", characters, location: "Trasse Nord",
        description: "<p>Die Krankenstation am Ende der Trasse hat noch Medizin für zwei Tage. Der Schlitten ist beladen, am Horizont wird es weiß.</p>",
        countdowns: [countdown(ids.road, "Die Strecke", 4), countdown(ids.storm, "Der Sturm", 3)],
        texts: [
          text("w1", "Der Sturm ist da. Der Schlitten steht quer, und vom Weg ist nichts mehr zu sehen.", `countdown:${ids.storm}:`),
          text("w2", "Am Ende der Trasse geht das letzte Licht aus. Ab hier hilft nur noch der Kompass.", `countdown:${ids.power}:${uuid.t8}`)
        ],
        objectives: [
          objective("i1", "Die Medizin zur Krankenstation bringen"),
          objective("i2", "Jemanden finden, der noch wach ist", { revealed: false, after: [`countdown:${ids.road}:`] })
        ]
      }
    },
    t8: {
      name: "T8 · Das letzte Aggregat",
      system: {
        status: "active", characters, location: "Krankenstation",
        description: "<p>Im Keller der Krankenstation läuft das letzte Aggregat. Wenn es stehen bleibt, ist es hier oben vorbei.</p>",
        countdowns: [countdown(ids.power, "Notstrom", 3, { end: "failed" })],
        objectives: [objective("j1", "Brennstoff für das Aggregat auftreiben")]
      }
    }
  };
}

/* ---------- In Foundry ---------- */

const testJournals = () => game.journal.filter(journal => journal.flags?.[MODULE_ID]?.[FLAG]);

/** Who sees a personal quest of this character, besides the GM. */
const viewersOf = actor => game.users.filter(user => !user.isGM && actor.testUserPermission(user, "OWNER"));

const escape = text => foundry.utils.escapeHTML(String(text));

/** Set the quests up (starting over if they are there already) or remove them. */
export async function playtest() {
  if (!game.user.isGM) return;
  const { secretModeOn, keyReady } = await import("../scripts/secret.mjs");
  if (secretModeOn() && !(await keyReady())) {
    ui.notifications.error("MQL.Secret.Locked", { localize: true });
    return;
  }
  const actors = game.actors.filter(actor => actor.type === "character" && viewersOf(actor).length)
    .sort((a, b) => /test/i.test(b.name) - /test/i.test(a.name) || a.name.localeCompare(b.name));
  if (!actors.length) {
    ui.notifications.warn("The playtest quests need a character that belongs to a player.");
    return;
  }
  const there = testJournals().length > 0;
  const options = actors.map(actor =>
    `<option value="${actor.id}">${escape(actor.name)} (seen by ${escape(viewersOf(actor).map(user => user.name).join(", "))})</option>`).join("");
  // An element, not a string: Foundry cleans strings, and might take the menu out.
  const content = document.createElement("div");
  content.innerHTML = `<div class="mb-gm-main">
    <p class="mb-desc">Eight personal quests for one character, T1 to T8. Only that character's players see them.${there ? " They are there already: setting them up again starts over." : ""}</p>
    <div class="form-group"><label>Character</label><div class="form-fields"><select name="actor">${options}</select></div></div>
  </div>`;
  const result = await foundry.applications.api.DialogV2.wait({
    window: { title: "Playtest quests", icon: "fa-solid fa-flask" },
    position: { width: 480 },
    classes: ["mql-ui", "mb-gm"],
    content,
    buttons: [
      { action: "setUp", label: there ? "Start over" : "Set up", icon: "fa-solid fa-flask", default: true,
        callback: (event, button) => ({ actor: button.form.elements.actor.value }) },
      ...(there ? [{ action: "remove", label: "Remove", icon: "fa-solid fa-trash", callback: () => ({ remove: true }) }] : []),
      { action: "cancel", label: game.i18n.localize("Cancel"), icon: "fa-solid fa-xmark", type: "button", callback: () => null }
    ],
    rejectClose: false
  });
  if (!result || typeof result !== "object") return;
  await removeQuests();
  if (result.remove) {
    ui.notifications.info("Playtest quests removed.");
    return;
  }
  await createQuests(game.actors.get(result.actor));
}

async function createQuests(actor) {
  const { saveSecrets } = await import("../scripts/secret.mjs");
  const { hasCountdowns, changeBar } = await import("../scripts/countdowns.mjs");
  const { inOrder } = await import("../scripts/queue.mjs");
  // The quest for the tracker belongs to a second character as well - one the very same players see.
  const key = a => viewersOf(a).map(user => user.id).sort().join();
  const partner = game.actors.find(a => a.type === "character" && a !== actor && key(a) === key(actor));

  const spare = foundry.utils.randomID();
  const journal = await CONFIG.JournalEntry.documentClass.create({
    name: JOURNAL_NAME,
    ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.OBSERVER },
    flags: { [MODULE_ID]: { [FLAG]: true, [COUNTDOWN_FLAG]: spare } }
  });
  const ids = Object.fromEntries(QUEST_KEYS.map(k => [k, foundry.utils.randomID()]));
  const uuids = Object.fromEntries(QUEST_KEYS.map(k => [k, `${journal.uuid}.JournalEntryPage.${ids[k]}`]));
  const quests = questLine(uuids, [actor.uuid], [actor, partner].filter(Boolean).map(a => a.uuid),
    Object.fromEntries(COUNTDOWN_KEYS.map(k => [k, foundry.utils.randomID()])));
  await journal.createEmbeddedDocuments("JournalEntryPage", QUEST_KEYS.map((k, i) => ({
    _id: ids[k], type: PAGE_TYPE, sort: (i + 1) * CONST.SORT_INTEGER_DENSITY, ...quests[k]
  })), { keepId: true });
  // In secret mode: encrypt what is secret, as the edit window would.
  for (const page of journal.pages.contents) await saveSecrets(page, {});
  // One that is there already, as if made in Daggerheart: to link it to a quest. Hidden from players.
  if (hasCountdowns()) await inOrder("Playtest", () => changeBar(live => { live[spare] = countdownFor(blankCountdown(spare, "Playtest: Suchtrupp", 5)); }));
  ui.notifications.info("Playtest quests are ready: T1 to T8.");
  game.modules.get(MODULE_ID).api.openQuestLog(uuids.t1);
}

/** The test journal, and the cards its quests have on the Group Board (with their traces). Their own countdowns go with them. */
async function removeQuests() {
  const { boardJournal } = await import("../scripts/group-board.mjs");
  const { changeBar } = await import("../scripts/countdowns.mjs");
  const { inOrder } = await import("../scripts/queue.mjs");
  for (const journal of testJournals()) {
    const quests = new Set(journal.pages.map(page => page.uuid));
    const board = boardJournal();
    if (board) {
      const cards = new Set(board.pages.filter(p => p.type === CARD_TYPE && quests.has(p.system.quest)).map(p => p.id));
      const traces = board.pages.filter(p => p.type === STRING_TYPE && (cards.has(p.system.from) || cards.has(p.system.to))).map(p => p.id);
      if (cards.size) await board.deleteEmbeddedDocuments("JournalEntryPage", [...cards, ...traces]);
    }
    const spare = journal.flags[MODULE_ID][COUNTDOWN_FLAG];
    await journal.delete();
    if (spare) await inOrder("Playtest", () => changeBar(live => { delete live[spare]; }));
  }
}
