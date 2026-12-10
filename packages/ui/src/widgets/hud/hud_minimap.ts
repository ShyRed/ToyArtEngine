/**
 * `hudMinimap` (UI-05, M05 contract §12.3): an empty, square, themed container
 * (`.toy-minimap.toy-panel`, `sizePx` wide and high) whose content belongs to the Game.
 *
 * Since M22 (§14) it is a plate (`toy-hud__plate`); an `icon` shows as a badge in its top-left
 * corner (`.toy-minimap .toy-hud__icon`).
 *
 * @module
 */

import type { UiRuntime } from "../../ui_runtime.ts";
import { hudPlate, type HudWidget, type HudWidgetOptions, prependHudIcon } from "./hud_widget.ts";

/** Default side length (CSS px, TUNED). */
const DEFAULT_SIZE_PX = 128;

/** A square minimap container (`sizePx`, default 128). It binds nothing, so `dispose` is a no-op. */
export function hudMinimap(
  ui: UiRuntime,
  options?: HudWidgetOptions & { readonly sizePx?: number },
): HudWidget {
  const element = hudPlate(ui, "hudMinimap", "div", "toy-minimap toy-panel");
  prependHudIcon(ui, "hudMinimap", element, options?.icon);
  const requested = options?.sizePx ?? DEFAULT_SIZE_PX;
  const size = `${Number.isFinite(requested) && requested > 0 ? requested : DEFAULT_SIZE_PX}px`;
  element.style.setProperty("width", size);
  element.style.setProperty("height", size);
  return { element, dispose() {} };
}
