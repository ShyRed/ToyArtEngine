/**
 * `<toy-icon name="play">` (UI-21, M22 contract §5.3, ADR 0139): an inline
 * `<svg aria-hidden="true" focusable="false"><use href="…#toy-icon-play"></use></svg>`, 1em square
 * in `currentColor` (the sizing is in `BASE_CSS` and the Studio CSS). With `label="…"` the element
 * becomes `role="img"` with that `aria-label`; without one it is hidden from assistive technology.
 * An unknown name renders nothing and logs TAE2027 once per name.
 *
 * - {@link defineToyIcon} defines the element once per window (the Overlay mount calls it). The
 *   element class is created inside the call, so importing `@toyart/ui` never touches
 *   `HTMLElement`, and it does nothing where there is no `HTMLElement` (headless).
 * - {@link toyIcon} is the DOM writers' helper: it creates the element and renders it at once,
 *   so the markup is there before (and without) the custom element definition.
 *
 * @module
 */

import { getLogger } from "@toyart/core";
import type { UiDocument, UiElement } from "../dom/ui_dom.ts";
import { uiAssetErrors } from "../ui_asset_errors.ts";
import type { IconName } from "./icon_names.g.ts";
import { iconHref, isIconName, nearestIconName } from "./icon_sprite.ts";

const SVG_NS = "http://www.w3.org/2000/svg";

/** The element's tag name. */
export const TOY_ICON_TAG = "toy-icon";

/**
 * Renders `<toy-icon>` content into `element`: the `<svg><use></svg>` of `name` and the
 * accessibility attributes for `label`. Returns false (and leaves the element empty) when `name`
 * is not an icon of the sprite.
 */
export function renderToyIcon(
  element: UiElement,
  document: UiDocument,
  name: string | null,
  label: string | null,
): boolean {
  if (label !== null && label !== "") {
    element.setAttribute("role", "img");
    element.setAttribute("aria-label", label);
    element.removeAttribute("aria-hidden");
  } else {
    element.removeAttribute("role");
    element.removeAttribute("aria-label");
    element.setAttribute("aria-hidden", "true");
  }
  if (name === null || !isIconName(name)) {
    element.replaceChildren();
    return false;
  }
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  const use = document.createElementNS(SVG_NS, "use");
  use.setAttribute("href", iconHref(name));
  svg.append(use);
  element.replaceChildren(svg);
  return true;
}

/** Logs TAE2027 for an unknown icon name. */
function warnUnknownIcon(name: string): void {
  getLogger("ui").warn(uiAssetErrors.unknownIcon({ name, nearest: nearestIconName(name) }));
}

/**
 * Creates `<toy-icon name>` (with `label`, a labelled image) and renders it at once. Use it in
 * DOM-writer widgets; a Game's HTML can write `<toy-icon name="…">` directly.
 */
export function toyIcon(
  document: UiDocument,
  name: IconName,
  options?: { readonly label?: string },
): UiElement {
  const element = document.createElement(TOY_ICON_TAG);
  element.setAttribute("name", name);
  if (options?.label !== undefined) element.setAttribute("label", options.label);
  if (!renderToyIcon(element, document, name, options?.label ?? null)) warnUnknownIcon(name);
  return element;
}

/** The part of `window` {@link defineToyIcon} uses. */
export interface ToyIconWindow {
  readonly customElements: CustomElementRegistry;
  readonly HTMLElement?: typeof HTMLElement;
}

/** Defines <toy-icon> once per window (called by the Overlay mount). */
export function defineToyIcon(win?: ToyIconWindow | Window): void {
  const target = (win ?? (globalThis as unknown as Partial<ToyIconWindow>)) as Partial<
    ToyIconWindow
  >;
  const registry = target.customElements;
  const Base = target.HTMLElement ?? globalThis.HTMLElement;
  if (registry === undefined || Base === undefined) return;
  if (registry.get(TOY_ICON_TAG) !== undefined) return;
  /** Names already reported with TAE2027 in this window. */
  const reported = new Set<string>();
  class ToyIconElement extends Base {
    static observedAttributes = ["name", "label"];

    connectedCallback(): void {
      this.#render();
    }

    attributeChangedCallback(): void {
      if (this.isConnected) this.#render();
    }

    #render(): void {
      const name = this.getAttribute("name");
      const known = renderToyIcon(
        this as unknown as UiElement,
        this.ownerDocument as unknown as UiDocument,
        name,
        this.getAttribute("label"),
      );
      if (!known && name !== null && !reported.has(name)) {
        reported.add(name);
        warnUnknownIcon(name);
      }
    }
  }
  registry.define(TOY_ICON_TAG, ToyIconElement);
}
