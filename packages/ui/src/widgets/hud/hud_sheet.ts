/**
 * The HUD area's style sheet as a lazy sheet (M22 contract §2.3, §14): `HUD_CSS`
 * (`hud_css.ts`) loads through `import()` with the first HUD widget; until then the HUD's plates
 * and bars are hidden rather than shown unstyled. A browser Game waits for the load before its
 * first Frame (Work Queue `ui-modules`).
 *
 * @module
 */

import type { UiRuntime } from "../../ui_runtime_types.ts";
import { type LazyAreaCss, mountLazyAreaCss } from "../area_css.ts";

/** The HUD sheet: loader and pending rule. */
export const HUD_SHEET: LazyAreaCss = /* @__PURE__ */ Object.freeze({
  area: "hud",
  load: () => import("./hud_css.ts").then((module) => module.HUD_CSS),
  pendingCss:
    "[data-toyart-overlay] .toy-hud__plate, [data-toyart-overlay] .toy-bar { visibility: hidden; }",
});

/** Mounts the HUD sheet once per Overlay root (after the attach when called before it). */
export function ensureHudCss(ui: UiRuntime): void {
  mountLazyAreaCss(ui, HUD_SHEET);
}
