/**
 * Group Board: the cards on the surface, dragging them, and dragging the board around.
 *
 * Plain DOM, no Foundry - the preview page in tools/preview uses this file too.
 * The window (group-board.mjs) saves what happens here; other players' changes come back
 * through updateCard().
 *
 * Markup (see templates/group-board.hbs):
 *   .mql-gb-stage
 *     .mql-gb-viewport               scrolls
 *       .mql-gb-zoom                 takes the zoomed board's size, so the view scrolls right
 *         .mql-gb-surface            the board, BOARD_SIZE pixels, scaled by the zoom
 *           svg.mql-gb-strings       traces between the cards' pins, below the cards
 *             g.mql-gb-string-set > g.mql-gb-string    one per string
 *             g.mql-gb-string-draft  the trace being drawn right now
 *           .mql-card.mql-gb-card    one per card, placed with left/top
 *             .mql-pin               the card's connector
 *     .mql-gb-zoombar                zoom out, the zoom (back to 100 %), zoom in
 *
 * Card positions are board pixels whatever the zoom; scaleOf() turns screen pixels into them.
 */
import { CARD_WIDTH } from "./constants.mjs";
import { placeCard, routeBetween, chamferPath, segmentsOf, clampZoom, canZoom, zoomStep, wheelZoom, zoomLabel } from "./group-logic.mjs";

const SVG = "http://www.w3.org/2000/svg";

/** Things inside a card that are used, not grabbed (the pin draws a trace instead). */
const NO_GRAB = "textarea, input, button, a, [contenteditable], .mql-pin";

/** How far the pointer must move before a press becomes a drag (screen pixels). */
const DRAG_START = 4;

/** Screen pixels per CSS pixel of an element: Foundry may scale a whole window, the board has its zoom too. */
export function scaleOf(element) {
  return element.getBoundingClientRect().width / element.offsetWidth || 1;
}

/** Let a note's text field grow with its text - for browsers that can't do it in CSS yet (field-sizing). */
export function fitText(field) {
  if (CSS.supports("field-sizing", "content")) return;
  field.style.height = "auto";
  field.style.height = `${field.scrollHeight}px`;
}

/** An icon element (decorative). */
function icon(className) {
  const i = document.createElement("i");
  i.className = className;
  i.inert = true;
  return i;
}

/**
 * A link on a card: opens what it points to (the window decides how), or just its name
 * when this user may not open it.
 * @param {{uuid: string, name: string, icon: string, canOpen: boolean}} link
 * @param {string} open   what to open: "link" or "quest"
 */
function linkElement(link, open, className = "mql-link") {
  const el = document.createElement(link.canOpen ? "a" : "span");
  el.className = className;
  if (link.canOpen) {
    el.dataset.open = open;
    el.dataset.uuid = link.uuid;
  }
  const name = document.createElement("span");
  name.textContent = link.name || "?";
  el.append(icon(link.icon), name);
  return el;
}

/**
 * The inside of a clue, conclusion or link card, from the window's view data:
 *   clue, conclusion  text, its link, the quest it belongs to
 *   link  portrait (actors, items) and name
 */
function fillBody(body, card) {
  const parts = [];
  if (card.kind === "link") {
    if (card.img) {
      const img = document.createElement("img");
      img.className = "mql-gb-portrait";
      img.src = card.img;
      img.alt = "";
      img.draggable = false;
      parts.push(img);
    }
    if (card.link) parts.push(linkElement(card.link, "link", "mql-gb-name"));
  } else {
    if (card.text) {
      const text = document.createElement("p");
      text.className = "mql-gb-clue-text";
      text.textContent = card.text;
      parts.push(text);
    }
    if (card.link) parts.push(linkElement(card.link, "link"));
    if (card.quest) parts.push(linkElement({ ...card.quest, icon: "fa-solid fa-list-check" }, "quest", "mql-gb-quest"));
  }
  body.replaceChildren(...parts);
}

/**
 * A new card element.
 * @param {{id: string, kind: string, x: number, y: number, head: string, text?: string,
 *          look?: string, img?: string, link?: object, quest?: object}} card   the window's view data;
 *          look: what a link card stands for (linkKind)
 * @param {{editable: boolean, labels: {remove: string, placeholder: string, connect: string}}} options
 */
