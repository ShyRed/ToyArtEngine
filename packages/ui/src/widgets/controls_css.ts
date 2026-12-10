/**
 * The rules of the control widgets (M16 contract §17.2, M22 §2.3, §13.1): `.toy-slider`,
 * `.toy-toggle`, `.toy-tabs`, `.toy-menu-list` and icon buttons. They are not part of `BASE_CSS`
 * (eager in every Game): the first control a runtime builds adds one `<style data-toyart-controls>`
 * to the Overlay root, so Games that never use the controls ship neither the widgets nor these
 * rules. Row heights and the value width scale with the Text Scale (`--toy-text-scale`, M18
 * §13.3); rows wrap instead of clipping.
 *
 * Since M22 the rules read the semantic and component Design Tokens (`--toy-field-*`,
 * `--toy-tab-*`, `--toy-space-*`, `--toy-motion-*`, §3.1) with the M05 variables as fallbacks,
 * every control is at least `--toy-touch-min` tall (§13.4), and motion animates `transform` and
 * `opacity` only (invariant 4).
 *
 * @module
 */

import type { UiRuntime } from "../ui_runtime.ts";

/** The overlay prefix every rule starts with (as in `BASE_CSS`). */
const O = "[data-toyart-overlay]";
/** A control row's height: the touch minimum, and 2.75 rem at the Text Scale. */
const ROW = "max(44px, var(--toy-touch-min, 48px), calc(2.75rem * var(--toy-text-scale, 1)))";

/** The control rules (class names are API, documented in `packages/ui/README.md`). */
export const CONTROL_CSS: string =
  `${O} .toy-slider, ${O} .toy-toggle { display: flex; flex-wrap: wrap; align-items: center; gap: var(--toy-space-3, 0.75rem); min-height: ${ROW}; }
${O} .toy-slider > .toy-text { margin-right: auto; }
${O} .toy-slider__control { box-sizing: border-box; flex: 0 1 12rem; min-width: 6rem; min-height: ${ROW}; display: flex; align-items: center; cursor: pointer; touch-action: none; border-radius: var(--toy-radius-m, 12px); }
${O} .toy-slider__track { flex: 1; height: 0.75rem; border-radius: 999px; background: var(--toy-field-bg, var(--toy-color-panel-depth)); border: var(--toy-border-width, 3px) solid var(--toy-field-border, var(--toy-color-border)); overflow: hidden; }
${O} .toy-slider__fill { display: block; height: 100%; width: var(--toy-slider-fill, 0%); background: var(--toy-color-accent, var(--toy-color-primary)); }
${O} .toy-slider__control[aria-disabled="true"] { opacity: 0.5; cursor: not-allowed; }
${O} .toy-slider__hint { flex-basis: 100%; font-size: calc(0.875rem * var(--toy-text-scale, 1)); color: var(--toy-color-text-muted, var(--toy-color-text)); }
${O} .toy-slider__value { min-width: calc(4rem * var(--toy-text-scale, 1)); text-align: right; font-weight: 700; font-variant-numeric: tabular-nums; }
${O} .toy-toggle { width: 100%; justify-content: space-between; text-align: left; }
${O} .toy-toggle__track { flex: none; width: 3.25rem; height: 1.75rem; border-radius: 999px; background: var(--toy-field-bg, var(--toy-color-panel-depth)); border: var(--toy-border-width, 3px) solid var(--toy-field-border, var(--toy-color-border)); display: flex; align-items: center; padding: 0.125rem; box-sizing: border-box; }
${O} .toy-toggle__thumb { width: 1.25rem; height: 1.25rem; border-radius: 999px; background: var(--toy-color-text); transition: transform var(--toy-motion-fast, 120ms) var(--toy-ease-snappy, ease-out); }
${O} .toy-toggle[aria-checked="true"] .toy-toggle__track { background: var(--toy-color-accent, var(--toy-color-primary)); }
${O} .toy-toggle[aria-checked="true"] .toy-toggle__thumb { transform: translateX(1.5rem); background: var(--toy-color-on-accent, var(--toy-color-on-primary)); }
${O} .toy-tabs { display: flex; flex-wrap: wrap; gap: var(--toy-space-2, 0.5rem); }
${O} .toy-tab { color: var(--toy-tab-fg, var(--toy-color-text)); }
${O} .toy-tab[aria-selected="true"] { background: var(--toy-color-primary); color: var(--toy-tab-active-fg, var(--toy-color-on-primary)); box-shadow: 0 var(--toy-depth, 4px) 0 var(--toy-color-primary-depth); }
${O} .toy-menu-list { align-items: stretch; }
${O} .toy-menu-list .toy-button { width: 100%; min-height: ${ROW}; }
${O} .toy-button--icon { display: inline-flex; align-items: center; justify-content: flex-start; gap: var(--toy-space-3, 0.75rem); text-align: left; }
${O} .toy-button--icon > toy-icon { flex: none; width: 1.1em; height: 1.1em; }
${O} .toy-button__label { flex: 1; }
${O} [data-toy-capturing] { cursor: pointer; border-radius: var(--toy-radius-m, 12px); outline: var(--toy-border-width, 3px) dashed var(--toy-color-primary); outline-offset: 2px; }
${O}[data-toy-reduce-motion="true"] .toy-toggle__thumb { transition: none; }
`;

/** Adds the control rules to the Overlay root once (a no-op before the Overlay is attached). */
export function ensureControlCss(ui: UiRuntime): void {
  const document = ui.document;
  const root = ui.layer("modal")?.parentElement ?? null;
  if (document === null || root === null) return;
  if (root.querySelector("style[data-toyart-controls]") !== null) return;
  const style = document.createElement("style");
  style.setAttribute("data-toyart-controls", "");
  style.textContent = CONTROL_CSS;
  root.append(style);
}
