/**
 * Per-area CSS modules (M22 contract §2.3): each widget area (`hud`, `dialogue`, `toasts`) has its
 * own style sheet, mounted once per Overlay root by the first widget of that area as
 * `<style data-toyart-css="<area>">`, so a Game pays only for the areas it uses and no two streams
 * share a CSS file. A widget built before the Overlay is attached mounts its sheet in the first
 * flush after the attach.
 *
 * @module
 */

import type { UiRuntime } from "../ui_runtime.ts";

/** Areas whose sheet is waiting for the Overlay, per runtime. */
const waiting = new WeakMap<UiRuntime, Set<string>>();

/** The Overlay root, or null before the attach. */
function overlayRoot(ui: UiRuntime) {
  return ui.layer("hud")?.parentElement ?? null;
}

/** True when the area's sheet is on the attached Overlay root. */
export function hasAreaCss(ui: UiRuntime, area: string): boolean {
  return overlayRoot(ui)?.querySelector(`style[data-toyart-css="${area}"]`) != null;
}

/** Adds the sheet now, or once the Overlay is attached; never twice. */
export function mountAreaCss(ui: UiRuntime, area: string, css: string): void {
  const document = ui.document;
  if (document === null) return;
  const root = overlayRoot(ui);
  if (root === null) {
    let areas = waiting.get(ui);
    if (areas === undefined) waiting.set(ui, areas = new Set());
    if (areas.has(area)) return;
    areas.add(area);
    const retry = () => {
      if (overlayRoot(ui) === null) {
        ui.schedule.write(retry);
        return;
      }
      areas.delete(area);
      mountAreaCss(ui, area, css);
    };
    ui.schedule.write(retry);
    return;
  }
  if (hasAreaCss(ui, area)) return;
  const style = document.createElement("style");
  style.setAttribute("data-toyart-css", area);
  style.textContent = css;
  root.append(style);
}
