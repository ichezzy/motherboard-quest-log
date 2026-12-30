/**
 * Example data for the look preview: the same shapes the windows' _prepareContext() hands to the
 * templates. Nothing here talks to Foundry.
 */
import { todoList, progressBoxes } from "../../scripts/next-step.mjs";

const svg = body => "data:image/svg+xml," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">${body}</svg>`);
export const PORTRAIT = svg(`<rect width="64" height="64" fill="#3a3f44"/><circle cx="32" cy="25" r="12" fill="#6c737a"/><path d="M10 64c2-15 11-22 22-22s20 7 22 22z" fill="#6c737a"/><path d="M0 0h64v6H0z" fill="#9c4a22" opacity=".6"/>`);
export const ITEM = svg(`<rect width="64" height="64" rx="8" fill="#26302f"/><rect x="24" y="10" width="16" height="44" rx="6" fill="#4fc3bd"/><rect x="20" y="26" width="24" height="8" fill="#e9e6e0"/>`);

export const STATUS = {
  hidden: { label: "Hidden", icon: "fa-solid fa-eye-slash" },
  active: { label: "Active", icon: "fa-solid fa-circle-dot" },
  completed: { label: "Completed", icon: "fa-solid fa-circle-check" },
  failed: { label: "Failed", icon: "fa-solid fa-circle-xmark" },
  abandoned: { label: "Abandoned", icon: "fa-solid fa-ban" }
};

const statusKeys = status => Object.entries(STATUS).map(([value, s]) => ({ value, label: s.label, hint: lang.MQL.View.SetStatus[value], on: value === status }));
const boxes = (done, total) => ({ boxes: progressBoxes({ done, total }), label: `${done}/${total}`, hint: `${done}/${total} objectives` });
const link = (icon, name, canOpen = true) => ({ uuid: "JournalEntry.x", icon, name, canOpen });

