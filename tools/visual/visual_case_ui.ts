/**
 * The optional `ui` object of a visual case (QA-23, M22 contract §19.1): a case with it captures a
 * UI state (a default Screen, the HUD, the dialogue box or the editor shell) as a page screenshot
 * instead of a render-target capture, and its page query sets `ui=1` (the sandbox UI Plugin on).
 * The overflow probe (TAE9731) runs before each capture.
 *
 * @module
 */

import type { Json, Problems } from "./manifest_problems.ts";

/** The UI states a case can capture. */
export const VISUAL_UI_SCREENS = [
  "title",
  "pause",
  "settings",
  "loading",
  "hud",
  "dialogue",
  "editor",
] as const;

/** One of {@link VISUAL_UI_SCREENS}. */
export type VisualUiScreen = typeof VISUAL_UI_SCREENS[number];

/** A case's UI state (§19.1). */
export interface VisualCaseUi {
  readonly screen: VisualUiScreen;
  /** `accessibility.textScale` (default 1). */
  readonly textScale?: 1 | 2;
  /** `?locale=` of the page (default `en`; `qps` is the Pseudo-locale). */
  readonly locale?: "en" | "qps";
  /** The Studio Theme of an `editor` case (default `dark`). */
  readonly studio?: "dark" | "light";
  /** The page viewport, CSS px (default {@link DEFAULT_UI_VIEWPORT}). */
  readonly viewport?: { readonly width: number; readonly height: number };
  /**
   * The mobile proxy (§19.3): a touch device (coarse pointer) whose page reports safe-area insets
   * of {@link MOBILE_SAFE_AREA_INSETS} (`viewport-fit=cover`).
   */
  readonly mobile?: boolean;
}

/** The page viewport of a UI case without its own. */
export const DEFAULT_UI_VIEWPORT = { width: 1280, height: 720 } as const;

/** The safe-area insets the mobile proxy injects, CSS px (a phone in portrait with a notch). */
export const MOBILE_SAFE_AREA_INSETS = { top: 47, right: 0, bottom: 34, left: 0 } as const;

const UI_KEYS = ["screen", "textScale", "locale", "studio", "viewport", "mobile"];

/** Reads and validates a case's `ui` object (`path` names it in problems). */
export function readCaseUi(value: unknown, path: string, problems: Problems): void {
  const ui: Json = problems.object(value, path, UI_KEYS);
  if (!(VISUAL_UI_SCREENS as readonly unknown[]).includes(ui.screen)) {
    problems.add(`${path}.screen`, `must be one of ${VISUAL_UI_SCREENS.join(", ")}`);
  }
  if (ui.textScale !== undefined && ui.textScale !== 1 && ui.textScale !== 2) {
    problems.add(`${path}.textScale`, "must be 1 or 2");
  }
  if (ui.locale !== undefined && ui.locale !== "en" && ui.locale !== "qps") {
    problems.add(`${path}.locale`, `must be "en" or "qps"`);
  }
  if (ui.studio !== undefined) {
    if (ui.studio !== "dark" && ui.studio !== "light") {
      problems.add(`${path}.studio`, `must be "dark" or "light"`);
    } else if (ui.screen !== "editor") {
      problems.add(`${path}.studio`, `is only allowed with screen "editor"`);
    }
  }
  if (ui.viewport !== undefined) {
    const viewport = problems.object(ui.viewport, `${path}.viewport`, ["width", "height"]);
    problems.positive(viewport.width, `${path}.viewport.width`, true);
    problems.positive(viewport.height, `${path}.viewport.height`, true);
  }
  problems.optionalBoolean(ui.mobile, `${path}.mobile`);
}

/** The page query additions of a UI case: `ui=1` and the locale. */
export function uiCaseQuery(ui: VisualCaseUi): string {
  return ui.locale === "qps" ? "ui=1&locale=qps" : "ui=1";
}

/** The page viewport of a UI case. */
export function uiCaseViewport(ui: VisualCaseUi): { width: number; height: number } {
  return { ...(ui.viewport ?? DEFAULT_UI_VIEWPORT) };
}
