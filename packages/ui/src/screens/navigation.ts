/**
 * The body of System `ui.navigation` for the top modal Screen (UI-10, A11Y-06, M05 contract
 * §11.5; phase input, after `input.poll`): the menu Actions move focus with hold-to-repeat (first
 * repeat after 400 ms, then every 120 ms of real time by default; since M22 §13.5 settings v5
 * sets both through `MenuRepeat.setTiming`), cross focus groups at their edges with
 * Screen-level wrap, step value controls (range inputs, Choice Steppers) horizontally, click the
 * focused item on `menuConfirm` and go back on `menuBack`. Keyboard arrows, D-pad and left stick
 * share this one path through the menu Actions.
 *
 * @module
 */

import type { ActionName, Input } from "@toyart/input";
import type { UiBaseElement, UiDocument, UiElement } from "../dom/ui_dom.ts";
import type { MenuDirection, ScreenFocusGroup } from "./focus_group.ts";
import type { ScreenEntry } from "./screen_entry.ts";
import { valueControlStep } from "./value_controls.ts";

/** Seconds a direction is held before it repeats: the default of the setting (TUNED). */
export const NAV_REPEAT_DELAY_S = 0.4;
/** Seconds between repeats while held: the default of the setting (TUNED). */
export const NAV_REPEAT_INTERVAL_S = 0.12;
/** At most this many repeats per Frame (a long Frame never skips through a whole menu). */
const MAX_REPEATS_PER_FRAME = 4;

const DIRECTIONS: readonly (readonly [MenuDirection, ActionName])[] = [
  ["up", "menuUp"],
  ["down", "menuDown"],
  ["left", "menuLeft"],
  ["right", "menuRight"],
];

/** Hold-to-repeat state of the menu directions (one per runtime). */
export class MenuRepeat {
  #direction: MenuDirection | null = null;
  #action: ActionName | null = null;
  #heldFor = 0;
  #nextAt = NAV_REPEAT_DELAY_S;
  /** [0] delay, [1] interval, seconds (typed slots: no boxed numbers per Frame). */
  readonly #timing = new Float64Array([NAV_REPEAT_DELAY_S, NAV_REPEAT_INTERVAL_S]);
  /** The direction to move this Frame (null: none). */
  direction: MenuDirection | null = null;
  /** How many moves in `direction` this Frame (a press counts 1, repeats add more). */
  moves = 0;

  /**
   * Reads the menu Actions of this Frame (Frame view) and advances the repeat by
   * `frame.realDelta` (the frame, not the number: a fraction passed as an argument is boxed in code
   * V8 has not fully optimized yet).
   */
  update(input: Input, frame: { readonly realDelta: number }): void {
    this.direction = null;
    this.moves = 0;
    for (const [direction, action] of DIRECTIONS) {
      if (input.pressed(action)) {
        this.#direction = direction;
        this.#action = action;
        this.#heldFor = 0;
        this.#nextAt = this.#timing[0];
        this.direction = direction;
        this.moves = 1;
        return;
      }
    }
    if (this.#action === null || !input.held(this.#action)) {
      this.reset();
      return;
    }
    this.#heldFor += frame.realDelta;
    while (this.#heldFor + 1e-9 >= this.#nextAt && this.moves < MAX_REPEATS_PER_FRAME) {
      this.#nextAt += this.#timing[1];
      this.moves += 1;
    }
    if (this.moves > 0) this.direction = this.#direction;
  }

  /** The repeat delay and interval in seconds (settings v5 `menuRepeatDelayS` / `menuRepeatIntervalS`). */
  get delayS(): number {
    return this.#timing[0];
  }

  get intervalS(): number {
    return this.#timing[1];
  }

  /**
   * Sets the repeat delay and interval (seconds; non-finite or non-positive values keep the
   * defaults). A direction held now keeps its schedule until released.
   */
  setTiming(delayS: number, intervalS: number): void {
    this.#timing[0] = Number.isFinite(delayS) && delayS > 0 ? delayS : NAV_REPEAT_DELAY_S;
    this.#timing[1] = Number.isFinite(intervalS) && intervalS > 0
      ? intervalS
      : NAV_REPEAT_INTERVAL_S;
  }

  /** Forgets the held direction (Screen changes, navigation paused). */
  reset(): void {
    this.#direction = null;
    this.#action = null;
    this.#heldFor = 0;
    this.#nextAt = this.#timing[0];
  }
}

/**
 * The focused item of the Screen: the `[data-toy-focusable]` item around the focused element
 * (a Choice Stepper whose arrow button was clicked), else the focused element; null when focus is
 * outside the Screen.
 */