export function cardElement(card, { editable, labels }) {
  const el = document.createElement("div");
  el.className = `mql-card mql-gb-card mql-gb-${card.kind}`;
  if (card.look) el.classList.add(card.look === "quest" ? "mql-gb-quest-folder" : `mql-gb-${card.look}`);
  el.dataset.id = card.id;
  el.style.width = `${CARD_WIDTH}px`;

  const pin = document.createElement("span");
  pin.className = "mql-pin";
  if (editable) pin.dataset.tooltip = labels.connect;

  const head = document.createElement("div");
  head.className = "mql-gb-card-head";
  const label = document.createElement("span");
  label.className = "mql-card-label";
  head.append(label);
  if (editable) {
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "mql-gb-remove";
    remove.dataset.tooltip = labels.remove;
    remove.setAttribute("aria-label", labels.remove);
    remove.append(icon("fa-solid fa-xmark"));
    head.append(remove);
  }
  el.append(pin, head);

  if (card.kind === "note") {
    const text = document.createElement("textarea");
    text.className = "mql-gb-text";
    text.rows = 2;
    text.placeholder = labels.placeholder;
    text.readOnly = !editable;
    text.spellcheck = false;
    el.append(text);
  } else {
    const body = document.createElement("div");
    body.className = "mql-gb-body";
    el.append(body);
  }
  updateCard(el, card);
  return el;
}

/**
 * Show a card's current data. Leaves alone what this user is busy with:
 * the position of a card being dragged, the text of a note being written.
 */
export function updateCard(el, card) {
  el.classList.toggle("is-faded", Boolean(card.faded));
  el.classList.toggle("is-away", Boolean(card.away));
  if (!el.classList.contains("is-dragging")) {
    el.style.left = `${card.x}px`;
    el.style.top = `${card.y}px`;
  }
  const label = el.querySelector(".mql-card-label");
  if (label) label.textContent = card.head ?? "";
  const text = el.querySelector(".mql-gb-text");
  if (text && text !== document.activeElement && text.value !== (card.text ?? "")) {
    text.value = card.text ?? "";
    if (text.isConnected) fitText(text);
  }
  const body = el.querySelector(".mql-gb-body");
  if (body) fillBody(body, card);
}

/**
 * Scroll a card into the middle of the view and let it light up for a moment.
 * @param {HTMLElement} viewport
 * @param {HTMLElement} card
 */
export function showCard(viewport, card) {
  const view = viewport.getBoundingClientRect();
  const box = card.getBoundingClientRect();
  const scale = scaleOf(viewport);
  viewport.scrollTo({
    left: viewport.scrollLeft + (box.left + box.width / 2 - view.left) / scale - viewport.clientLeft - viewport.clientWidth / 2,
    top: viewport.scrollTop + (box.top + box.height / 2 - view.top) / scale - viewport.clientTop - viewport.clientHeight / 2,
    behavior: "smooth"
  });
  card.classList.remove("mql-gb-flash");
  void card.offsetWidth; // restart the animation
  card.classList.add("mql-gb-flash");
}

/**
 * Drag cards with the mouse (or a finger). Cards snap to the grid and stay on the board.
 * @param {HTMLElement} surface
 * @param {{onDrop: (id: string, x: number, y: number) => void, onMove?: (card: HTMLElement) => void}} handlers
 */