/** The selected quest, as questContext() builds it. */
export function questView(isGM) {
  const clues = [
    { id: "k1", conclusion: "c1", found: true, html: "Das Logbuch bricht mitten in Grims Schicht ab.", link: link("fa-solid fa-compact-disc", "Logbuch der Bake") },
    { id: "k2", conclusion: "c1", found: true, html: "Frische Ölspuren am Kabelschacht – Werkstattöl, kein Maschinenöl." },
    { id: "k3", conclusion: "c1", found: false, html: "Grim trägt neue Stiefel, die er sich nicht leisten kann.", link: link("fa-solid fa-user", "Grim", false) },
    { id: "k4", conclusion: "c2", found: true, html: "Eine Quittung über 40 Bytes in Grims Spind.", link: link("fa-solid fa-suitcase", "Zerknitterte Quittung") },
    { id: "k5", conclusion: "c2", found: false, html: "Ein Händler in Nodport bietet eine Anthanen-Spule an.",
      waits: isGM ? "Found by itself after: “Den Kabelschacht unter der Bake untersuchen” done" : "" },
    // Conclusions as clues: one of this quest, one of another
    { id: "k6", conclusion: "c2", found: true, html: "Jemand aus der Wartungscrew hat die Bake sabotiert", from: {} },
    { id: "k7", conclusion: "c2", found: true, html: "Der Funkturm wurde mit derselben Spule betrieben", from: { quest: { uuid: "q0", name: "Der Funkturm von Halde" } } }
  ].map(c => ({ ...c, gm: isGM }));
  const conclusions = [
    { id: "c1", html: "Jemand aus der Wartungscrew hat die Bake sabotiert", revealed: true, eyeLabel: lang.MQL.View.ConclusionHide },
    { id: "c2", html: "Die Spule wurde nach Nodport verkauft", revealed: false, eyeLabel: lang.MQL.View.ConclusionShow }
  ];
  const clueSets = conclusions.map(c => {
    const own = clues.filter(k => k.conclusion === c.id);
    const found = own.filter(k => k.found).length;
    return { ...c, gm: isGM, eye: isGM, clues: isGM ? own : own.filter(k => k.found), few: own.length < 3, countLabel: `${found} of ${own.length} found` };
  });
  const objectives = [
    { id: "o1", html: "Mit Rook am Südtor sprechen", revealed: true, done: true },
    { id: "o2", html: "Den Kabelschacht unter der Bake untersuchen", revealed: true, done: false, auto: true },
    { id: "o2a", html: "Die Abdeckung aufschrauben", revealed: true, done: true, sub: true },
    { id: "o2b", html: "Die Kabel bis zur Spule verfolgen", revealed: true, done: false, sub: true },
    { id: "o3", html: "Die Ersatzspule auftreiben", revealed: true, done: false, optional: true },
    { id: "o4", html: "Den Saboteur stellen", revealed: false, done: false, waitsFor: "Den Kabelschacht unter der Bake untersuchen, Die Ersatzspule auftreiben" }
  ].filter(o => isGM || o.revealed).map(o => ({ ...o, gm: isGM, waits: isGM && o.waitsFor ? `Revealed by itself once done: ${o.waitsFor}` : "", revealLabel: o.revealed ? "Hide from players" : "Reveal to players" }));

  // The log, as questLog() in chronicle.mjs builds it: by session, the newest first.
  const entry = (id, label, icon, text = "", tone = "") => ({ id, label, icon, text, tone });
  const log = [
    { session: 5, title: "Session 5", entries: [
      entry("l5", "Objective complete", "fa-solid fa-square-check", "Mit Rook am Südtor sprechen", "ok"),
      entry("l6", "Clue found", "fa-solid fa-magnifying-glass", "Eine Quittung über 40 Bytes in Grims Spind."),
      entry("l7", "Marked urgent", "fa-solid fa-fire", "", "hot")
    ] },
    { session: 4, title: "Session 4", entries: [
      entry("l1", "New quest", "fa-solid fa-scroll"),
      entry("l2", "New objective", "fa-solid fa-circle-plus", "Den Kabelschacht unter der Bake untersuchen"),
      entry("l3", "Clue found", "fa-solid fa-magnifying-glass", "Das Logbuch bricht mitten in Grims Schicht ab."),
      entry("l4", "Clue found", "fa-solid fa-magnifying-glass", "Frische Ölspuren am Kabelschacht – Werkstattöl, kein Maschinenöl.")
    ] }
  ];

  return {
    uuid: "JournalEntry.q.JournalEntryPage.bake", name: "Die stumme Bake", showTitle: true, headingLevel: 2, isGM,
    status: "active", hidden: false, closed: false, urgent: true,
    personal: isGM ? "Personal · Sable" : "Personal",
    statusLabel: STATUS.active.label, statusIcon: STATUS.active.icon, stamp: "is-active",
    statuses: isGM ? statusKeys("active") : [],
    next: isGM ? { action: null, label: "1 objective open" } : null,
    giver: { name: "Rook", img: PORTRAIT, canOpen: true },
    location: "Rostgrund, Südtor",
    description: "<p>Die Bake am Südtor schweigt seit drei Nächten. Ohne ihr Signal finden die Karawanen den Weg durch die Deadband nicht.</p>",
    // As textsContext() in texts.mjs builds them: players get the revealed ones only
    texts: [
      { id: "t1", revealed: true, eye: isGM, eyeLabel: lang.MQL.Text.Hide,
        html: "Unter der Bake liegt ein Kabelschacht, den kein Plan verzeichnet. Rook hat ihn vor Jahren selbst zugeschweißt – jetzt steht er offen.<br><br>Wer immer hier war, kannte den Weg." },
      { id: "t2", revealed: false, eye: true, eyeLabel: lang.MQL.Text.Show, waits: "Joins the description by itself after: “Die Spule wurde nach Nodport verkauft” figured out",
        html: "In Nodport hängt ein Steckbrief von Grim. Das Kopfgeld kommt nicht von der Wache." },
      { id: "t3", revealed: false, eye: false, note: lang.MQL.Text.Empty, html: "" }
    ].filter(t => isGM || t.revealed).map(t => ({ ...t, gm: isGM })),
    // As countdownsContext() in countdowns.mjs builds them: players get the open ones only
    countdowns: [
      { id: "n1", name: "Die Strecke bis zum Funkmast", current: 3, start: 6, revealed: true, notes: "Action Roll · at 0 the quest is completed", canDown: true, canUp: true },
      { id: "n2", name: "Witterung: Das Rudel kommt näher", current: 0, start: 5, revealed: true, out: true, notes: "", canDown: false, canUp: true },
      { id: "n3", name: "Grim räumt sein Versteck", current: 4, start: 4, revealed: false, notes: "Fear", canDown: true, canUp: false }
    ].filter(c => isGM || c.revealed).map(c => ({ ...c, gm: isGM, eye: true, notes: isGM ? c.notes : "", eyeLabel: lang.MQL.Countdown[c.revealed ? "Hide" : "Show"] })),
    objectives, todo: { ...todoList(objectives), title: lang.MQL.View.ToDo }, known: true,
    // As seriesContext() in series.mjs builds it: players only get the parts they may see.
    series: {
      name: "Stimmen aus der Deadband",
      steps: [
        [{ uuid: "q-prev", name: "Der Funkturm von Halde", status: "completed", tooltip: "Completed" }],
        [{ uuid: "q0", name: "Die stumme Bake", status: "active", current: true, tooltip: isGM ? "Active - comes after Der Funkturm von Halde (completed)" : "Active" }],
        isGM ? [
          { uuid: "q5", name: "Das Echo im Schacht", status: "hidden", hidden: true, tooltip: "Hidden - comes after Die stumme Bake (completed)" },
          { uuid: "q6", name: "Grims Flucht", status: "hidden", hidden: true, tooltip: "Hidden - comes after Die stumme Bake (failed)" }
        ] : []
      ].filter(quests => quests.length).map(quests => ({ quests: quests.map(q => ({ ...q, icon: STATUS[q.status].icon })) }))
    },
    progress: { done: 1, total: 2, label: "1 of 2 done" },
    clueSets: isGM ? clueSets : clueSets.filter(c => c.revealed),
    clues: isGM ? [] : clues.filter(c => c.found && c.conclusion === "c2" && c.id !== "k6"),
    outcome: "",
    rewards: isGM
      ? { show: true, handedOut: false, received: [], currency: "12 Bytes",
        items: [{ img: ITEM, label: "Health Stim ×2", hidden: false }, { img: ITEM, label: "Ersatzspule", hidden: true }],
        text: "Rook schuldet euch einen Gefallen.", canHandOut: true, gmOnly: false, help: lang.MQL.View.RewardsPartly }
      : { show: true, handedOut: false, received: [], items: [{ img: ITEM, label: "Health Stim ×2", hidden: false }] },
    followUps: isGM ? [
      { id: "f1", html: "Die Karawane kommt durch – Dank oder Vorwurf", tag: "Session 5 · due", due: true, done: false },
      { id: "f2", html: "Grims Bruder will Rache", tag: "Session 7", due: false, done: false }
    ] : [],
    tabs: [
      { id: "overview", label: "Overview", icon: "fa-solid fa-scroll", active: true },
      { id: "clues", label: "Clues", icon: "fa-solid fa-magnifying-glass", count: isGM ? "5/7" : 5, hint: isGM ? "5 of 7 found" : "" },
      { id: "log", label: "Log", icon: "fa-solid fa-clock-rotate-left", count: 7, hint: lang.MQL.View.Tabs.LogHint },
      ...(isGM ? [{ id: "gm", label: "GM", icon: "fa-solid fa-user-secret", hint: "GM only", badge: 1, badgeHint: "1 follow-ups due" }] : [])
    ],
    log, followUpsFirst: isGM,
    tab: { overview: true }, hasOverview: true, hasClues: true, gmPanel: isGM,
    brief: isGM ? [
      { key: "hook", label: "Hook", html: "Rook bittet um Hilfe, weil die Wache abwinkt." },
      { key: "twist", label: "The twist", html: "Grim hat nicht für sich gestohlen, sondern für seine Schulden." }
    ] : [],
    briefLocked: "",
    obsidian: isGM ? { url: "obsidian://open?vault=My%20Vault&file=Quests%2FDie%20stumme%20Bake" } : null
  };
}

