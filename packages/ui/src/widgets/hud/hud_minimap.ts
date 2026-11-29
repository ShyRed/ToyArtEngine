/**
 * `hudMinimap` (UI-05, M05 contract §12.3): an empty, square, themed container
 * (`.toy-minimap.toy-panel`, `sizePx` wide and high) whose content belongs to the Game.
 *
 * @module
 */

import type { UiRuntime } from "../../ui_runtime.ts";
import { type HudWidget, type HudWidgetOptions, widgetElement } from "./hud_widget.ts";

/** Default side length (CSS px, TUNED). */
const DEFAULT_SIZE_PX = 128;

/** A square minimap container (`sizePx`, default 128). It binds nothing, so `dispose` is a no-op. */
export function hudMinimap(
  ui: UiRuntime,
  options?: HudWidgetOptions & { readonly sizePx?: number },
): HudWidget {
  const element = widgetElement(ui, "hudMinimap", "div", "toy-minimap toy-panel");
  const requested = options?.sizePx ?? DEFAULT_SIZE_PX;
  const size = `${Number.isFinite(requested) && requested > 0 ? requested : DEFAULT_SIZE_PX}px`;
  element.style.setProperty("width", size);
  element.style.setProperty("height", size);
  return { element, dispose() {} };
}