export function enableDragging(surface, { onDrop, onMove }) {
  let top = 10;
  surface.addEventListener("pointerdown", event => {
    if (event.button !== 0) return;
    const card = event.target.closest(".mql-gb-card");
    if (!card || event.target.closest(NO_GRAB)) return;
    event.preventDefault();
    event.stopPropagation();

    const scale = scaleOf(surface);
    const start = { x: event.clientX, y: event.clientY, left: card.offsetLeft, top: card.offsetTop };
    const board = { width: surface.offsetWidth, height: surface.offsetHeight };
    let spot = null;
    card.style.zIndex = String(++top);
    card.setPointerCapture(event.pointerId);

    const move = e => {
      const dx = (e.clientX - start.x) / scale;
      const dy = (e.clientY - start.y) / scale;
      if (!spot && Math.hypot(dx, dy) * scale < DRAG_START) return;
      card.classList.add("is-dragging");
      spot = placeCard(start.left + dx, start.top + dy, { width: card.offsetWidth, height: card.offsetHeight }, board);
      card.style.left = `${spot.x}px`;
      card.style.top = `${spot.y}px`;
      onMove?.(card);
    };
    const end = () => {
      card.removeEventListener("pointermove", move);
      card.removeEventListener("pointerup", end);
      card.removeEventListener("pointercancel", end);
      card.classList.remove("is-dragging");
      if (spot && (spot.x !== start.left || spot.y !== start.top)) onDrop(card.dataset.id, spot.x, spot.y);
    };
    card.addEventListener("pointermove", move);
    card.addEventListener("pointerup", end);
    card.addEventListener("pointercancel", end);
  });
}

/**
 * Drag the empty board to look around (the viewport scrolls).
 * @param {HTMLElement} viewport
 * @param {HTMLElement} surface
 */
export function enablePanning(viewport, surface) {
  surface.addEventListener("pointerdown", event => {
    if (event.button !== 0 || event.target.closest(".mql-gb-card, .mql-gb-string-hit")) return;
    event.preventDefault();
    const scale = scaleOf(viewport); // the view scrolls in its own pixels, not the zoomed board's
    const start = { x: event.clientX, y: event.clientY, left: viewport.scrollLeft, top: viewport.scrollTop };
    surface.setPointerCapture(event.pointerId);
    surface.classList.add("is-panning");
    const move = e => {
      viewport.scrollLeft = start.left - (e.clientX - start.x) / scale;
      viewport.scrollTop = start.top - (e.clientY - start.y) / scale;
    };
    const end = () => {
      surface.removeEventListener("pointermove", move);
      surface.removeEventListener("pointerup", end);
      surface.removeEventListener("pointercancel", end);
      surface.classList.remove("is-panning");
    };
    surface.addEventListener("pointermove", move);
    surface.addEventListener("pointerup", end);
    surface.addEventListener("pointercancel", end);
  });
}

/* ---------- Zoom ---------- */

/** The board's zoom right now (1 = 100 %). */
export function zoomOf(surface) {
  return clampZoom(surface.dataset.scale ?? 1);
}

/** Show the board at a zoom: the surface is scaled, the box around it takes the scaled size. */
function setZoom(surface, zoom) {
  surface.dataset.scale = String(zoom);
  surface.style.transform = `scale(${zoom})`;
  const box = surface.parentElement;
  box.style.width = `${surface.offsetWidth * zoom}px`;
  box.style.height = `${surface.offsetHeight * zoom}px`;
}

/** The middle of what the view shows, in screen pixels. */
function viewMiddle(viewport) {
  const rect = viewport.getBoundingClientRect();
  const scale = scaleOf(viewport);
  return {
    x: rect.left + (viewport.clientLeft + viewport.clientWidth / 2) * scale,
    y: rect.top + (viewport.clientTop + viewport.clientHeight / 2) * scale
  };
}

/** The board point in the middle of the view (board pixels): where new cards go. */
export function viewCentre(viewport, surface) {
  const middle = viewMiddle(viewport);
  const rect = surface.getBoundingClientRect();
  const scale = scaleOf(surface);
  return { x: (middle.x - rect.left) / scale, y: (middle.y - rect.top) / scale };
}

/** Zoom, and keep the board point under a screen point (the pointer, or the view's middle) where it is. */
function zoomAt(viewport, surface, zoom, point = viewMiddle(viewport)) {
  const before = surface.getBoundingClientRect();
  const scale = scaleOf(surface);
  const x = (point.x - before.left) / scale;
  const y = (point.y - before.top) / scale;
  setZoom(surface, zoom);
  const after = surface.getBoundingClientRect();
  const next = scaleOf(surface);
  const view = scaleOf(viewport);
  viewport.scrollLeft += (after.left + x * next - point.x) / view;
  viewport.scrollTop += (after.top + y * next - point.y) / view;
}