const LIST = [
  { name: "Die stumme Bake", status: "active", urgent: true, giver: "Rook", part: "Part 2", personal: "Sable", progress: boxes(1, 2), img: PORTRAIT, selected: true },
  { name: "Ersatzteile für Kipton", status: "active", optional: true, giver: "Kipton", progress: boxes(0, 2) },
  { name: "Ein Lied für Nachglut", status: "active", giver: "Mara Venn", progress: boxes(2, 3), img: PORTRAIT },
  { name: "Das Gewicht des Zahnrads", status: "active" }
];
const STAMPS = { hidden: "is-muted", active: "is-active", completed: "is-ok", failed: "is-failed", abandoned: "is-muted" };

/** The rail on the left of the Quest Log (players have no follow-ups). */
export function rail(isGM, active = "quests") {
  return [
    { id: "quests", label: "Quests", icon: "fa-solid fa-list-check" },
    { id: "chronicle", label: "Chronicle", icon: "fa-solid fa-book-open" },
    ...(isGM ? [{ id: "followUps", label: "Follow-ups", icon: "fa-solid fa-bell", badge: 2 }] : [])
  ].map(a => ({ ...a, active: a.id === active }));
}

/** The Quest Log's Chronicle area, as chronicleContext() in chronicle.mjs builds it. */
export function questLogChronicle(isGM) {
  const entry = (id, label, icon, text = "", tone = "") => ({ id, label, icon, text, tone, questUuid: "bake" });
  const bake = { uuid: "bake", name: "Die stumme Bake" };
  const lied = { uuid: "lied", name: "Ein Lied für Nachglut" };
  const options = [{ value: "all", label: "All quests", selected: true }, { value: "bake", label: bake.name }, { value: "lied", label: lied.name }];
  return {
    isGM, sessionLabel: "Session 5", tracker: false,
    rail: rail(isGM, "chronicle"), area: { chronicle: true },
    chronicle: {
      pick: "all", options,
      sessions: [
        { session: 5, title: "Session 5", quests: [
          { ...lied, entries: [
            entry("n1", "New objective", "fa-solid fa-circle-plus", "Die Sängerin im Rostgrund finden"),
            entry("n2", "Clue found", "fa-solid fa-magnifying-glass", "Ein Notenblatt mit Ferrond-Stempel.")
          ] },
          { ...bake, entries: [
            entry("l5", "Objective complete", "fa-solid fa-square-check", "Mit Rook am Südtor sprechen", "ok"),
            entry("l6", "Clue found", "fa-solid fa-magnifying-glass", "Eine Quittung über 40 Bytes in Grims Spind."),
            entry("l7", "Marked urgent", "fa-solid fa-fire", "", "hot")
          ] }
        ] },
        { session: 4, title: "Session 4", quests: [
          { ...bake, entries: [
            entry("l1", "New quest", "fa-solid fa-scroll"),
            entry("l2", "New objective", "fa-solid fa-circle-plus", "Den Kabelschacht unter der Bake untersuchen")
          ] },
          { uuid: "zahn", name: "Das Gewicht des Zahnrads", entries: [
            entry("z1", "Quest failed", "fa-solid fa-circle-xmark", "", "bad"),
            entry("z2", "Rewards handed out", "fa-solid fa-gift", "Kael: Health Stim ×2; Sable: 12 Bytes", "ok")
          ] }
        ] }
      ]
    }
  };
}

