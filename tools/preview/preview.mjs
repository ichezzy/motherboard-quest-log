/**
 * Look preview: renders the module's real templates with example data (sample.mjs) inside
 * Foundry-like window frames, with Foundry's own stylesheet (copied from the server into
 * ./foundry, not in git) and the module's stylesheets in module.json order.
 * Handlebars comes from cdnjs (index.html); the helpers below stand in for Foundry's.
 */
import { showBoards } from "../../scripts/board.mjs";
import { cardElement, enableDragging, enablePanning, fitText, drawTraces, enableHighlight, enableConnecting, enableZoom } from "../../scripts/board-surface.mjs";
import { liveStrings, stringKey } from "../../scripts/group-logic.mjs";
import { askHtml } from "../../scripts/dialogs.mjs";
import * as sample from "./sample.mjs";

const Handlebars = window.Handlebars;
const ROOT = "../..";
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/* ---------- What Foundry would provide ---------- */

const lang = await fetch(`${ROOT}/lang/en.json`).then(r => r.json());
const FOUNDRY_TEXT = { Cancel: "Cancel", Yes: "Yes", No: "No", "Save Changes": "Save Changes" };
const localize = key => key.split(".").reduce((o, k) => o?.[k], lang) ?? FOUNDRY_TEXT[key] ?? key;

Handlebars.registerHelper("localize", key => localize(key));
Handlebars.registerHelper("checked", v => (v ? "checked" : ""));
Handlebars.registerHelper("ifThen", (v, yes, no) => (v ? yes : no));
/** One input as DataField#toInput builds it. */
function inputFor(field, { value = "", elementType } = {}) {
  const type = elementType ?? field.type;
  let input;
  if (type === "select") {
    input = `<select name="${field.name}">${field.options.map(o =>
      `<option value="${esc(o.value)}" ${o.value === value ? "selected" : ""}>${esc(o.label)}</option>`).join("")}</select>`;
  } else if (type === "checkbox") {
    input = `<input type="checkbox" name="${field.name}" ${value ? "checked" : ""}>`;
  } else if (type === "textarea") {
    input = `<textarea name="${field.name}">${esc(value)}</textarea>`;
  } else if (type === "file") {
    input = `<file-picker name="${field.name}" value="${esc(value)}"><input class="image" type="text" value="${esc(value.startsWith("data:") ? "portraits/rook.webp" : value)}">`
      + `<button type="button" class="fa-solid fa-file-import fa-fw icon"></button></file-picker>`;
  } else {
    input = `<input type="text" name="${field.name}" value="${esc(value)}">`;
  }
  return input;
}
Handlebars.registerHelper("formInput", (field, options) => new Handlebars.SafeString(inputFor(field, options.hash)));
Handlebars.registerHelper("formField", (field, options) => {
  const { stacked, classes = "" } = options.hash;
  const cls = ["form-group", stacked ? "stacked" : "", classes].filter(Boolean).join(" ");
  const hint = field.hint ? `<p class="hint">${esc(field.hint)}</p>` : "";
  return new Handlebars.SafeString(`<div class="${cls}"><label>${esc(field.label)}</label><div class="form-fields">${inputFor(field, options.hash)}</div>${hint}</div>`);
});

const templates = {};
for (const name of ["quest-log", "quest-view", "quest-edit", "edit-tabs", "edit-foot", "follow-ups", "chronicle", "log-entry", "secret", "hand-out", "paste", "session", "group-board-head", "group-board", "group-board-drawer", "tracker"]) {
  templates[name] = Handlebars.compile(await fetch(`${ROOT}/templates/${name}.hbs`).then(r => r.text()));
}
Handlebars.registerPartial("modules/motherboard-quest-log/templates/quest-view.hbs", templates["quest-view"]);
Handlebars.registerPartial("modules/motherboard-quest-log/templates/follow-ups.hbs", templates["follow-ups"]);
Handlebars.registerPartial("modules/motherboard-quest-log/templates/chronicle.hbs", templates.chronicle);
Handlebars.registerPartial("modules/motherboard-quest-log/templates/log-entry.hbs", templates["log-entry"]);

/**
 * The module's stylesheets, in the order module.json lists them - loaded as Foundry 14 does:
 * into the cascade layer "modules" unless the entry says `"layer": null` (then unlayered).
 * Unlayered sheets (Carolingian UI's, for one) beat everything layered, whatever its specificity.
 */
const manifest = await fetch(`${ROOT}/module.json`).then(r => r.json());
const loading = [];
for (const entry of manifest.styles) {
  const { src, layer } = typeof entry === "string" ? { src: entry } : entry;
  const href = `${ROOT}/${src}?v=${Date.now()}`;
  const sheet = document.createElement(layer === null ? "link" : "style");
  if (layer === null) {
    sheet.rel = "stylesheet";
    sheet.href = href;
  } else sheet.textContent = `@import url("${href}") layer(${layer ?? "modules"});`;
  loading.push(new Promise(resolve => sheet.addEventListener("load", resolve, { once: true })));
  document.head.append(sheet);
}
/** Measuring (traces between cards) only works once the stylesheets are in. */
const stylesLoaded = Promise.all(loading);