/**
 * Zoom with the mouse wheel (around the pointer) and the bar's buttons: [data-zoom] "out",
 * "reset" (back to 100 %) and "in".
 * @param {HTMLElement} viewport
 * @param {HTMLElement} surface
 * @param {HTMLElement|null} bar
 * @param {{zoom?: number, onZoom?: (zoom: number) => void}} [options]   zoom: to start with
 */
export function enableZoom(viewport, surface, bar, { zoom = 1, onZoom } = {}) {
  const show = z => {
    const level = bar?.querySelector(".mql-gb-zoom-level");
    if (level) level.textContent = zoomLabel(z);
    for (const button of bar?.querySelectorAll("[data-zoom='in'], [data-zoom='out']") ?? []) {
      button.disabled = !canZoom(z, button.dataset.zoom === "in" ? 1 : -1);
    }
  };
  const go = (z, point) => {
    z = clampZoom(z);
    if (z === zoomOf(surface)) return;
    zoomAt(viewport, surface, z, point);
    show(z);
    onZoom?.(z);
  };
  setZoom(surface, clampZoom(zoom));
  show(zoomOf(surface));

  viewport.addEventListener("wheel", event => {
    if (!event.deltaY) return; // sideways: let the view scroll
    event.preventDefault();
    const pixels = event.deltaMode === 1 ? 33 : event.deltaMode === 2 ? 100 : 1;
    go(wheelZoom(zoomOf(surface), event.deltaY * pixels), { x: event.clientX, y: event.clientY });
  }, { passive: false });
  bar?.addEventListener("click", event => {
    const button = event.target.closest("[data-zoom]");
    if (!button) return;
    const z = zoomOf(surface);
    if (button.dataset.zoom === "reset") go(1);
    else go(zoomStep(z, button.dataset.zoom === "in" ? 1 : -1));
  });
}

/* ---------- Traces between cards ---------- */

/** A group inside the traces' svg, made the first time it is needed. */
function layer(svg, className) {
  let g = svg.querySelector(`:scope > g.${className}`);
  if (!g) {
    g = document.createElementNS(SVG, "g");
    g.setAttribute("class", className);
    svg.append(g);
  }
  return g;
}

function svgPath(d, className) {
  const path = document.createElementNS(SVG, "path");
  path.setAttribute("d", d);
  path.setAttribute("class", className);
  return path;
}

/** The middle of a card's pin, in board pixels (left/top are board pixels, whatever the zoom). */
export function pinPoint(card) {
  const pin = card.querySelector(":scope > .mql-pin");
  return {
    x: card.offsetLeft + card.offsetWidth / 2,
    y: card.offsetTop + (pin ? card.clientTop + pin.offsetTop + pin.offsetHeight / 2 : 0)
  };
}

/** Where traces meet a card (its pin, its lower edge) and the box they keep away from (board pixels). */
function anchorOf(card) {
  const pin = pinPoint(card);
  const left = card.offsetLeft;
  const bottom = card.offsetTop + card.offsetHeight;
  return { x: pin.x, top: pin.y, bottom, box: { left, top: card.offsetTop, right: left + card.offsetWidth, bottom } };
}

/** Light up the traces of one card (the one under the pointer), or none. */
function lightTraces(surface) {
  const id = surface.dataset.lit;
  for (const g of surface.querySelectorAll(".mql-gb-string")) {
    g.classList.toggle("is-lit", Boolean(id) && (g.dataset.from === id || g.dataset.to === id));
  }
}

/**
 * Draw the traces between the cards, from pin to pin.
 * @param {HTMLElement} surface
 * @param {{id: string, from: string, to: string}[]} strings   see liveStrings()
 * @param {{editable?: boolean, cut?: string}} [options]   editable: traces can be clicked to cut them
 */
