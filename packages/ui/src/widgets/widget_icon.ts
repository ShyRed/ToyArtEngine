/**
 * The icon element of the HUD, dialogue and toast widgets (M22 contract §5.3, §14, §15.3): a
 * decorative `<toy-icon name="…">` created through `ui.document`. The custom element (defined by
 * the Overlay mount) draws the sprite symbol; before it is defined, or in a headless test, the
 * element is an empty placeholder of the same size.
 *
 * @module
 */

import type { UiDocument, UiElement } from "../dom/ui_dom.ts";
import type { IconName } from "../icons/icon_names.g.ts";

/** A decorative `<toy-icon name class aria-hidden="true">`. */
export function widgetIcon(document: UiDocument, name: IconName, className: string): UiElement {
  const icon = document.createElement("toy-icon");
  icon.setAttribute("name", name);
  icon.setAttribute("class", className);
  icon.setAttribute("aria-hidden", "true");
  return icon;
}
