/**
 * The Touch Controls style sheet (INP-10, INP-15; M18 contract §12.5): how the controls of a
 * Touch Layout look in the Overlay's `touch` layer. It is not part of `BASE_CSS`: the engine's
 * touch glue adds one `<style data-toyart-touch>` to the Overlay root when the lazy touch runtime
 * mounts its controls (`mountTouchCss` in `mount_touch_css.ts`, which loads this module on demand),
 * so Games without touch controls ship none of it.
 *
 * Classes (API, documented in `packages/ui/README.md`):
 *
 * - `.toy-touch`: the container covering the `touch` layer (lets touches through);
 * - `.toy-touch-stick` with a `.toy-touch-knob`, `.toy-touch-button` and `.toy-touch-zone` (look
 *   and swipe zones): one per Touch Control.
 *
 * Geometry is the touch runtime's (`@toyart/input/touch` writes `left`, `top`, the size and the
 * knob offset inline, inside `--toy-safe-*`); these rules give the controls their look. Per-control
 * custom properties the runtime writes: `--toy-touch-size` (a stick's or button's diameter,
 * `sizeRem` × scale) and `--toy-touch-opacity` (0.2..1).
 *
 * States: `data-toy-active="true"` (a finger is on it: primary fill, a small press scale that
 * reduced motion removes), `data-toy-unbound` (no Action uses the binding: hidden) and
 * `data-toy-editing` on `.toy-touch` (customisation: dashed outlines). Colours come from the UI
 * Theme; button labels follow the Text Scale.
 *
 * While a bound `Touch.Menu` button is shown, the M05 touch pause button (`.toy-pause-button` in
 * `top-right`, which `openOn` mounts for touch Players) is hidden: both open the pause Screen, and
 * the layout's `menu` button sits in the same corner, so the two would overlap. When the menu button
 * sits in a top corner (`data-toy-corner`), that corner's Overlay Slot starts 8 px below it, as it
 * did below the pause button; the runtime writes the button's measured bottom edge as
 * `--toy-touch-menu-bottom` on the Overlay root.
 *
 * @module
 */

/** The overlay prefix every rule starts with (as in `BASE_CSS`). */
const O = "[data-toyart-overlay]";

/** A menu button (`Touch.Menu`) that is shown. */
const MENU_SHOWN = '.toy-touch-button[data-toy-binding="Touch.Menu"]:not([data-toy-unbound])';

/** The touch rules (one `<style>` text). */
export const TOUCH_CSS: string = `${O} .toy-touch { user-select: none; -webkit-user-select: none; }
${O} .toy-touch-stick, ${O} .toy-touch-button {
  box-sizing: border-box; border-radius: 999px; touch-action: none;
}
${O} .toy-touch-stick {
  background: color-mix(in srgb, var(--toy-color-panel, #fff7ea) 45%, transparent);
  border: var(--toy-border-width, 3px) solid var(--toy-color-panel, #fff7ea);
}
${O} .toy-touch-knob {
  box-sizing: border-box; background: var(--toy-color-primary, #ff7b6b);
  border: var(--toy-border-width, 3px) solid var(--toy-color-panel, #fff7ea);
}
${O} .toy-touch-button {
  display: inline-grid; place-items: center; margin: 0; cursor: pointer;
  font: inherit; font-family: var(--toy-font-display, system-ui, sans-serif); font-weight: 700;
  font-size: calc(max(18px, 1.125rem) * var(--toy-text-scale, 1)); line-height: 1;
  color: var(--toy-color-text, #2b2457); background: var(--toy-color-panel, #fff7ea);
  border: var(--toy-border-width, 3px) solid var(--toy-color-border, #2b2457);
  transition: scale 80ms ease-out;
}
${O} .toy-touch-button[data-toy-active="true"] {
  background: var(--toy-color-primary, #ff7b6b); color: var(--toy-color-on-primary, #2b2457); scale: 0.92;
}
${O} .toy-touch-stick[data-toy-active="true"] { border-color: var(--toy-color-primary, #ff7b6b); }
${O} .toy-touch-button toy-glyph { --toy-glyph-size: 1.6em; }
${O} .toy-touch-zone { touch-action: none; }
${O} .toy-touch[data-toy-editing] .toy-touch-stick, ${O} .toy-touch[data-toy-editing] .toy-touch-button {
  outline: var(--toy-border-width, 3px) dashed var(--toy-color-focus, #3e6fd0); outline-offset: 3px; cursor: move;
}
${O} .toy-touch[data-toy-editing] .toy-touch-zone {
  outline: var(--toy-border-width, 3px) dashed color-mix(in srgb, var(--toy-color-focus, #3e6fd0) 60%, transparent);
  outline-offset: -6px;
}
${O}[data-toy-reduce-motion="true"] .toy-touch-button { transition: none; }
${O}[data-toy-reduce-motion="true"] .toy-touch-button[data-toy-active="true"] { scale: none; }
${O}[data-toy-device="touch"]:has(${MENU_SHOWN}) .toy-pause-button { display: none; }
${O}:has(${MENU_SHOWN}[data-toy-corner="top-left"]) .toy-slots > [data-toy-slot="top-left"],
${O}:has(${MENU_SHOWN}[data-toy-corner="top-right"]) .toy-slots > [data-toy-slot="top-right"] {
  padding-top: max(0px, calc(var(--toy-touch-menu-bottom, 0px) + 8px - max(var(--toy-gutter), var(--toy-safe-top, 0px))));
}
`;