/** The Quest Log at the GM's follow-ups. */
export function questLogFollowUps() {
  return {
    isGM: true, sessionLabel: "Session 5", tracker: true,
    rail: rail(true, "followUps"), area: { followUps: true }, followUps: followUps()
  };
}

/** The Quest Log window (quest-log.hbs). */
export function questLog(isGM) {
  const tabs = [
    { id: "active", label: "Active", hint: "Quests the group is on.", icon: "fa-solid fa-circle-dot", count: 4, active: true },
    { id: "closed", label: "Closed", hint: "Completed, failed and abandoned quests.", icon: "fa-solid fa-box-archive", count: 2, active: false },
    ...(isGM ? [{ id: "hidden", label: "Hidden", hint: "Prepared quests. Players don't see them.", icon: "fa-solid fa-eye-slash", count: 1, active: false }] : [])
  ];
  return {
    isGM, tabs,
    quests: LIST.map((q, i) => ({ uuid: `q${i}`, ...q, personal: isGM || !q.personal ? q.personal : "Personal", statusLabel: STATUS[q.status].label, statusIcon: STATUS[q.status].icon, stamp: STAMPS[q.status] })),
    showStamps: false,
    filter: isGM ? { options: [
      { id: "all", label: "All", tooltip: "All quests", on: true },
      { id: "group", label: "Group", tooltip: "Group quests only", icon: "fa-solid fa-users" },
      { id: "Actor.kael", label: "Kael", img: PORTRAIT, tooltip: "Kael's personal quests" },
      { id: "Actor.sable", label: "Sable", img: PORTRAIT, tooltip: "Sable's personal quests" }
    ] } : null,
    empty: "No active quests.",
    quest: questView(isGM),
    sessionLabel: "Session 5", tracker: true, rail: rail(isGM), area: { quests: true },
    threads: isGM ? { label: "4 threads", hint: "4 active quests - the Quest Guide suggests two to 3 threads at a time, only one of them urgent." } : null
  };
}

/**
 * The quest tracker (tracker.hbs), as trackerQuests() builds it - the same for GM and players.
 * changes: a new quest and a new objective light up, a ticked objective fades (caught mid-way).
 */
export function tracker({ changes = false, collapsed = false } = {}) {
  const plain = { fresh: false, done: false, age: "" };
  const quests = [
    { uuid: "q0", name: "Die stumme Bake", urgent: true, optional: false, personal: "Sable", progress: { done: 1, total: 2 }, countdowns: [
      { id: "n1", name: "Die Strecke bis zum Funkmast", current: 3, start: 6 },
      { id: "n2", name: "Witterung: Das Rudel kommt näher", current: 2, start: 5 }
    ], objectives: [
      { id: "o2", text: "Den Kabelschacht unter der Bake untersuchen", optional: false },
      { id: "o2b", text: "Die Kabel bis zur Spule verfolgen", optional: false, sub: true },
      { id: "o3", text: "Die Ersatzspule auftreiben", optional: true }
    ] },
    { uuid: "q2", name: "Ein Lied für Nachglut", urgent: false, optional: false, progress: { done: 2, total: 3 }, objectives: [
      { id: "o1", text: "Mara Venn den letzten Vers bringen", optional: false }
    ] },
    { uuid: "q3", name: "Das Gewicht des Zahnrads", urgent: false, optional: false, progress: { done: 0, total: 0 }, objectives: [] },
    { uuid: "q1", name: "Ersatzteile für Kiptons Werkstatt", urgent: false, optional: true, personal: "Mira Halvorsen-Teague", progress: { done: 0, total: 2 }, objectives: [
      { id: "o1", text: "Drei Ventile aus dem Schrottfeld holen", optional: false },
      { id: "o2", text: "Mit Kipton über den Preis reden", optional: false }
    ] }
  ].map(q => ({ ...plain, ...q, objectives: q.objectives.map(o => ({ ...plain, ...o })), countdowns: (q.countdowns ?? []).map(c => ({ ...plain, ...c })) }));
  if (changes) {
    const [bake, lied, zahnrad] = quests;
    bake.progress = { done: 2, total: 2 };
    Object.assign(bake.countdowns[0], { current: 2, fresh: true, age: "animation-delay: -400ms" });
    Object.assign(bake.countdowns[1], { current: 0, done: true, age: "animation-delay: -1200ms" });
    bake.objectives[0] = { ...bake.objectives[0], done: true, age: "animation-delay: -1200ms" };
    lied.objectives.push({ ...plain, id: "o4", text: "Den Chor in der Unterführung finden", optional: false, fresh: true, age: "animation-delay: -400ms" });
    Object.assign(zahnrad, { fresh: true, age: "animation-delay: -400ms" });
  }
  return { quests, count: quests.length, urgent: true, news: collapsed, collapsed, floating: false };
}

