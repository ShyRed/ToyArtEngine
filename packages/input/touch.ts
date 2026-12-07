/**
 * `@toyart/input/touch`: the touch runtime (INP-10, INP-15, INP-16; M18 contract §12.3, ADR 0120),
 * a lazy entry. The engine imports it once (`engine/src/touch/touch_lazy.ts`) when touch controls
 * become visible, so desktop Players never download it. Games never import it: they configure
 * touch through `input.touchLayouts` and the Player's `input.touchLayout` settings.
 *
 * It mounts the resolved Touch Layout (Project layout, Player overrides, mirroring) as HTML in the
 * Overlay's `touch` layer and feeds `Touch.Stick`, `Touch.Drag`, `Touch.Pinch`, `Touch.Tap`,
 * `Touch.Swipe*`, `Touch.ButtonA`–`F` and `Touch.Menu`.
 *
 * @module
 */

export type { TouchRuntime, TouchRuntimeOptions } from "./src/touch/touch_runtime.ts";
export { attachTouchRuntime } from "./src/touch/touch_runtime.ts";
export type {
  ResolvedTouchControl,
  ResolvedTouchLayout,
} from "./src/touch/resolve_touch_layout.ts";
export {
  BUTTON_SIZE_REM,
  MENU_SIZE_REM,
  resolveTouchLayout,
  resolveTouchLayouts,
  STICK_SIZE_REM,
} from "./src/touch/resolve_touch_layout.ts";
/** TAE3021 (M18 §12.2): lazy with the runtime, so the eager bundle does not carry the check. */
export { validateTouchLayout } from "./src/touch/touch_layout_validate.ts";
export {
  SWIPE_MAX_SECONDS,
  SWIPE_MIN_PX,
  TAP_MAX_TRAVEL_PX,
  TOUCH_PINCH_STEP,
} from "./src/touch/touch_zones.ts";
/** The `input` Resource's runtime class, as a type (the engine casts the Resource to it). */
export type { InputRuntime } from "./src/input_runtime.ts";
