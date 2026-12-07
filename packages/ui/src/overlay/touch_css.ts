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
 * Per-control custom properties the touch view writes:
 *
 * - `--toy-touch-x`, `--toy-touch-y`: position as a fraction 0..1 of the safe viewport (inside
 *   `--toy-safe-*`): the centre of a stick or button, the top-left corner of a zone;
 * - `--toy-touch-width`, `--toy-touch-height`: a zone's size as a fraction of the safe viewport;
 * - `--toy-touch-size`: a stick's or button's diameter (`sizeRem` × scale, a length);
 * - `--toy-touch-opacity`: the control's opacity (0.2..1);
 * - `--toy-touch-knob-x`, `--toy-touch-knob-y`: the knob's offset from the stick centre (lengths).
 *
 * States: `data-toy-pressed="true"` (a finger is on it: primary fill, a small press scale that
 * reduced motion removes), `data-toy-unbound` (no Action uses the binding: hidden),
 * `data-toy-editing="true"` on `.toy-touch` (customisation: dashed outlines, no gameplay input)
 * and `data-toy-selected="true"` (the control being edited). Colours come from the UI Theme;
 * button labels follow the Text Scale.
 *
 * @module
 */

/** The overlay prefix every rule starts with (as in `BASE_CSS`). */
const O = "[data-toyart-overlay]";

/** Left edge of a fraction `x` of the safe viewport. */
const SAFE_X =
  "calc(var(--toy-safe-left, 0px) + var(--toy-touch-x, 0) * (100% - var(--toy-safe-left, 0px) - var(--toy-safe-right, 0px)))";
/** Top edge of a fraction `y` of the safe viewport. */
const SAFE_Y =
  "calc(var(--toy-safe-top, 0px) + var(--toy-touch-y, 0) * (100% - var(--toy-safe-top, 0px) - var(--toy-safe-bottom, 0px)))";

/** The touch rules (one `<style>` text). */
export const TOUCH_CSS: string = `${O} .toy-touch {
  position: absolute; inset: 0; pointer-events: none; user-select: none; -webkit-user-select: none;
}
${O} .toy-touch-stick, ${O} .toy-touch-button {
  position: absolute; left: ${SAFE_X}; top: ${SAFE_Y}; translate: -50% -50%;
  box-sizing: border-box; width: var(--toy-touch-size, 4.5rem); height: var(--toy-touch-size, 4.5rem);
  border-radius: 999px; opacity: var(--toy-touch-opacity, 0.7);
  pointer-events: auto; touch-action: none;
}
${O} .toy-touch-stick {
  background: color-mix(in srgb, var(--toy-color-panel, #fff7ea) 45%, transparent);
  border: var(--toy-border-width, 3px) solid var(--toy-color-panel, #fff7ea);
}
${O} .toy-touch-knob {
  position: absolute; left: 50%; top: 50%; width: 45%; height: 45%; border-radius: 999px;
  translate: calc(-50% + var(--toy-touch-knob-x, 0px)) calc(-50% + var(--toy-touch-knob-y, 0px));
  background: var(--toy-color-primary, #ff7b6b); border: var(--toy-border-width, 3px) solid var(--toy-color-panel, #fff7ea);
}
${O} .toy-touch-button {
  display: inline-grid; place-items: center; padding: 0; margin: 0; cursor: pointer;
  font: inherit; font-family: var(--toy-font-display, system-ui, sans-serif); font-weight: 700;
  font-size: calc(max(18px, 1.125rem) * var(--toy-text-scale, 1)); line-height: 1;
  color: var(--toy-color-text, #2b2457); background: var(--toy-color-panel, #fff7ea);
  border: var(--toy-border-width, 3px) solid var(--toy-color-border, #2b2457);
  transition: scale 80ms ease-out;
}
${O} .toy-touch-button[data-toy-pressed="true"] {
  background: var(--toy-color-primary, #ff7b6b); color: var(--toy-color-on-primary, #2b2457); scale: 0.92;
}
${O} .toy-touch-button toy-glyph { --toy-glyph-size: 1.6em; }
${O} .toy-touch-zone {
  position: absolute; left: ${SAFE_X}; top: ${SAFE_Y};
  width: calc(var(--toy-touch-width, 0.5) * (100% - var(--toy-safe-left, 0px) - var(--toy-safe-right, 0px)));
  height: calc(var(--toy-touch-height, 1) * (100% - var(--toy-safe-top, 0px) - var(--toy-safe-bottom, 0px)));
  pointer-events: auto; touch-action: none;
}
${O} .toy-touch [data-toy-unbound] { display: none; }
${O} .toy-touch[data-toy-editing="true"] .toy-touch-stick, ${O} .toy-touch[data-toy-editing="true"] .toy-touch-button {
  outline: var(--toy-border-width, 3px) dashed var(--toy-color-focus, #3e6fd0); outline-offset: 3px; cursor: move;
}
${O} .toy-touch[data-toy-editing="true"] .toy-touch-zone {
  outline: var(--toy-border-width, 3px) dashed color-mix(in srgb, var(--toy-color-focus, #3e6fd0) 60%, transparent);
  outline-offset: -6px;
}
${O} .toy-touch [data-toy-selected="true"] { outline-style: solid; outline-width: 4px; }
${O}[data-toy-reduce-motion="true"] .toy-touch-button { transition: none; }
${O}[data-toy-reduce-motion="true"] .toy-touch-button[data-toy-pressed="true"] { scale: none; }
`;
