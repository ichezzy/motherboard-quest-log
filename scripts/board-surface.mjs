/**
 * Group Board: the cards on the surface, dragging them, and dragging the board around.
 *
 * Plain DOM, no Foundry - the preview page in tools/preview uses this file too.
 * The window (group-board.mjs) saves what happens here; other players' changes come back
 * through updateCard().
 *
 * Markup (see templates/group-board.hbs):
 *   .mql-gb-viewport                 scrolls
 *     .mql-gb-surface                the board, BOARD_SIZE pixels
 *       svg.mql-gb-strings
 *       .mql-card.mql-gb-card        one per card, placed with left/top
 */
import { CARD_WIDTH } from "./constants.mjs";
import { placeCard } from "./group-logic.mjs";

/** Things inside a card that are used, not grabbed. */
const NO_GRAB = "textarea, input, button, a, [contenteditable]";

/** How far the pointer must move before a press becomes a drag (screen pixels). */
const DRAG_START = 4;

/** Screen pixels per board pixel: Foundry may scale a whole window. */
function scaleOf(surface) {
  return surface.getBoundingClientRect().width / surface.offsetWidth || 1;
}

/** Let a note's text field grow with its text. */
export function fitText(field) {
  field.style.height = "auto";
  field.style.height = `${field.scrollHeight}px`;
}

/**
 * A new card element.
 * @param {{id: string, kind: string, x: number, y: number, text?: string}} card
 * @param {{editable: boolean, labels: {kind: string, remove: string, placeholder: string}}} options
 */
export function cardElement(card, { editable, labels }) {
  const el = document.createElement("div");
  el.className = `mql-card mql-gb-card mql-gb-${card.kind}`;
  el.dataset.id = card.id;
  el.style.width = `${CARD_WIDTH}px`;

  const pin = document.createElement("span");
  pin.className = "mql-pin";

  const head = document.createElement("div");
  head.className = "mql-gb-card-head";
  const label = document.createElement("span");
  label.className = "mql-card-label";
  label.textContent = labels.kind;
  head.append(label);
  if (editable) {
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "mql-gb-remove";
    remove.dataset.tooltip = labels.remove;
    remove.setAttribute("aria-label", labels.remove);
    const icon = document.createElement("i");
    icon.className = "fa-solid fa-xmark";
    icon.inert = true;
    remove.append(icon);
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
  }
  updateCard(el, card);
  return el;
}

/**
 * Show a card's current data. Leaves alone what this user is busy with:
 * the position of a card being dragged, the text of a note being written.
 */
export function updateCard(el, card) {
  if (!el.classList.contains("is-dragging")) {
    el.style.left = `${card.x}px`;
    el.style.top = `${card.y}px`;
  }
  const text = el.querySelector(".mql-gb-text");
  if (text && text !== document.activeElement && text.value !== (card.text ?? "")) {
    text.value = card.text ?? "";
    if (text.isConnected) fitText(text);
  }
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
    if (event.button !== 0 || event.target.closest(".mql-gb-card")) return;
    event.preventDefault();
    const scale = scaleOf(surface);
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