/** The Closed tab, to see the stamps. */
export function questLogClosed(isGM) {
  const closed = [
    { name: "Der Funkturm von Halde", status: "completed", giver: "Rook", progress: boxes(3, 3), img: PORTRAIT },
    { name: "Ein Schiff namens Hoffnung", status: "failed", giver: "Kapitänin Ysolde", progress: boxes(1, 3) },
    { name: "Grims Schulden", status: "abandoned", giver: "Grim" }
  ];
  const log = questLog(isGM);
  return {
    ...log, threads: null, showStamps: true,
    tabs: log.tabs.map(t => ({ ...t, active: t.id === "closed" })),
    quests: closed.map((q, i) => ({ uuid: `c${i}`, ...q, selected: i === 0, statusLabel: STATUS[q.status].label, stamp: STAMPS[q.status] })),
    quest: { ...questView(isGM), name: "Der Funkturm von Halde", status: "completed", statusLabel: "Completed", stamp: "is-ok", urgent: false, closed: true,
      statuses: isGM ? statusKeys("completed") : [],
      next: isGM ? { action: "hand-out", icon: "fa-solid fa-gift", label: lang.MQL.Next.HandOut } : null,
      outcome: "Sie haben den Turm repariert und Rook den Schlüssel gelassen." }
  };
}

/* The edit window: Foundry's form fields, labels and hints from en.json like Foundry localizes them. */
const lang = await fetch("../../lang/en.json").then(r => r.json());
const field = (name, type = "text", extra = {}) => {
  const { label, hint } = name.replace(/^system./, "").split(".").reduce((o, k) => o?.[k], lang.MQL.Quest.FIELDS) ?? {};
  return { name, label, hint, type, ...extra };
};
/** What a clue can wait for in this quest, as waitChoices() in waiting.mjs lists it. */
const waitChoices = [
  { label: lang.MQL.Wait.Group.objective, options: ["Den Kabelschacht unter der Bake untersuchen", "Die Abdeckung aufschrauben", "Die Ersatzspule auftreiben"].map(label => ({ value: label, label })) },
  { label: lang.MQL.Wait.Group.clue, options: ["Frische Ölspuren am Kabelschacht.", "Eine Quittung über 40 Bytes."].map(label => ({ value: label, label })) },
  { label: lang.MQL.Wait.Group.conclusion, options: ["Die Spule wurde nach Nodport verkauft"].map(label => ({ value: label, label })) },
  { label: lang.MQL.Wait.Group.countdown, options: ["Witterung: Das Rudel kommt näher"].map(label => ({ value: label, label })) },
  { label: lang.MQL.Wait.Group.quest, options: ["Completed", "Failed", "Over, either way"].map(label => ({ value: label, label })) }
];