/* ---------- Window frames like ApplicationV2 and DialogV2 ---------- */

const header = (title, icon) => `<header class="window-header">
  <i class="window-icon fa-fw ${icon}" inert></i>
  <h1 class="window-title">${esc(title)}</h1>
  <button type="button" class="header-control icon fa-solid fa-ellipsis-vertical"></button>
  <button type="button" class="header-control icon fa-solid fa-xmark"></button>
</header>`;

/** Mark a part's root element like HandlebarsApplicationMixin does. */
function part(html, id, classes = []) {
  const holder = document.createElement("template");
  holder.innerHTML = html.trim();
  const root = holder.content.firstElementChild;
  root.dataset.applicationPart = id;
  root.classList.add(...classes);
  return root.outerHTML;
}

function app({ tag = "div", classes, title, icon, width, height, content }) {
  const size = `width: ${width}px;${height ? ` height: ${height}px;` : ""}`;
  return `<${tag} class="application ${classes.join(" ")}" style="${size}">${header(title, icon)}
    <section class="window-content">${content}</section></${tag}>`;
}

function dialog({ classes, title, icon, width, content, buttons }) {
  const main = buttons.findIndex(b => b.default);
  const footer = buttons.map((b, i) => `<button type="${b.type ?? "submit"}" data-action="${b.action}" class="" ${i === (main < 0 ? 0 : main) ? "autofocus" : ""}>`
    + `${b.icon ? `<i class="${b.icon}"></i>` : ""}<span>${esc(b.label)}</span></button>`).join("");
  return `<dialog open class="application dialog ${classes.join(" ")}" style="width: ${width}px;">${header(title, icon)}
    <div class="window-content"><form class="dialog-form standard-form" autocomplete="off">
      ${content ? `<div class="dialog-content standard-form">${content}</div>` : ""}
      <footer class="form-footer">${footer}</footer>
    </form></div></dialog>`;
}

/**
 * The windows. Keep `classes` in step with the scripts (DEFAULT_OPTIONS / DialogV2 options).
 * @type {Record<string, (gm: boolean) => string>}
 */
