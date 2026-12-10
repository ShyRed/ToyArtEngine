/**
 * The dialogue box v2 style sheet (UI-24, M22 contract §15.1, §2.3), mounted once by the first
 * dialogue box (`<style data-toyart-css="dialogue">`): a bottom panel on the panel tokens, the
 * rounded portrait frame on the left (the speaker's initial under the image), the speaker plate on
 * `--toy-dialog-plate-bg` / `--toy-dialog-plate-fg` with an edge in the speaker colour, the typing
 * line (the unrevealed rest laid out but invisible) and the choices after it. No motion here
 * besides the Screen's own entrance; no literal colour (invariant 1).
 *
 * @module
 */

import type { UiRuntime } from "../ui_runtime.ts";
import { mountAreaCss } from "./area_css.ts";

/** The overlay prefix every rule starts with (as in `BASE_CSS`). */
const O = "[data-toyart-overlay]";
const PLATE_BG = "var(--toy-dialog-plate-bg, var(--toy-color-primary))";
const PLATE_FG = "var(--toy-dialog-plate-fg, var(--toy-color-on-primary, var(--toy-color-panel)))";
const SPEAKER = "var(--toy-dialog-speaker, var(--toy-color-border))";
const SPACE_2 = "var(--toy-space-2, 8px)";
const SPACE_3 = "var(--toy-space-3, 12px)";

/** The dialogue box rules (class names are API, documented in `packages/ui/README.md`). */
export const DIALOGUE_CSS: string = `${O} .toy-dialog--v2 {
  display: flex; align-items: flex-start; gap: ${SPACE_3}; box-sizing: border-box;
  width: min(calc(40rem * var(--toy-text-scale)), 100%); max-width: 100%;
  background: var(--toy-panel-bg, var(--toy-color-panel)); color: var(--toy-panel-fg, var(--toy-color-text));
  border: var(--toy-border-width, 3px) solid var(--toy-panel-border, var(--toy-color-border));
  border-radius: var(--toy-radius-l, 16px); box-shadow: var(--toy-shadow-soft, none); padding: ${SPACE_3};
}
${O} .toy-dialog__portrait {
  position: relative; flex: none; overflow: hidden; display: grid; place-items: center;
  width: calc(4.5rem * var(--toy-text-scale)); height: calc(4.5rem * var(--toy-text-scale));
  border-radius: var(--toy-radius-l, 16px); border: var(--toy-border-width, 3px) solid ${SPEAKER};
  background: ${PLATE_BG}; color: ${PLATE_FG};
}
${O} .toy-dialog__initial {
  font-family: var(--toy-font-display, system-ui, sans-serif); font-weight: 700;
  font-size: calc(2rem * var(--toy-text-scale)); line-height: 1;
}
${O} .toy-dialog__portrait-image { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
${O} .toy-dialog__body { display: flex; flex-direction: column; gap: ${SPACE_2}; min-width: 0; flex: 1 1 auto; }
${O} .toy-dialog__plate {
  align-self: flex-start; margin: 0; padding: 0.15em 0.6em; font-size: var(--toy-text-min);
  background: ${PLATE_BG}; color: ${PLATE_FG};
  border-radius: var(--toy-radius-m, 10px); border-left: 6px solid ${SPEAKER};
}
${O} .toy-dialog__line { border-radius: var(--toy-radius-m, 10px); cursor: pointer; }
${O} .toy-dialog__line[tabindex="-1"] { cursor: auto; }
${O} .toy-typewriter { margin: 0; }
${O} .toy-typewriter__rest { visibility: hidden; }
${O} .toy-dialog--v2 .toy-dialog__actions { flex-direction: column; align-items: stretch; justify-content: flex-start; }
`;

/** Mounts {@link DIALOGUE_CSS} once on the runtime's Overlay. */
export function ensureDialogueCss(ui: UiRuntime): void {
  mountAreaCss(ui, "dialogue", DIALOGUE_CSS);
}