export function questEdit(tab = "basics") {
  return {
    systemFields: {
      urgent: field("system.urgent", "checkbox"),
      optional: field("system.optional", "checkbox"),
      location: field("system.location"),
      description: field("system.description"),
      outcome: field("system.outcome", "textarea"),
      giver: { fields: { name: field("system.giver.name"), img: field("system.giver.img", "file") } },
      rewards: { fields: { text: field("system.rewards.text", "textarea") } }
    },
    obsidianField: { field: field("system.obsidian"), value: "[[Die stumme Bake#Quest-Profil]]" },
    source: { system: { status: "active", urgent: true, location: "Rostgrund, Südtor", description: "", outcome: "" } },
    document: { uuid: "JournalEntry.q.JournalEntryPage.bake" },
    giver: { name: "Rook", img: PORTRAIT }, hasGiver: true,
    audience: {
      group: false,
      characters: [
        { uuid: "Actor.kael", name: "Kael", img: PORTRAIT, on: false, tooltip: "Played by Jonas" },
        { uuid: "Actor.mira", name: "Mira", img: PORTRAIT, on: true, tooltip: "No player owns this character yet" },
        { uuid: "Actor.sable", name: "Sable", img: PORTRAIT, on: true, tooltip: "Played by Lena" },
        { uuid: "Actor.gone", name: "Deleted character", img: "", on: true, tooltip: "This character no longer exists. Click to take it off." }
      ],
      warnings: ["Mira has no player yet, so nobody sees the quest through this character."]
    },
    texts: [
      { id: "t1", revealed: true, eye: true, text: "Unter der Bake liegt ein Kabelschacht, den kein Plan verzeichnet. Rook hat ihn vor Jahren selbst zugeschweißt – jetzt steht er offen.\n\nWer immer hier war, kannte den Weg." },
      { id: "t2", revealed: false, eye: true, afterOpen: true, text: "In Nodport hängt ein Steckbrief von Grim. Das Kopfgeld kommt nicht von der Wache.", waits: [
        { ref: "conclusion:c2:", icon: "fa-solid fa-lightbulb", short: "Die Spule wurde nach Nodport verkauft", hint: lang.MQL.Wait.Remove }
      ] },
      { id: "t3", revealed: false, eye: false, text: "" }
    ].map((text, i) => ({ waits: [], waitsTooltip: lang.MQL.Wait.None.text, waitChoices, label: `Text for later ${i + 1}`, ...text })),
    // As #objectiveRows in quest-sheet.mjs builds them: each with its After picker.
    objectives: (() => {
      const list = [
        { id: "o1", text: "Mit Rook am Südtor sprechen", revealed: true, done: true, optional: false, after: [] },
        { id: "o2", text: "Den Kabelschacht unter der Bake untersuchen", revealed: true, done: false, optional: false, after: ["o1"], auto: true },
        { id: "o2a", text: "Die Abdeckung aufschrauben", revealed: true, done: true, optional: false, sub: true, after: [] },
        { id: "o2b", text: "Die Kabel bis zur Spule verfolgen", revealed: true, done: false, optional: false, sub: true, after: ["o2a"] },
        { id: "o3", text: "Die Ersatzspule auftreiben", revealed: true, done: false, optional: true, after: ["o1"] },
        { id: "o4", text: "Den Saboteur stellen", revealed: false, done: false, optional: false, after: ["o2", "o3"], open: true,
          more: [
            { ref: "conclusion:c2:", icon: "fa-solid fa-lightbulb", short: "Die Spule wurde nach Nodport verkauft", hint: lang.MQL.Wait.Remove },
            { ref: "quest:completed:q2", icon: "fa-solid fa-book-open", short: "Ein Lied für Nachglut (completed)", hint: lang.MQL.Wait.Remove }
          ] }
      ];
      return list.map((o, i) => {
        const waits = [...list.filter(other => o.after.includes(other.id)).map(other => ({ ref: other.id, icon: "fa-solid fa-square-check",
          short: other.text, hint: lang.MQL.Wait.Remove, met: other.done })), ...(o.more ?? [])];
        return { ...o, canIndent: i > 0, subLabel: o.sub ? "Outdent: a main objective again" : "Indent: a sub-objective of the one above",
          waits, afterRefs: waits.map(wait => wait.ref), waitsTooltip: lang.MQL.Wait.None.objective, waitChoices, afterOpen: Boolean(o.open) };
      });
    })(),
    // As countdownFields() in countdowns.mjs builds them
    countdowns: {
      show: true,
      rows: [
        { id: "n1", own: true, name: "Die Strecke bis zum Funkmast", current: 3, start: 6, tick: "actionRoll", end: "completed", revealed: true, idle: true },
        { id: "n2", own: false, name: "Witterung: Das Rudel kommt näher", current: 0, start: 5, tick: "fear", end: "", revealed: true, out: true },
        { id: "n3", own: true, name: "Grim räumt sein Versteck", current: 4, start: 4, tick: "custom", end: "failed", revealed: false, missing: true }
      ].map(row => ({
        ...row, eye: true, eyeLabel: lang.MQL.Countdown[row.revealed ? "Hide" : "Show"], deleteLabel: lang.MQL.Countdown[row.own ? "Delete" : "Unlink"],
        ticks: [["custom", lang.MQL.Countdown.ByHand], ["actionRoll", "Action Roll"], ["fear", "Fear"]].map(([value, label]) => ({ value, label, selected: value === row.tick })),
        ends: Object.entries(lang.MQL.Countdown.End).map(([key, label]) => ({ value: key === "none" ? "" : key, label, selected: (key === "none" ? "" : key) === row.end }))
      })),
      choices: [{ value: "x1", label: "Consequence: die Wache (2/4)" }]
    },
    waitQuests: [["", "This quest"], ["q5", "Das Echo im Schacht (Hidden)"], ["q0", "Der Funkturm von Halde (Completed)"], ["q2", "Ein Lied für Nachglut (Active)"]]
      .map(([value, label]) => ({ value, label })),
    clueGroups: [
      { id: "c1", text: "Jemand aus der Wartungscrew hat die Bake sabotiert", few: false, countLabel: "2 of 3 found", revealed: true, eye: true, choices: [
        { label: "This quest", options: [{ value: "|c2", label: "Die Spule wurde nach Nodport verkauft" }] },
        { label: "Der Funkturm von Halde", options: [{ value: "q0|c9", label: "Der Funkturm wurde mit derselben Spule betrieben" }] }
      ], clues: [
        { id: "k1", text: "Das Logbuch bricht mitten in Grims Schicht ab.", uuid: "J.x", name: "Logbuch der Bake", found: true,
          link: { uuid: "J.x", name: "Logbuch der Bake", icon: "fa-solid fa-compact-disc" } },
        { id: "k2", text: "Frische Ölspuren am Kabelschacht.", uuid: "", name: "", found: true, link: null },
        { id: "k3", text: "Grim trägt neue Stiefel.", uuid: "A.g", name: "Grim", found: false, link: { uuid: "A.g", name: "Grim", icon: "fa-solid fa-user" }, afterOpen: true, waits: [
          { ref: "objective:o1:", icon: "fa-solid fa-square-check", short: "Mit Rook am Südtor sprechen", hint: lang.MQL.Wait.RemoveMet, met: true },
          { ref: "clue:k9:q2", icon: "fa-solid fa-magnifying-glass", short: "Ein Lied für Nachglut · Ein Notenblatt mit Ferrond-Stempel, halb verbrannt.", hint: lang.MQL.Wait.Remove },
          { ref: "quest:completed:q0", icon: "fa-solid fa-book-open", short: "Der Funkturm von Halde (completed)", hint: lang.MQL.Wait.Remove }
        ] }
      ].map(clue => ({ waits: [], waitsTooltip: lang.MQL.Wait.None.clue, waitChoices, ...clue })) },
      { id: "c2", text: "Die Spule wurde nach Nodport verkauft", few: false, countLabel: "3 of 4 found", revealed: false, eye: true, choices: [
        { label: "Ein Lied für Nachglut", options: [{ value: "q2|c8", label: "Das Lied ist ein Rufzeichen" }] }
      ], clues: [
        { id: "k4", text: "Eine Quittung über 40 Bytes.", uuid: "", name: "", found: true, link: null, waits: [], waitsTooltip: lang.MQL.Wait.None.clue },
        { id: "k5", text: "", uuid: "", name: "", found: false, link: null, waits: [], waitsTooltip: lang.MQL.Wait.None.clue },
        { id: "k6", source: "c1", found: true, from: { text: "Jemand aus der Wartungscrew hat die Bake sabotiert" } },
        { id: "k7", source: "c9", found: true, from: { text: "Der Funkturm wurde mit derselben Spule betrieben", quest: { uuid: "q0", name: "Der Funkturm von Halde" } } }
      ] }
    ],
    rewards: {
      items: [
        { id: "r1", uuid: "Item.s", name: "Health Stim", img: ITEM, quantity: 2, revealed: true },
        { id: "r2", uuid: "Item.k", name: "Ersatzspule", img: ITEM, quantity: 1, revealed: false }
      ],
      currency: [
        { key: "coins", label: "Bits", icon: "", name: "system.rewards.currency.coins", value: 0 },
        { key: "handfuls", label: "Bytes", icon: "", name: "system.rewards.currency.handfuls", value: 12 },
        { key: "bags", label: "Chunks", icon: "", name: "system.rewards.currency.bags", value: 0 }
      ],
      text: "Rook schuldet euch einen Gefallen.", handedOut: false, received: []
    },
    secretOn: false, briefLocked: "",
    briefFields: [
      { field: field("system.brief.hook", "textarea"), value: "Rook bittet um Hilfe, weil die Wache abwinkt." },
      { field: field("system.brief.twist", "textarea"), value: "Grim hat für seine Schulden gestohlen." }
    ],
    // As #nextRows in quest-sheet.mjs builds them
    next: (() => {
      const quests = [["q5", "Das Echo im Schacht", "Hidden"], ["q6", "Grims Flucht", "Hidden"], ["q2", "Ein Lied für Nachglut", "Active"]];
      const whens = [["completed", "Completed"], ["failed", "Failed"], ["any", "Over, either way"]];
      return [["n1", "q5", "completed"], ["n2", "q6", "failed"]].map(([id, quest, when]) => ({ id, quest, when,
        options: quests.map(([value, name, status]) => ({ value, label: `${name} (${status})`, selected: value === quest })),
        whens: whens.map(([value, label]) => ({ value, label, selected: value === when })) }));
    })(),
    series: { value: "Stimmen aus der Deadband", first: "Der Funkturm von Halde" },
    followUps: [
      { id: "f1", text: "Die Karawane kommt durch – Dank oder Vorwurf", session: 5, done: false, due: true },
      { id: "f2", text: "Grims Bruder will Rache", session: 7, done: false, due: false }
    ],
    statuses: statusKeys("active"),
    tabs: [
      { id: "basics", icon: "fa-solid fa-scroll", label: lang.MQL.Edit.Tabs.Basics, active: tab === "basics" },
      { id: "objectives", icon: "fa-solid fa-list-ol", label: lang.MQL.Edit.Objectives, active: tab === "objectives", count: 4 },
      { id: "clues", icon: "fa-solid fa-magnifying-glass", label: lang.MQL.Edit.Clues, active: tab === "clues", count: "5/7" },
      { id: "rewards", icon: "fa-solid fa-gift", label: lang.MQL.Edit.Rewards, active: tab === "rewards" },
      { id: "gm", icon: "fa-solid fa-user-secret", label: lang.MQL.View.Tabs.GM, active: tab === "gm", hint: lang.MQL.View.GMOnly,
        badge: 1, badgeHint: lang.MQL.View.Tabs.Due.replace("{n}", 1) }
    ],
    tab: { [tab]: true },
    followUpsHelp: `${lang.MQL.Edit.FollowUpsHint} ${lang.MQL.Edit.SessionNow.replace("{n}", 5)}`
  };
}

