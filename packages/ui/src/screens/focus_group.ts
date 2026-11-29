/**
 * Focus groups (UI-10, M05 contract §11.4): explicit groups of items with a roving tabindex,
 * moved by the menu Actions so keyboard arrows, D-pad and left stick share one path.
 *
 * Rules: the focused item has `tabindex="0"`, the others `-1`; clicking or tabbing to an item
 * updates the index (a `focusin` listener on the container); elements inside a
 * `[data-toy-focusable]` item, the Choice Stepper's arrow buttons (siblings of its slider inside
 * `.toy-stepper`) and items under `[hidden]` are never items; the item list is re-queried at most once per invalidation (the Screens part
 * invalidates every group once per flush and before navigation). A group starts at the item whose
 * `tabindex` attribute is `"0"` (how a dialog pre-selects its default action), else at the first.
 *
 * @module
 */

import type { UiBaseElement, UiElement } from "../dom/ui_dom.ts";

/** Options of host.focusGroup. */
export interface FocusGroupOptions {
  /** Default "vertical". "grid" moves by `columns`. */
  readonly orientation?: "vertical" | "horizontal" | "grid";
  /** Items per row of a "grid" (up/down move by this many). Default 1. */
  readonly columns?: number;
  /**
   * Wrap at the group's own ends. Default: true when the group is the Screen's only group and its
   * orientation is vertical or horizontal; false otherwise (several groups wrap at Screen level, §11.5).
   */
  readonly wrap?: boolean;
  /** Items: default "button:not([disabled]), input:not([disabled]), select:not([disabled]), a[href], [data-toy-focusable]". */
  readonly selector?: string;
}

/** A focus group. */
export interface FocusGroup {
  /** Current items (re-queried when the group's subtree changes, at most once per flush). */
  readonly items: readonly UiElement[];
  /** Index of the roving item (the one with `tabindex="0"`). */
  readonly index: number;
  /** The axis the menu directions move along (`grid`: both, by `columns`). */
  readonly orientation: "vertical" | "horizontal" | "grid";
  /** Focuses the first item. */
  focusFirst(): void;
  /** Focuses the item at `index` (clamped). */
  focusIndex(index: number): void;
  /**
   * Moves focus along the group's axis. False at an edge without wrap, and false for a direction
   * across the group's axis (left/right in a vertical group, up/down in a horizontal one), so
   * navigation can try the neighbouring group (§11.5).
   */
  move(direction: "up" | "down" | "left" | "right"): boolean;
  /**
   * Stops the group and removes it from its Screen's navigation (a group declared for content that
   * comes and goes, such as a conflict row, is disposed when that content leaves).
   */
  dispose(): void;
}

/** A menu direction. */
export type MenuDirection = "up" | "down" | "left" | "right";

/** The default item selector. */
export const FOCUS_GROUP_ITEMS =
  "button:not([disabled]), input:not([disabled]), select:not([disabled]), a[href], [data-toy-focusable]";

/** What a group needs from its Screen. */
export interface FocusGroupHooks {
  /** Whether the group wraps at its own ends now (the default depends on the Screen's group count). */
  wrap(): boolean;
  /** Focuses `item` (with or without the keyboard focus ring). */
  focus(item: UiElement, ring: boolean): void;
  /** Whether a Game's own focusFirst/focusIndex call shows the ring (false after pointer input). */
  ringForCalls(): boolean;
  /** Called once when the group is found empty (TAE9407). */
  empty(): void;
  /** An item of the group received focus (pointer, Tab or navigation). */
  selected(group: ScreenFocusGroup): void;
  /** The group was disposed: the Screen stops navigating it. */
  removed(group: ScreenFocusGroup): void;
}

