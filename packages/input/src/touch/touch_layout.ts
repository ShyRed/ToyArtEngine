/**
 * Touch Layouts (INP-10, INP-15; M18 contract §12.2, §12.4, ADR 0120): the Touch Controls of one
 * Perspective as plain data, the Player's customisation of them (stored in Local Settings as
 * `input.touchLayout`). The TAE3021 check is `validateTouchLayout` in `touch_layout_validate.ts`.
 *
 * Pure and DOM-free; the touch runtime that draws and feeds the controls is the lazy
 * `@toyart/input/touch` entry.
 *
 * @module
 */

/** What a Touch Control is: a stick, a button, a Look Zone or a swipe zone. */
export type TouchControlKind = "stick" | "button" | "lookZone" | "swipeZone";

/** Every {@link TouchControlKind}. */
export const TOUCH_CONTROL_KINDS: readonly TouchControlKind[] = /* @__PURE__ */ Object.freeze([
  "stick",
  "button",
  "lookZone",
  "swipeZone",
]);

/** The Bindings a touch `button` control can press. */
export type TouchButtonBinding =
  | "Touch.ButtonA"
  | "Touch.ButtonB"
  | "Touch.ButtonC"
  | "Touch.ButtonD"
  | "Touch.ButtonE"
  | "Touch.ButtonF"
  | "Touch.Menu";

/** Every {@link TouchButtonBinding}. */
export const TOUCH_BUTTON_BINDINGS: readonly TouchButtonBinding[] = /* @__PURE__ */ Object.freeze([
  "Touch.ButtonA",
  "Touch.ButtonB",
  "Touch.ButtonC",
  "Touch.ButtonD",
  "Touch.ButtonE",
  "Touch.ButtonF",
  "Touch.Menu",
]);

/** A rectangle in fractions of the safe viewport (0..1 from left/top). */
export interface TouchRegion {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** One Touch Control of a Touch Layout. */
export interface TouchControlDefinition {
  /** Unique in the layout, camelCase. */
  readonly id: string;
  readonly kind: TouchControlKind;
  /** Centre (stick, button) or top-left (zones) in the safe viewport, 0..1 from left/top. */
  readonly x: number;
  readonly y: number;
  /** Zones: size as a fraction of the safe viewport. */
  readonly width?: number;
  readonly height?: number;
  /** Stick and button diameter in rem at scale 1 (stick 7.5, button 4.5, menu 3). */
  readonly sizeRem?: number;
  /** Buttons: the binding they press. */
  readonly binding?: TouchButtonBinding;
  /** Sticks: "floating" centres where the finger lands inside `region`; "fixed" stays. */
  readonly stick?: {
    readonly mode: "fixed" | "floating";
    readonly axes?: "both" | "horizontal";
    /** Floating region (fractions of the safe viewport); default the left half. */
    readonly region?: TouchRegion;
  };
  /** Look Zones: which gestures they feed. Default all three. */
  readonly look?: { readonly drag?: boolean; readonly pinch?: boolean; readonly tap?: boolean };
  /** Label key; default the label of the first Action bound to `binding`. */
  readonly labelKey?: string;
}

/** The Touch Controls of one Perspective. */
export interface TouchLayoutDefinition {
  readonly controls: readonly TouchControlDefinition[];
}

/** The Player's change to one Touch Control (INP-15). */
export interface TouchControlOverride {
  /** 0..1, centre. */
  readonly x: number;
  readonly y: number;
  /** 0.75..1.5, step 0.05. */
  readonly scale: number;
  /** 0.2..1, step 0.05. */
  readonly opacity: number;
}

/** The Player's Touch Layout customisation (Local Settings `input.touchLayout`, §12.4). */
export interface TouchLayoutSettings {
  /** Mirror for left-handed use (x -> 1 - x, regions mirrored). Default false. */
  readonly mirrored: boolean;
  /** Overall scale 0.75..1.5, step 0.05. Default 1. */
  readonly scale: number;
  /** Overall opacity 0.2..1, step 0.05. Default 0.7. */
  readonly opacity: number;
  /** Per control, keyed "<perspective>/<controlId>". Default {}. */
  readonly controls: Readonly<Record<string, TouchControlOverride>>;
}

/** Smallest Touch Control scale (overall and per control). */
export const TOUCH_SCALE_MIN = 0.75;
/** Largest Touch Control scale (overall and per control). */
export const TOUCH_SCALE_MAX = 1.5;
/** Smallest Touch Control opacity (overall and per control). */
export const TOUCH_OPACITY_MIN = 0.2;
/** Largest Touch Control opacity (overall and per control). */
export const TOUCH_OPACITY_MAX = 1;
/** Scale and opacity values are multiples of this step. */
export const TOUCH_SETTING_STEP = 0.05;
/** Smallest `sizeRem` of a stick or button. */
export const TOUCH_SIZE_REM_MIN = 2;
/** Largest `sizeRem` of a stick or button. */
export const TOUCH_SIZE_REM_MAX = 12;

/** The default customisation: not mirrored, scale 1, opacity 0.7, no per-control overrides. */
export const DEFAULT_TOUCH_LAYOUT_SETTINGS: TouchLayoutSettings = /* @__PURE__ */ Object.freeze({
  mirrored: false,
  scale: 1,
  opacity: 0.7,
  controls: /* @__PURE__ */ Object.freeze({}),
});
