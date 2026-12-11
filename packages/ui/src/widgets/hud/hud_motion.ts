/**
 * HUD motion (UI-23, M22 contract §14): the count-up of a counter's shown value, the one-shot
 * pulse, bump and shake of a changed value, and the compact variant rule.
 *
 * - **Count-up:** {@link CountUp} moves the shown value to a new value over
 *   {@link HUD_COUNT_UP_S} of real time, eased out; under reduced motion it jumps at once.
 * - **One-shot motions:** {@link HudMotion} sets `data-toy-motion="<kind>-a"` or `"<kind>-b"`,
 *   alternating, so CSS (`hud_css.ts`) restarts the animation on a trigger without a reflow; the
 *   same motion is not restarted while it still runs, so a value changing every Frame plays it
 *   once per {@link HUD_PULSE_MS}.
 *   Pulse is `scale(1.12)` and back over 220 ms, bump `translateY(-4px)`, shake `translateX(±3px)`
 *   three times. Reduced motion swaps each for a 120 ms opacity blink; "reduce flashing" removes
 *   the blink (both in CSS, invariant 4: only `transform` and `opacity` animate).
 * - **Compact:** {@link isCompactHud}: at a Text Scale above {@link HUD_COMPACT_TEXT_SCALE} on a
 *   coarse pointer the widgets show icon and value only (`data-toy-compact="true"`).
 *
 * @module
 */

import type { UiElement } from "../../dom/ui_dom.ts";
import type { UiRuntime } from "../../ui_runtime.ts";
import type { UiRuntimeInternal } from "../../ui_runtime_types.ts";

/** Seconds a counter takes to count up to a new value (TUNED). */
export const HUD_COUNT_UP_S = 0.4;
/** Milliseconds of a pulse, bump or shake (principles §11.2 "base", TUNED). */
export const HUD_PULSE_MS = 220;
/** Milliseconds of the reduced-motion blink that replaces a pulse, bump or shake. */
export const HUD_BLINK_MS = 120;
/** Text Scale above which HUD widgets on a coarse pointer switch to their compact variant (TUNED). */
export const HUD_COMPACT_TEXT_SCALE = 1.5;

/** A one-shot HUD motion. */
export type HudMotionKind = "pulse" | "bump" | "shake";

/** easeOutCubic on 0..1. */
export function easeOutCubic(t: number): number {
  const inverse = 1 - Math.min(1, Math.max(0, t));
  return 1 - inverse * inverse * inverse;
}

/**
 * The shown value of a counter that counts up (or down) to its target. Integer ends show whole
 * numbers. Allocation-free: one instance per widget, stepped once per flush.
 */
export class CountUp {
  #from = 0;
  #to = 0;
  #elapsed = 0;
  #shown = 0;
  #started = false;
  readonly #durationS: number;

  constructor(durationS: number = HUD_COUNT_UP_S) {
    this.#durationS = durationS;
  }

  /** The value shown now. */
  get shown(): number {
    return this.#shown;
  }

  /** True while the shown value is still moving toward the target. */
  get running(): boolean {
    return this.#shown !== this.#to;
  }