const WINDOWS = {
  log: gm => app({
    classes: ["mql-quest-log", "mql-ui"], title: "Quest Log", icon: "fa-solid fa-list-check", width: 1280, height: 800,
    content: part(templates["quest-log"](sample.questLog(gm)), "log")
  }),
  closed: gm => app({
    classes: ["mql-quest-log", "mql-ui"], title: "Quest Log", icon: "fa-solid fa-list-check", width: 1280, height: 800,
    content: part(templates["quest-log"](sample.questLogClosed(gm)), "log")
  }),
  chronicle: gm => app({
    classes: ["mql-quest-log", "mql-ui"], title: "Quest Log", icon: "fa-solid fa-list-check", width: 1280, height: 800,
    content: part(templates["quest-log"](sample.questLogChronicle(gm)), "log")
  }),
  edit: () => app({
    tag: "form", classes: ["sheet", "journal-sheet", "journal-entry-page", "mql-sheet", "mql-ui", "mb-gm", "mb-page-sheet"],
    title: "Quest: Die stumme Bake", icon: "fa-solid fa-list-check", width: 840, height: 860,
    content: `<header class="journal-header" data-application-part="header">
        <input type="text" name="name" class="title" value="Die stumme Bake" placeholder="Page Title" aria-label="Page Title">
        <div class="page-metadata flexrow">
          <div class="heading-level flexrow">
            <label class="flex0 fa-solid fa-list-tree" data-tooltip aria-label="Heading Level"></label>
            <select name="title.level"><option value="1" selected>Level 1</option><option value="2">Level 2</option><option value="3">Level 3</option></select>
          </div>
          <div class="show-title noflex">
            <label class="checkbox">Display Title <input type="checkbox" name="title.show" checked></label>
          </div>
        </div>
      </header>`
      + part(templates["edit-tabs"](sample.questEdit()), "tabs")
      + part(templates["quest-edit"](sample.questEdit()), "content", ["standard-form", "scrollable"])
      + part(templates["edit-foot"](sample.questEdit()), "footer")
  }),
  // The follow-ups are an area of the Quest Log now (GM only).
  followUps: () => app({
    classes: ["mql-quest-log", "mql-ui"], title: "Quest Log", icon: "fa-solid fa-list-check", width: 1280, height: 800,
    content: part(templates["quest-log"](sample.questLogFollowUps()), "log")
  }),
  secret: () => app({
    classes: ["mql-secret", "mql-ui", "mb-gm"], title: localize("MQL.Secret.Name"), icon: "fa-solid fa-key", width: 546,
    content: part(templates.secret(sample.secret()), "content")
  }),
  handOut: () => dialog({
    classes: ["mql-hand-out", "mql-ui", "mb-gm"], title: "Hand out rewards: Die stumme Bake", icon: "fa-solid fa-gift", width: 700,
    content: templates["hand-out"](sample.handOut()).replace("></ul>", `>${sample.receipt}</ul>`),
    buttons: [{ action: "give", label: localize("MQL.HandOut.Give"), icon: "fa-solid fa-gift", default: true },
      { action: "cancel", label: localize("MQL.HandOut.Later"), icon: "fa-solid fa-xmark", type: "button" }]
  }),
  paste: () => dialog({
    classes: ["mql-paste-dialog", "mql-ui", "mb-gm"], title: localize("MQL.Paste.Title"), icon: "fa-solid fa-paste", width: 640,
    content: templates.paste(sample.paste()),
    buttons: [{ action: "ok", label: localize("MQL.Paste.Apply"), icon: "fa-solid fa-paste", default: true },
      { action: "cancel", label: "Cancel", icon: "fa-solid fa-xmark", type: "button" }]
  }),
  session: () => dialog({
    classes: ["mql-session-dialog", "mql-ui", "mb-gm"], title: localize("MQL.Session.StartTitle"), icon: "fa-solid fa-calendar-day", width: 460,
    content: templates.session(sample.session()).replace(/(mql-comes-back"[^>]*>)/, `$1${sample.comesBack}`),
    buttons: [{ action: "ok", label: localize("MQL.Session.Start").replace("{n}", 6), icon: "fa-solid fa-play", default: true },
      { action: "cancel", label: "Cancel", icon: "fa-solid fa-xmark", type: "button" }]
  }),
  board: gm => app({
    classes: ["mql-group-board", "mql-ui"], title: localize("MQL.Group.Title"), icon: "fa-solid fa-diagram-project", width: 1000, height: 700,
    content: (context => part(templates["group-board-head"](context), "head") + part(templates["group-board"](context), "board")
      + part(templates["group-board-drawer"](context), "drawer"))(sample.groupBoard(gm))
  }),
  // Not a window: the tracker sits in Foundry's right column, next to a stand-in for the sidebar.
  tracker: () => `<section class="pv-ui-right"><div id="interface"><div id="ui-right-column-1">`
    + `<aside id="mql-tracker" class="mql-ui mql-tracker">${part(templates.tracker(sample.tracker()), "tracker")}</aside>`
    + `<div class="pv-chat">chat notifications</div></div></div><div class="pv-sidebar">sidebar</div></section>`,
  trackerChanges: () => `<section class="pv-ui-right"><div id="interface"><div id="ui-right-column-1">`
    + `<aside id="mql-tracker" class="mql-ui mql-tracker">${part(templates.tracker(sample.tracker({ changes: true })), "tracker")}</aside>`
    + `<div class="pv-chat">chat notifications</div></div></div><div class="pv-sidebar">sidebar</div></section>`,
  trackerCollapsed: () => `<section class="pv-ui-right"><div id="interface"><div id="ui-right-column-1">`
    + `<aside id="mql-tracker" class="mql-ui mql-tracker">${part(templates.tracker(sample.tracker({ collapsed: true })), "tracker")}</aside>`
    + `<div class="pv-chat">chat notifications</div></div></div><div class="pv-sidebar">sidebar</div></section>`,
  trackerEmpty: () => `<section class="pv-ui-right"><div id="interface"><div id="ui-right-column-1">`
    + `<aside id="mql-tracker" class="mql-ui mql-tracker">${part(templates.tracker({ quests: [] }), "tracker")}</aside>`
    + `<div class="pv-chat">chat notifications</div></div></div><div class="pv-sidebar">sidebar</div></section>`,
  delete: () => dialog({
    classes: ["mql-ui", "mb-gm"], title: localize("MQL.View.DeleteTitle"), icon: "fa-solid fa-trash", width: 460,
    content: askHtml({ img: sample.PORTRAIT, question: localize("MQL.View.DeleteConfirm").replace("{name}", esc("Die stumme Bake")), note: localize("MQL.View.DeleteNote") }),
    buttons: [{ action: "yes", label: localize("MQL.View.DeleteTitle"), icon: "fa-solid fa-trash" },
      { action: "no", label: "Cancel", icon: "fa-solid fa-xmark", type: "button", default: true }]
  }),
  deleteSetOff: () => dialog({
    classes: ["mql-ui", "mb-gm"], title: localize("MQL.Delete.Title.clue"), icon: "fa-solid fa-trash", width: 660,
    content: askHtml({ question: localize("MQL.Delete.Lead.clue"), body: `<div class="mql-set-off"><h3>${localize("MQL.Delete.SetOff")}</h3><ul>`
      + `${sample.setOff.map(([what, text]) => `<li><small>${esc(what)}</small>${esc(text)}</li>`).join("")}</ul></div>` }),
    buttons: [{ action: "back", label: localize("MQL.Delete.Back"), icon: "fa-solid fa-rotate-left" },
      { action: "keep", label: localize("MQL.Delete.Keep"), icon: "fa-solid fa-trash", type: "button" },
      { action: "cancel", label: "Cancel", icon: "fa-solid fa-xmark", type: "button", default: true }]
  })
};

/** The Group Board's cards, as group-board.mjs adds them; moves stay in the page. */
function fillGroupBoard() {
  const surface = stage.querySelector(".mql-gb-surface");
  if (!surface) return;
  const labels = { remove: localize("MQL.Group.Remove"), placeholder: localize("MQL.Group.NotePlaceholder"), connect: localize("MQL.Group.Connect") };
  for (const card of sample.boardCards) {
    const el = cardElement(card, { editable: true, labels });
    surface.append(el);
    const text = el.querySelector(".mql-gb-text");
    if (text) fitText(text);
  }
  // Strings live in the page only: connect and cut change this list.
  let strings = sample.boardStrings.map(string => ({ ...string }));
  const ids = () => new Set([...surface.querySelectorAll(".mql-gb-card")].map(el => el.dataset.id));
  const draw = () => drawTraces(surface, liveStrings(strings, ids()), { editable: true, cut: localize("MQL.Group.Cut") });
  stylesLoaded.then(draw);
  surface.addEventListener("input", e => {
    if (!e.target.matches(".mql-gb-text")) return;
    fitText(e.target);
    draw();
  });
  surface.addEventListener("click", e => {
    const trace = e.target.closest(".mql-gb-string-hit");
    if (!trace) return;
    strings = strings.filter(string => string.id !== trace.closest(".mql-gb-string").dataset.id);
    draw();
  });
  enableDragging(surface, { onDrop: (id, x, y) => console.log("move", id, x, y), onMove: draw });
  enableConnecting(surface, {
    onConnect: (from, to) => {
      if (strings.some(string => stringKey(string.from, string.to) === stringKey(from, to))) return;
      strings.push({ id: `s${Date.now()}`, from, to });
      draw();
    }
  });
  enableHighlight(surface);
  const viewport = stage.querySelector(".mql-gb-viewport");
  enablePanning(viewport, surface);
  enableZoom(viewport, surface, stage.querySelector(".mql-gb-zoombar"), { zoom: 1, onZoom: zoom => console.log("zoom", zoom) });
}

/* ---------- Controls ---------- */

const params = new URLSearchParams(location.search);
const state = { window: params.get("window") ?? "log", view: params.get("view") ?? "gm" };
const stage = document.getElementById("pv-stage");

// Quest tabs switch in place, like in Foundry.
stage.addEventListener("click", event => {
  const button = event.target.closest("[data-mql-tab]");
  if (!button) return;
  // Quest view: the article; edit window: the whole window (the tabs are a part of their own).
  const quest = button.closest(".mql-quest") ?? button.closest(".application");
  for (const b of quest.querySelectorAll("[data-mql-tab]")) {
    b.classList.toggle("is-active", b === button);
    b.setAttribute("aria-selected", String(b === button));
  }
  for (const panel of quest.querySelectorAll("[data-mql-panel]")) panel.hidden = panel.dataset.mqlPanel !== button.dataset.mqlTab;
});

function render() {
  stage.innerHTML = WINDOWS[state.window](state.view === "gm");
  showBoards(stage);
  fillGroupBoard();
  for (const group of document.querySelectorAll(".pv-group")) {
    for (const b of group.querySelectorAll("button")) b.setAttribute("aria-pressed", String(state[group.dataset.group] === b.dataset.value));
  }
  const url = new URL(location.href);
  url.searchParams.set("window", state.window);
  url.searchParams.set("view", state.view);
  history.replaceState(null, "", url);
}

for (const group of document.querySelectorAll(".pv-group")) {
  group.addEventListener("click", event => {
    const button = event.target.closest("button[data-value]");
    if (!button) return;
    state[group.dataset.group] = button.dataset.value;
    render();
  });
}
document.getElementById("pv-glow").addEventListener("click", () => {
  const card = stage.querySelector(".mql-card-clue[data-id='k2']");
  if (!card) return;
  card.classList.remove("mql-new");
  void card.offsetWidth; // restart the animation
  card.classList.add("mql-new");
});
stage.addEventListener("submit", event => event.preventDefault());

render();
