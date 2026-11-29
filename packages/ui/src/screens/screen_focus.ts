/**
 * Focus rules of the Screen Stack (M05 contract §11.2 step 5, §11.5): which focus a Screen may
 * take ("inside this Game"), Tab containment in the top modal Screen, the recovery check of each
 * flush, and the focus ring helper. Pure functions over the structural DOM types.
 *
 * @module
 */

import type { UiBaseElement, UiDocument, UiElement } from "../dom/ui_dom.ts";

/** The class navigation adds on keyboard and gamepad focus moves (§4.3). */
export const FOCUS_RING_CLASS = "toy-focus-ring";

/** Elements Tab can reach (filtered by tabIndex >= 0, not disabled, not inert, not hidden). */
const TABBABLE =
  "button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]";

/** True when the element or an ancestor is inert. */
export function isInert(element: UiBaseElement | null): boolean {
  let node = element as (UiBaseElement & { inert?: boolean }) | null;
  while (node !== null) {
    if (node.inert === true) return true;
    node = node.parentElement;
  }
  return false;
}

/**
 * The Game's container for the "inside this Game" rule: the Overlay root's parent (the container
 * of M01), or the root itself when that parent is the page body (headless fake roots).
 */
export function gameContainer(root: UiElement, document: UiDocument): UiBaseElement {
  const parent = root.parentElement;
  return parent === null || parent === document.body ? root : parent;
}

/**
 * True when a Screen may move focus: the focused element is inside this Game's container, is the
 * body (or nothing), or is a canvas. Otherwise (an editor field, a host-page input) focus stays.
 */
export function mayTakeFocus(
  document: UiDocument,
  container: UiBaseElement,
  active: UiBaseElement | null,
): boolean {
  if (active === null || active === document.body || !active.isConnected) return true;
  return active.tagName.toUpperCase() === "CANVAS" || container.contains(active);
}

/**
 * True when the flush must re-focus the top modal Screen: focus is lost (disconnected or body)
 * or sits outside the top Screen and the dev layer while it is still inside this Game.
 */
export function needsFocusRecovery(
  document: UiDocument,
  container: UiBaseElement,
  screenRoot: UiElement,
  devLayer: UiElement | null,
  active: UiBaseElement | null,
): boolean {
  if (active === null || active === document.body || !active.isConnected) return true;
  if (screenRoot.contains(active)) return false;
  if (devLayer !== null && devLayer.contains(active)) return false;
  return mayTakeFocus(document, container, active);
}

/** The tabbable elements of `root` in DOM order. */
export function tabbables(root: UiElement): UiElement[] {
  return Array.from(root.querySelectorAll(TABBABLE)).filter((element) =>
    element.tabIndex >= 0 && element.closest("[hidden]") === null && !isInert(element)
  );
}

/**
 * Tab containment (keydown on the Screen root): from the last tabbable element Tab wraps to the
 * first, Shift+Tab from the first to the last; `preventDefault` only at the ends.
 */
export function containTab(root: UiElement, document: UiDocument, event: KeyboardEvent): void {
  if (event.key !== "Tab" || event.altKey || event.ctrlKey || event.metaKey) return;
  const list = tabbables(root);
  if (list.length === 0) {
    event.preventDefault();
    return;
  }
  const active = document.activeElement;
  const first = list[0];
  const last = list[list.length - 1];
  if (event.shiftKey && (active === first || !root.contains(active))) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && (active === last || !root.contains(active))) {
    event.preventDefault();
    first.focus();
  }
}

/** Tracks the one element that carries the focus ring (per runtime). */
export class FocusRing {
  #element: UiElement | null = null;

  /** Focuses `element`, with the ring (and `focusVisible`) or without both. */
  focus(element: UiElement, ring: boolean): void {
    if (this.#element !== null && this.#element !== element) {
      this.#element.classList.remove(FOCUS_RING_CLASS);
      this.#element = null;
    }
    element.focus({ focusVisible: ring });
    if (ring) {
      element.classList.add(FOCUS_RING_CLASS);
      this.#element = element;
    } else {
      element.classList.remove(FOCUS_RING_CLASS);
    }
  }

  /** Removes the ring (pointer-initiated focus, blur). */
  clear(element?: UiBaseElement | null): void {
    if (this.#element === null) return;
    if (element !== undefined && element !== null && element !== this.#element) return;
    this.#element.classList.remove(FOCUS_RING_CLASS);
    this.#element = null;
  }
}