  /**
   * Advances by `deltaS` of real time toward `target` and returns the shown value. The first call
   * and `instant` (reduced motion) show the target at once; a new target restarts from the value
   * shown now. A non-finite target is shown as is.
   */
  step(target: number, deltaS: number, instant: boolean): number {
    if (!this.#started || instant || !Number.isFinite(target) || this.#durationS <= 0) {
      this.#started = true;
      this.#from = this.#to = this.#shown = target;
      this.#elapsed = this.#durationS;
      return target;
    }
    if (target !== this.#to) {
      this.#from = this.#shown;
      this.#to = target;
      this.#elapsed = 0;
    }
    if (this.#shown === this.#to) return this.#shown;
    this.#elapsed = Math.min(this.#durationS, this.#elapsed + Math.max(0, deltaS));
    const t = this.#elapsed / this.#durationS;
    if (t >= 1) {
      this.#shown = this.#to;
      return this.#shown;
    }
    const value = this.#from + (this.#to - this.#from) * easeOutCubic(t);
    const whole = Number.isInteger(this.#from) && Number.isInteger(this.#to);
    this.#shown = whole ? Math.round(value) : value;
    return this.#shown;
  }
}

/**
 * The real-time clock of `ui` in seconds (`UiRuntimeInternal.realTimeS`), or undefined for a
 * test double without it.
 */
export function hudClock(ui: UiRuntime): (() => number) | undefined {
  const internal = ui as UiRuntime & Partial<Pick<UiRuntimeInternal, "realTimeS">>;
  return typeof internal.realTimeS === "function" ? () => internal.realTimeS!() : undefined;
}

/**
 * Restarts CSS one-shot motions on one element by alternating `data-toy-motion`. With a clock, the
 * same motion is not restarted while it still runs (within {@link HUD_PULSE_MS} of real time): a
 * value that changes every Frame (a ticking score, a draining hearts value) plays it once per
 * window instead of restarting it every Frame, which would jitter, or under reduced motion hold
 * the element in a constant dim flicker. A different motion (a heal right after damage) plays.
 */
export class HudMotion {
  readonly #element: UiElement;
  readonly #clock: (() => number) | undefined;
  #flip = false;
  #plays = 0;
  #lastKind: HudMotionKind | null = null;
  #lastAtS = 0;

  /** `clock`: real seconds ({@link hudClock}); without one every play restarts the motion. */
  constructor(element: UiElement, clock?: () => number) {
    this.#element = element;
    this.#clock = clock;
  }

  /** Motions played so far (tests, automation). */
  get plays(): number {
    return this.#plays;
  }

  /** Plays `kind`, restarting a running other motion; the same one runs on (see the class doc). */
  play(kind: HudMotionKind): void {
    const clock = this.#clock;
    if (clock !== undefined) {
      const now = clock();
      if (kind === this.#lastKind && now - this.#lastAtS < HUD_PULSE_MS / 1000) return;
      this.#lastAtS = now;
    }
    this.#lastKind = kind;
    this.#flip = !this.#flip;
    this.#plays += 1;
    this.#element.setAttribute("data-toy-motion", this.#flip ? `${kind}-a` : `${kind}-b`);
  }
}

/** True when HUD widgets use their compact variant: Text Scale above 1.5 on a coarse pointer. */
export function isCompactHud(textScale: number, coarsePointer: boolean): boolean {
  return coarsePointer && textScale > HUD_COMPACT_TEXT_SCALE;
}

/** A media query result (a real `MediaQueryList`). */
interface MediaMatch {
  readonly matches: boolean;
}
/** A `matchMedia` holder (a real window; absent on the test fakes). */
interface MediaWindow {
  matchMedia?(query: string): MediaMatch;
}
/** The `(pointer: coarse)` query per window, created once (reading `matches` allocates nothing). */
const coarseQueries = new WeakMap<MediaWindow, MediaMatch | null>();

/**
 * True on a coarse pointer: `(pointer: coarse)` in a browser, or the Overlay root's
 * `data-toy-device="touch"` (the last input was touch).
 */
export function coarsePointer(ui: UiRuntime): boolean {
  const root = ui.layer("hud")?.parentElement ?? null;
  if (root?.getAttribute("data-toy-device") === "touch") return true;
  const view = (ui.document as { readonly defaultView?: MediaWindow | null } | null)?.defaultView;
  if (view === undefined || view === null) return false;
  let query = coarseQueries.get(view);
  if (query === undefined) {
    query = typeof view.matchMedia === "function" ? view.matchMedia("(pointer: coarse)") : null;
    coarseQueries.set(view, query);
  }
  return query?.matches === true;
}

/**
 * Writes `data-toy-compact="true"` on `element` while {@link isCompactHud} holds (removed
 * otherwise). Returns the Bound's dispose.
 */
export function bindCompact(ui: UiRuntime, element: UiElement, label: string): () => void {
  const bound = ui.attribute(
    element,
    "data-toy-compact",
    () => (isCompactHud(ui.theme.textScale, coarsePointer(ui)) ? "true" : null),
    { label: `${label}.compact` },
  );
  return () => bound.dispose();
}