export function drawTraces(surface, strings, { editable = false, cut = "" } = {}) {
  const svg = surface.querySelector(":scope > .mql-gb-strings");
  if (!svg) return;
  svg.setAttribute("viewBox", `0 0 ${surface.offsetWidth} ${surface.offsetHeight}`);
  svg.setAttribute("width", surface.offsetWidth);
  svg.setAttribute("height", surface.offsetHeight);
  const cards = new Map([...surface.querySelectorAll(":scope > .mql-gb-card")].map(el => [el.dataset.id, anchorOf(el)]));
  const boxes = [...cards.values()].map(card => card.box);
  const taken = []; // traces keep off the ones drawn before them
  const traces = [];
  for (const string of strings) {
    const a = cards.get(string.from);
    const b = cards.get(string.to);
    if (!a || !b) continue;
    const way = routeBetween(a, b, boxes, taken);
    taken.push(...segmentsOf(way));
    const d = chamferPath(way);
    const g = document.createElementNS(SVG, "g");
    g.setAttribute("class", "mql-gb-string");
    Object.assign(g.dataset, { id: string.id, from: string.from, to: string.to });
    if (editable) {
      // A wide, invisible line to click on.
      const hit = svgPath(d, "mql-gb-string-hit");
      hit.dataset.tooltip = cut;
      hit.dataset.tooltipDirection = "UP";
      g.append(hit);
    }
    g.append(svgPath(d, "mql-string-glow"), svgPath(d, "mql-string"));
    traces.push(g);
  }
  layer(svg, "mql-gb-string-set").replaceChildren(...traces);
  lightTraces(surface);
}

/** The traces of the card under the pointer light up. */
export function enableHighlight(surface) {
  surface.addEventListener("pointerover", event => {
    const id = event.target.closest?.(".mql-gb-card")?.dataset.id ?? "";
    if ((surface.dataset.lit ?? "") === id) return;
    surface.dataset.lit = id;
    lightTraces(surface);
  });
  surface.addEventListener("pointerleave", () => {
    surface.dataset.lit = "";
    lightTraces(surface);
  });
}

/**
 * Connect two cards: drag from one card's pin onto another card. Escape cancels.
 * @param {HTMLElement} surface
 * @param {{onConnect: (from: string, to: string) => void}} handlers
 */
export function enableConnecting(surface, { onConnect }) {
  surface.addEventListener("pointerdown", event => {
    if (event.button !== 0) return;
    const pin = event.target.closest(".mql-gb-card > .mql-pin");
    if (!pin || !surface.contains(pin)) return;
    event.preventDefault();
    event.stopPropagation();

    const card = pin.parentElement;
    const svg = surface.querySelector(":scope > .mql-gb-strings");
    const start = pinPoint(card);
    const draft = svgPath(`M ${start.x} ${start.y}`, "mql-gb-draft");
    layer(svg, "mql-gb-string-draft").replaceChildren(draft);
    let target = null;
    card.classList.add("is-connect-source");
    pin.setPointerCapture(event.pointerId);

    const move = e => {
      const rect = surface.getBoundingClientRect();
      const scale = scaleOf(surface);
      const x = Math.round((e.clientX - rect.left) / scale);
      const y = Math.round((e.clientY - rect.top) / scale);
      draft.setAttribute("d", `M ${start.x} ${start.y} L ${x} ${y}`);
      const over = document.elementFromPoint(e.clientX, e.clientY)?.closest(".mql-gb-card");
      const next = over && over !== card && surface.contains(over) ? over : null;
      if (next === target) return;
      target?.classList.remove("is-connect-target");
      next?.classList.add("is-connect-target");
      target = next;
    };
    const finish = connect => {
      pin.removeEventListener("pointermove", move);
      pin.removeEventListener("pointerup", up);
      pin.removeEventListener("pointercancel", cancel);
      document.removeEventListener("keydown", escape, true);
      if (pin.hasPointerCapture(event.pointerId)) pin.releasePointerCapture(event.pointerId);
      draft.remove();
      card.classList.remove("is-connect-source");
      target?.classList.remove("is-connect-target");
      if (connect && target) onConnect(card.dataset.id, target.dataset.id);
    };
    const up = () => finish(true);
    const cancel = () => finish(false);
    const escape = e => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      finish(false);
    };
    pin.addEventListener("pointermove", move);
    pin.addEventListener("pointerup", up);
    pin.addEventListener("pointercancel", cancel);
    document.addEventListener("keydown", escape, true);
  });
}