/** The focus group implementation the Screens part creates (internal members for navigation). */
export class ScreenFocusGroup implements FocusGroup {
  readonly orientation: "vertical" | "horizontal" | "grid";
  readonly container: UiElement;
  readonly #columns: number;
  readonly #selector: string;
  readonly #hooks: FocusGroupHooks;
  #items: UiElement[] | null = null;
  #index = 0;
  #initialized = false;
  #warnedEmpty = false;
  #disposed = false;
  readonly #onFocusIn = (event: Event) => {
    const index = this.indexOf(event.target as UiBaseElement | null);
    if (index < 0) return;
    this.select(index);
    this.#hooks.selected(this);
  };

  constructor(container: UiElement, options: FocusGroupOptions, hooks: FocusGroupHooks) {
    this.container = container;
    this.orientation = options.orientation ?? "vertical";
    this.#columns = Math.max(1, Math.floor(options.columns ?? 1));
    this.#selector = options.selector ?? FOCUS_GROUP_ITEMS;
    this.#hooks = hooks;
    container.addEventListener("focusin", this.#onFocusIn);
  }

  get items(): readonly UiElement[] {
    if (this.#items === null) this.#items = this.#query();
    return this.#items;
  }

  get index(): number {
    return this.#index;
  }

  /** Drops the cached item list (re-queried on the next access). */
  invalidate(): void {
    this.#items = null;
  }

  /** Index of the item that is or contains `element`, or -1. */
  indexOf(element: UiBaseElement | null): number {
    if (element === null) return -1;
    const items = this.items;
    for (let i = 0; i < items.length; i++) {
      if (items[i] === element || items[i].contains(element)) return i;
    }
    return -1;
  }

  /** Makes `index` (clamped) the roving item without moving focus. */
  select(index: number): void {
    const items = this.items;
    if (items.length === 0) return;
    this.#index = Math.min(Math.max(0, index), items.length - 1);
    this.#applyRoving(items);
  }

  /** Focuses the item at `index` (clamped); false when the group is empty. */
  focusAt(index: number, ring: boolean): boolean {
    const items = this.items;
    if (items.length === 0) return false;
    this.select(index);
    this.#hooks.focus(items[this.#index], ring);
    return true;
  }

  /** Logs TAE9407 once when the group has no items now; true when it has some. */
  checkEmpty(): boolean {
    if (this.items.length > 0) return true;
    if (!this.#warnedEmpty) {
      this.#warnedEmpty = true;
      this.#hooks.empty();
    }
    return false;
  }

  focusFirst(): void {
    this.focusAt(0, this.#hooks.ringForCalls());
  }

  focusIndex(index: number): void {
    this.focusAt(index, this.#hooks.ringForCalls());
  }

  move(direction: MenuDirection): boolean {
    return this.moveWithRing(direction, this.#hooks.ringForCalls());
  }

  /** move() with an explicit ring choice (navigation always shows it). */
  moveWithRing(direction: MenuDirection, ring: boolean): boolean {
    const delta = this.#delta(direction);
    const count = this.items.length;
    if (delta === 0 || count === 0) return false;
    let next = this.#index + delta;
    if (next < 0 || next >= count) {
      if (!this.#hooks.wrap()) return false;
      next = ((next % count) + count) % count;
    }
    this.focusAt(next, ring);
    return true;
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.container.removeEventListener("focusin", this.#onFocusIn);
    this.#items = null;
    this.#hooks.removed(this);
  }

  #delta(direction: MenuDirection): number {
    if (this.orientation === "grid") {
      if (direction === "up") return -this.#columns;
      if (direction === "down") return this.#columns;
      return direction === "left" ? -1 : 1;
    }
    if (this.orientation === "vertical") {
      return direction === "up" ? -1 : direction === "down" ? 1 : 0;
    }
    return direction === "left" ? -1 : direction === "right" ? 1 : 0;
  }

  /** The roving tabindex: "0" on the current item, "-1" on the others (written only on change). */
  #applyRoving(items: readonly UiElement[]): void {
    for (let i = 0; i < items.length; i++) {
      const wanted = i === this.#index ? "0" : "-1";
      if (items[i].getAttribute("tabindex") !== wanted) items[i].setAttribute("tabindex", wanted);
    }
  }

  #query(): UiElement[] {
    const container = this.container;
    const found = Array.from(container.querySelectorAll(this.#selector));
    const items = found.filter((item) => {
      const outer = item.parentElement?.closest("[data-toy-focusable]") ?? null;
      if (outer !== null && outer !== container && container.contains(outer)) return false;
      // Inside a Choice Stepper only the slider is an item; its arrow buttons are siblings of it.
      if (!item.hasAttribute("data-toy-focusable") && item.closest(".toy-stepper") !== null) {
        return false;
      }
      const hidden = item.closest("[hidden]");
      return hidden === null || !container.contains(hidden);
    });
    if (!this.#initialized && items.length > 0) {
      this.#initialized = true;
      const preset = items.findIndex((item) => item.getAttribute("tabindex") === "0");
      this.#index = preset >= 0 ? preset : 0;
    }
    this.#index = Math.min(this.#index, Math.max(0, items.length - 1));
    this.#items = items;
    this.#applyRoving(items);
    return items;
  }
}
