/**
 * Per-area CSS modules (M22 contract §2.3): each widget area (`hud`, `dialogue`, `toasts`,
 * `loading`) has its own style sheet, mounted once per Overlay root by the first widget of that
 * area as `<style data-toyart-css="<area>">`, so a Game pays only for the areas it uses and no two
 * streams share a CSS file. A widget built before the Overlay is attached mounts its sheet in the
 * first flush after the attach.
 *
 * A lazy sheet ({@link mountLazyAreaCss}) is not eager JavaScript at all: its text loads through
 * `import()` with the first widget of the area, counted by the Work Queue `ui-modules` (a browser
 * Game waits for it before its first Frame). Until it arrives the same `<style>` holds the area's
 * pending rule, which hides the area's widgets instead of showing them unstyled.
 *
 * @module
 */

import { getLogger } from "@toyart/core";
import type { UiElement } from "../dom/ui_dom.ts";
import type { UiRuntime } from "../ui_runtime_types.ts";
import { moduleLoadsOf } from "../ui_modules.ts";

/** A sheet that loads on demand. */
export interface LazyAreaCss {
  /** The area name (`data-toyart-css`). */
  readonly area: string;
  /** Loads the sheet's text (a dynamic import). */
  load(): Promise<string>;
  /** Rules in force until the text is in: they hide the area's widgets. */
  readonly pendingCss: string;
}

/** One area's sheet of a runtime: its current text and its `<style>` once mounted. */
interface AreaSheet {
  css: string;
  element: UiElement | null;
  /** A mount is scheduled for after the Overlay attach. */
  waiting: boolean;
}

/** The sheets of each runtime, by area. */
const sheetsByRuntime = new WeakMap<UiRuntime, Map<string, AreaSheet>>();

/** The Overlay root, or null before the attach. */
function overlayRoot(ui: UiRuntime) {
  return ui.layer("hud")?.parentElement ?? null;
}

/** True when the area's sheet is on the attached Overlay root. */
export function hasAreaCss(ui: UiRuntime, area: string): boolean {
  return overlayRoot(ui)?.querySelector(`style[data-toyart-css="${area}"]`) != null;
}

/** The runtime's sheet record of `area` (created with `css` when new). */
function sheetOf(ui: UiRuntime, area: string, css: string): { sheet: AreaSheet; created: boolean } {
  let sheets = sheetsByRuntime.get(ui);
  if (sheets === undefined) sheetsByRuntime.set(ui, sheets = new Map());
  const existing = sheets.get(area);
  if (existing !== undefined) return { sheet: existing, created: false };
  const sheet: AreaSheet = { css, element: null, waiting: false };
  sheets.set(area, sheet);
  return { sheet, created: true };
}

/** Puts the sheet on the Overlay root now, or once it is attached; never twice per root. */
function place(ui: UiRuntime, area: string, sheet: AreaSheet): void {
  const document = ui.document;
  if (document === null) return;
  const root = overlayRoot(ui);
  if (root === null) {
    if (sheet.waiting) return;
    sheet.waiting = true;
    const retry = () => {
      if (overlayRoot(ui) === null) {
        ui.schedule.write(retry);
        return;
      }
      sheet.waiting = false;
      place(ui, area, sheet);
    };
    ui.schedule.write(retry);
    return;
  }
  if (sheet.element !== null && sheet.element.parentElement === root) return;
  if (hasAreaCss(ui, area)) return;
  const style = document.createElement("style");
  style.setAttribute("data-toyart-css", area);
  style.textContent = sheet.css;
  root.append(style);
  sheet.element = style;
}

/** Adds the sheet now, or once the Overlay is attached; never twice. */
export function mountAreaCss(ui: UiRuntime, area: string, css: string): void {
  if (ui.document === null) return;
  place(ui, area, sheetOf(ui, area, css).sheet);
}

/**
 * Mounts a lazy sheet: the pending rule at once, the text when its module is in (loaded once per
 * runtime and counted by `ui-modules`). A failed load logs a warning and drops the pending rule.
 */
export function mountLazyAreaCss(ui: UiRuntime, lazy: LazyAreaCss): void {
  if (ui.document === null) return;
  const { sheet, created } = sheetOf(ui, lazy.area, lazy.pendingCss);
  place(ui, lazy.area, sheet);
  if (!created) return;
  const applied = lazy.load().then((css) => setSheetText(sheet, css), (error) => {
    setSheetText(sheet, "");
    getLogger("ui").warn(`The ${lazy.area} style sheet could not load: ${String(error)}`);
  });
  moduleLoadsOf(ui)?.track(applied);
}

/** Replaces the sheet's text (mounted or not). */
function setSheetText(sheet: AreaSheet, css: string): void {
  sheet.css = css;
  if (sheet.element !== null) sheet.element.textContent = css;
}
