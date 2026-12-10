/**
 * What the engine's tool panels and the Tool Dock take from the Studio Theme (`@toyart/ui/studio`)
 * and the icon sprite of `@toyart/ui` (M22 §5.3, §6): `studioThemeCss()` (Studio primitives, the
 * tokens and the shared `tae-` component classes) and `iconHref(name)` (a `<use href>` into
 * `toy-icons.svg`).
 *
 * Internal module (dev and automation builds: only the lazy dev panels import it).
 *
 * @module
 */

import { ICON_NAMES, iconHref, type IconName } from "@toyart/ui";
import { studioThemeCss } from "@toyart/ui/studio";

/** `studioThemeCss()` of `@toyart/ui/studio`. */
export function studioCss(): string {
  return studioThemeCss();
}

/** The sprite reference of icon `name`, or null when the sprite has no such icon. */
export function iconHrefOf(name: string): string | null {
  return (ICON_NAMES as readonly string[]).includes(name) ? iconHref(name as IconName) : null;
}

/** The SVG namespace. */
const SVG = "http://www.w3.org/2000/svg";

/** What {@link createIcon} needs from a document. */
export interface IconDocument {
  createElementNS(namespace: string, name: string): Element;
}

/**
 * A decorative sprite icon (`<svg class="tae-icon" aria-hidden="true"><use href>`); the control
 * that holds it carries the accessible name.
 */
export function createIcon(document: IconDocument, name: string): Element {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("class", "tae-icon");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("data-icon", name);
  const href = iconHrefOf(name);
  if (href !== null) {
    const use = document.createElementNS(SVG, "use");
    use.setAttribute("href", href);
    svg.append(use);
  }
  return svg;
}
