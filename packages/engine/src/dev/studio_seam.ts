/**
 * What the engine's tool panels and the Tool Dock take from `@toyart/ui`'s Studio Theme and icon
 * sprite (M22 §5.3, §6): `studioThemeCss()` (Studio primitives, the tokens and the shared `tae-`
 * component classes) and `iconHref(name)` (a `<use href>` into `toy-icons.svg`).
 *
 * Both are read as optional members of the `@toyart/ui` namespace, so the dev tools keep working
 * (unstyled, without icons) in a build whose `@toyart/ui` predates them. Static member access
 * keeps the namespace import tree-shakable.
 *
 * Internal module (dev and automation builds: only the lazy dev panels import it).
 *
 * @module
 */

import * as toyUi from "@toyart/ui";

/** The optional `@toyart/ui` members this module reads. */
interface StudioExports {
  readonly studioThemeCss?: () => string;
  readonly iconHref?: (name: never) => string;
}

/** `studioThemeCss()` of `@toyart/ui`, or "" without it. */
export function studioCss(): string {
  // Static member access on the namespace (never the namespace as a value) stays tree-shakable.
  return (toyUi as unknown as StudioExports).studioThemeCss?.() ?? "";
}

/** The sprite reference of icon `name`, or null without the sprite. */
export function iconHrefOf(name: string): string | null {
  return (toyUi as unknown as StudioExports).iconHref?.(name as never) ?? null;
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
