/**
 * Look preview: renders the module's real templates with example data (sample.mjs) inside
 * Foundry-like window frames, with Foundry's own stylesheet (copied from the server into
 * ./foundry, not in git) and the module's stylesheets in module.json order.
 * Handlebars comes from cdnjs (index.html); the helpers below stand in for Foundry's.
 */
import { showBoards } from "../../scripts/board.mjs";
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
Handlebars.registerHelper("formField", (field, options) => {
  const { value = "", elementType, stacked, classes = "" } = options.hash;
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
  const cls = ["form-group", stacked ? "stacked" : "", classes].filter(Boolean).join(" ");
  const hint = field.hint ? `<p class="hint">${esc(field.hint)}</p>` : "";
  return new Handlebars.SafeString(`<div class="${cls}"><label>${esc(field.label)}</label><div class="form-fields">${input}</div>${hint}</div>`);
});

const templates = {};
for (const name of ["quest-log", "quest-view", "quest-edit", "follow-ups", "secret", "hand-out", "paste", "session"]) {
  templates[name] = Handlebars.compile(await fetch(`${ROOT}/templates/${name}.hbs`).then(r => r.text()));
}
Handlebars.registerPartial("modules/motherboard-quest-log/templates/quest-view.hbs", templates["quest-view"]);

/** The module's stylesheets, in the order module.json lists them. */
const manifest = await fetch(`${ROOT}/module.json`).then(r => r.json());
for (const href of manifest.styles) {
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = `${ROOT}/${href}?v=${Date.now()}`;
  document.head.append(link);
}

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
  const footer = buttons.map((b, i) => `<button type="${b.type ?? "submit"}" data-action="${b.action}" class="" ${i === 0 ? "autofocus" : ""}>`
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
    classes: ["mql-quest-log", "mql-ui"], title: "Quest Log", icon: "fa-solid fa-list-check", width: 860, height: 640,
    content: part(templates["quest-log"](sample.questLog(gm)), "log")
  }),
  closed: gm => app({
    classes: ["mql-quest-log", "mql-ui"], title: "Quest Log", icon: "fa-solid fa-list-check", width: 860, height: 640,
    content: part(templates["quest-log"](sample.questLogClosed(gm)), "log")
  }),
  edit: () => app({
    tag: "form", classes: ["sheet", "journal-sheet", "journal-entry-page", "mql-sheet"],
    title: "Quest: Die stumme Bake", icon: "fa-solid fa-list-check", width: 720, height: 820,
    content: `<header class="journal-header" data-application-part="header">
        <input type="text" name="name" class="title" value="Die stumme Bake" placeholder="Page Title">
      </header>`
      + part(templates["quest-edit"](sample.questEdit()), "content", ["standard-form", "scrollable"])
      + `<footer class="form-footer journal-footer flexrow" data-application-part="footer">
        <button type="submit"><i class="fa-solid fa-floppy-disk" inert></i><label>Save Changes</label></button>
      </footer>`
  }),
  followUps: () => app({
    classes: ["mql-follow-ups-window"], title: localize("MQL.FollowUp.Title"), icon: "fa-solid fa-bell", width: 520, height: 560,
    content: part(templates["follow-ups"](sample.followUps()), "body")
  }),
  secret: () => app({
    classes: ["mql-secret"], title: localize("MQL.Secret.Name"), icon: "fa-solid fa-key", width: 520,
    content: part(templates.secret(sample.secret()), "content")
  }),
  handOut: () => dialog({
    classes: ["mql-hand-out"], title: "Hand out rewards: Die stumme Bake", icon: "fa-solid fa-gift", width: 460,
    content: templates["hand-out"](sample.handOut()),
    buttons: [{ action: "ok", label: localize("MQL.HandOut.Give"), icon: "fa-solid fa-gift" }]
  }),
  paste: () => dialog({
    classes: ["mql-paste-dialog"], title: localize("MQL.Paste.Title"), icon: "fa-solid fa-paste", width: 620,
    content: templates.paste({}),
    buttons: [{ action: "ok", label: localize("MQL.Paste.Apply"), icon: "fa-solid fa-paste" }]
  }),
  session: () => dialog({
    classes: ["mql-session-dialog"], title: localize("MQL.Session.StartTitle"), icon: "fa-solid fa-calendar-day", width: 380,
    content: templates.session(sample.session()),
    buttons: [{ action: "ok", label: localize("MQL.Session.Start"), icon: "fa-solid fa-play" },
      { action: "cancel", label: "Cancel", icon: "fa-solid fa-xmark" }]
  }),
  delete: () => dialog({
    classes: [], title: localize("MQL.View.DeleteTitle"), icon: "fa-solid fa-trash", width: 400,
    content: `<p>${esc(localize("MQL.View.DeleteConfirm").replace("{name}", "Die stumme Bake"))}</p>`,
    buttons: [{ action: "yes", label: "Yes", icon: "fa-solid fa-check" }, { action: "no", label: "No", icon: "fa-solid fa-xmark" }]
  })
};

/* ---------- Controls ---------- */

const params = new URLSearchParams(location.search);
const state = { window: params.get("window") ?? "log", view: params.get("view") ?? "gm" };
const stage = document.getElementById("pv-stage");

function render() {
  stage.innerHTML = WINDOWS[state.window](state.view === "gm");
  showBoards(stage);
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
