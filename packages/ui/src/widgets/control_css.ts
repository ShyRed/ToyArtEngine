/**
 * The UI Theme rules of the control widgets (M16 contract §17.2): `.toy-slider`, `.toy-toggle`,
 * `.toy-tabs` and `.toy-menu-list`, built from the same `--toy-*` custom properties as `BASE_CSS`.
 * They are not part of `BASE_CSS` (eager in every Game): the first control a runtime builds adds one
 * `<style data-toyart-controls>` to the Overlay root, so Games that never use the controls ship
 * neither the widgets nor these rules (§2.3). Row heights and the value width scale with the Text
 * Scale (`--toy-text-scale`, M18 §13.3); rows wrap instead of clipping.
 *
 * @module
 */

import type { UiRuntime } from "../ui_runtime.ts";

/** The overlay prefix every rule starts with (as in `BASE_CSS`). */
const O = "[data-toyart-overlay]";

/** The control rules (class names are API, documented in `packages/ui/README.md`). */
export const CONTROL_CSS: string =
  `${O} .toy-slider, ${O} .toy-toggle { display: flex; flex-wrap: wrap; align-items: center; gap: 0.75rem; min-height: max(44px, calc(2.75rem * var(--toy-text-scale, 1))); }
${O} .toy-slider > .toy-text { margin-right: auto; }
${O} .toy-slider__control { box-sizing: border-box; flex: 0 1 12rem; min-width: 6rem; min-height: max(44px, calc(2.75rem * var(--toy-text-scale, 1))); display: flex; align-items: center; cursor: pointer; touch-action: none; border-radius: var(--toy-radius-m, 12px); }
${O} .toy-slider__track { flex: 1; height: 0.75rem; border-radius: 999px; background: var(--toy-color-panel-depth); border: var(--toy-border-width, 3px) solid var(--toy-color-border); overflow: hidden; }
${O} .toy-slider__fill { display: block; height: 100%; width: var(--toy-slider-fill, 0%); background: var(--toy-color-primary); }
${O} .toy-slider__control[aria-disabled="true"] { opacity: 0.5; cursor: not-allowed; }
${O} .toy-slider__hint { flex-basis: 100%; font-size: calc(0.875rem * var(--toy-text-scale, 1)); }
${O} .toy-slider__value { min-width: calc(4rem * var(--toy-text-scale, 1)); text-align: right; font-weight: 700; }
${O} .toy-toggle { width: 100%; justify-content: space-between; text-align: left; }
${O} .toy-toggle__track { flex: none; width: 3.25rem; height: 1.75rem; border-radius: 999px; background: var(--toy-color-panel-depth); border: var(--toy-border-width, 3px) solid var(--toy-color-border); display: flex; align-items: center; padding: 0.125rem; box-sizing: border-box; }
${O} .toy-toggle__thumb { width: 1.25rem; height: 1.25rem; border-radius: 999px; background: var(--toy-color-text); transition: transform 120ms ease-out; }
${O} .toy-toggle[aria-checked="true"] .toy-toggle__track { background: var(--toy-color-primary); }
${O} .toy-toggle[aria-checked="true"] .toy-toggle__thumb { transform: translateX(1.5rem); background: var(--toy-color-on-primary); }
${O} .toy-tabs { display: flex; flex-wrap: wrap; gap: 0.5rem; }
${O} .toy-tab[aria-selected="true"] { background: var(--toy-color-primary); color: var(--toy-color-on-primary); box-shadow: 0 var(--toy-depth, 4px) 0 var(--toy-color-primary-depth); }
${O} .toy-menu-list { align-items: stretch; }
${O} .toy-menu-list .toy-button { width: 100%; }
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