export function followUps() {
  return {
    sessionLabel: "Session 5", locked: "",
    due: [{ uuid: "q0", name: "Die stumme Bake", items: [
      { id: "f1", html: "Die Karawane kommt durch – Dank oder Vorwurf", tag: "Session 4 · 1 late", overdue: true },
      { id: "f3", html: "Rook bringt die Ersatzspule", tag: "Session 5" }
    ] }],
    upcoming: [{ uuid: "q0", name: "Die stumme Bake", id: "f2", html: "Grims Bruder will Rache", tag: "Session 7" }]
  };
}

export function secret() {
  return { crypto: true, on: false, ready: false, status: { encrypted: 0, total: 5, open: 5 } };
}

export function handOut() {
  const actors = [{ value: "party", label: "Party", img: PORTRAIT, selected: true }, ...["Vanya", "Kasimir", "Mara"].map(label => ({ value: label, label, img: PORTRAIT }))];
  return {
    columns: 5,
    rows: [
      { name: "item.r1", img: ITEM, label: "Health Stim ×2", options: actors },
      { name: "currency.handfuls", icon: "fa-solid fa-coins", label: "12 Bytes",
        options: [actors[0], { value: "split", label: lang.MQL.HandOut.Split, icon: "fa-solid fa-arrows-split-up-and-left", tip: "4 Bytes each" }, ...actors.slice(1)] }
    ],
    text: "Rook schuldet euch einen Gefallen."
  };
}