export function focusedItem(document: UiDocument, root: UiElement): UiElement | null {
  const active = document.activeElement as UiElement | null;
  if (active === null || !root.contains(active)) return null;
  const focusable = active.closest("[data-toy-focusable]");
  return focusable !== null && root.contains(focusable) ? focusable : active;
}

/** Dispatches a bubbling event of `type` (real DOM `dispatchEvent`, or the fake DOM's `dispatch`). */
export function fireEvent(element: UiBaseElement, type: string): void {
  const target = element as {
    dispatchEvent?: (event: Event) => boolean;
    dispatch?: (type: string) => unknown;
  };
  if (typeof target.dispatchEvent === "function") {
    target.dispatchEvent(new Event(type, { bubbles: true }));
  } else {
    target.dispatch?.(type);
  }
}

/** Reads a numeric property of an input (the live property where it exists, else the attribute). */
function numberOf(element: UiElement, name: "value" | "min" | "max" | "step", fallback: number) {
  const live = (element as unknown as Record<string, unknown>)[name];
  const text = typeof live === "string" && live !== "" ? live : element.getAttribute(name);
  const value = text === null ? Number.NaN : Number(text);
  return Number.isFinite(value) ? value : fallback;
}

/** Steps an `input[type=range]` by its step; dispatches `input` and `change` when it changed. */
function stepRange(element: UiElement, delta: 1 | -1): void {
  const min = numberOf(element, "min", 0);
  const max = Math.max(min, numberOf(element, "max", 100));
  const step = numberOf(element, "step", 1) > 0 ? numberOf(element, "step", 1) : 1;
  const current = numberOf(element, "value", min + (max - min) / 2);
  const next = Math.min(max, Math.max(min, Math.round((current + delta * step) * 1e6) / 1e6));
  if (next === current) return;
  const field = element as unknown as { value?: unknown };
  if (typeof field.value === "string") field.value = String(next);
  else element.setAttribute("value", String(next));
  fireEvent(element, "input");
  fireEvent(element, "change");
}

/**
 * A horizontal step on a value control: a registered value control (the slider control,
 * `value_controls.ts`) steps itself, a range input changes by its step, a Choice Stepper
 * (a `[data-toy-focusable]` slider whose `.toy-stepper` holds `.toy-stepper__next`/`__previous`)
 * clicks its arrow button (a no-op when disabled). True when `item` is a value control (focus does
 * not move then).
 */
export function stepValueControl(item: UiElement, delta: 1 | -1): boolean {
  const registered = valueControlStep(item);
  if (registered !== undefined) {
    registered(delta);
    return true;
  }
  if (item.tagName.toUpperCase() === "INPUT" && item.getAttribute("type") === "range") {
    stepRange(item, delta);
    return true;
  }
  const button = stepperButton(item, delta > 0 ? ".toy-stepper__next" : ".toy-stepper__previous");
  if (button === null) return false;
  if (!button.hasAttribute("disabled")) button.click?.();
  return true;
}

/** True when `item` is a Choice Stepper (menuConfirm steps it forward). */
export function isChoiceStepper(item: UiElement): boolean {
  return stepperButton(item, ".toy-stepper__next") !== null;
}

/** The arrow button (`selector`) of the Choice Stepper whose slider is `item`, else null. */
function stepperButton(item: UiElement, selector: string): UiElement | null {
  if (!item.hasAttribute("data-toy-focusable")) return null;
  return item.closest(".toy-stepper")?.querySelector(selector) ?? null;
}

/**
 * Moves focus one step in `direction`: inside the focused item's group first; at its edge (or
 * across its axis) to the last item of the previous group (`up`/`left`) or the first item of the
 * next group (`down`/`right`), wrapping at Screen level. A single group does nothing at its edges.
 */
export function moveFocus(
  entry: ScreenEntry,
  item: UiElement | null,
  direction: MenuDirection,
): void {
  const groups: ScreenFocusGroup[] = entry.groups.filter((group) => group.items.length > 0);
  if (groups.length === 0) return;
  const current = item === null ? -1 : groups.findIndex((group) => group.indexOf(item) >= 0);
  if (current < 0) {
    const group = entry.lastGroup !== null && groups.includes(entry.lastGroup)
      ? entry.lastGroup
      : groups[0];
    group.focusAt(group.index, true);
    entry.lastGroup = group;
    return;
  }
  const group = groups[current];
  if (group.moveWithRing(direction, true)) {
    entry.lastGroup = group;
    return;
  }
  if (groups.length === 1) return;
  const forward = direction === "down" || direction === "right";
  const next = groups[(current + (forward ? 1 : groups.length - 1)) % groups.length];
  next.focusAt(forward ? 0 : next.items.length - 1, true);
  entry.lastGroup = next;
}