/** What the scripts write into the dialogs once they are open. */
export const receipt = `<li><img src="${PORTRAIT}" alt=""><strong>Party</strong><span>Health Stim ×2, 12 Bytes</span></li>`;
export const comesBack = "<h3>1 follow-up is due</h3><ul><li><small>Die stumme Bake</small>Die Karawane kommt durch – Dank oder Vorwurf</li></ul>";

export function session() {
  return { note: "Last session: 5", value: 6 };
}

export function paste() {
  return { fields: [{ id: "name", label: lang.MQL.Paste.Name }, ...Object.entries(lang.MQL.Quest.FIELDS.brief).filter(([, f]) => f.label).map(([id, f]) => ({ id, label: f.label }))] };
}

/** Group Board: the window, a few cards (added by board-surface.mjs) and the drawer. */
export function groupBoard(isGM) {
  const link = (name, icon = "fa-solid fa-file-lines") => ({ uuid: "x", name, icon, canOpen: true });
  return {
    ready: true, canEdit: true, hasCards: true, callClues: false, board: { width: 2400, height: 1600 }, isGM,
    zoom: { scale: 1, width: 2400, height: 1600, label: "100%" },
    drawerOpen: true, openClues: 2, openCluesHint: "2 found clues not on the board yet",
    shelf: [
      { uuid: "Q1", name: "Die stumme Bake", personal: isGM ? "Personal · Sable" : "Personal", clues: [
        { id: "z1", isConclusion: true, label: "Jemand aus der Wartungscrew hat die Bake sabotiert", link: null, pinned: true },
        { id: "k1", label: "Ölspuren an der Wartungsluke – frisch.", link: null, pinned: true },
        { id: "k2", label: "Rooks Logbuch", link: link("Rooks Logbuch", "fa-solid fa-compact-disc"), pinned: false, canPin: true, draggable: true }
      ] },
      { uuid: "Q2", name: "Ersatzteile für Kipton", clues: [
        { id: "k3", label: "Die Kiste trägt das Zeichen der Gießerei.", link: link("Lieferschein"), pinned: false, canPin: true, draggable: true }
      ] }
    ]
  };
}

const quest = { uuid: "Q1", name: "Die stumme Bake", canOpen: true };
export const boardCards = [
  { id: "n1", kind: "note", head: "Note", x: 64, y: 56, text: "Rook lügt über die Bake. Wer hat ihn bezahlt?" },
  { id: "c1", kind: "clue", head: "Clue", x: 336, y: 96, text: "Ölspuren an der Wartungsluke – frisch.", link: null, quest },
  { id: "c2", kind: "clue", head: "Clue", x: 600, y: 72, text: "Signal kommt jede Nacht um 03:12.",
    link: { uuid: "x", name: "Rooks Logbuch", icon: "fa-solid fa-compact-disc", canOpen: true }, quest },
  { id: "l1", kind: "link", look: "person", head: "Person", x: 96, y: 288, img: PORTRAIT, link: { uuid: "x", name: "Rook", icon: "fa-solid fa-user", canOpen: true } },
  { id: "l2", kind: "link", look: "item", head: "Item", x: 392, y: 312, img: ITEM, link: { uuid: "x", name: "Health Stim", icon: "fa-solid fa-suitcase", canOpen: false } },
  { id: "l3", kind: "link", look: "quest", head: "Quest", x: 656, y: 296, img: "", link: { uuid: "x", name: "Ersatzteile für Kipton", icon: "fa-solid fa-list-check", canOpen: true } },
  { id: "n2", kind: "note", head: "Note", x: 120, y: 440, text: "" },
  { id: "c9", kind: "clue", head: "Clue · taken back", x: 860, y: 420, text: "Die Bake wurde von innen verriegelt.", link: null, quest, faded: true },
  { id: "z1", kind: "conclusion", head: "Conclusion", x: 400, y: 472, text: "Jemand aus der Wartungscrew hat die Bake sabotiert", link: null, quest }
];

/** Strings between the cards above. */
/** What the dialog before deleting lists. */
export const setOff = [["Objective", "Mit dem Leuchtfeuerwärter reden"], ["Text", "Im Logbuch fehlen drei Seiten. Jemand hat sie sauber herausgetrennt, und der …"], ["Clue · Die stumme Bake", "Signal kommt jede Nacht um 03:12."]];

export const boardStrings = [
  { id: "s1", from: "n1", to: "c1" },
  { id: "s2", from: "c1", to: "c2" },
  { id: "s3", from: "l1", to: "c1" },
  { id: "s4", from: "c2", to: "l3" },
  { id: "s5", from: "n1", to: "l2" },
  { id: "s6", from: "l2", to: "z1" }
];
