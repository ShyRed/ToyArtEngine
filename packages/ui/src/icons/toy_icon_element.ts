/**
 * `<toy-icon name="play">` (UI-21, M22 contract §5.3, ADR 0139): an inline
 * `<svg aria-hidden="true" focusable="false"><use href="…#toy-icon-play"></use></svg>`, 1em square
 * in `currentColor` (the sizing is in `BASE_CSS` and the Studio CSS). With `label="…"` the element
 * becomes `role="img"` with that `aria-label`; without one it is hidden from assistive technology.
 * An unknown name renders nothing and logs TAE2027 once per name: the name check
 * (`icon_check.ts`) loads through `import()` with the first icon, so the element first renders the
 * `<use>` of any name and clears it once the check finds the name unknown (an unknown symbol draws
 * nothing in the meantime either).
 *
 * - {@link defineToyIcon} defines the element once per window (the Overlay mount calls it). The
 *   element class is created inside the call, so importing `@toyart/ui` never touches
 *   `HTMLElement`, and it does nothing where there is no `HTMLElement` (headless).
 * - {@link toyIcon} is the DOM writers' helper: it creates the element and renders it at once,
 *   so the markup is there before (and without) the custom element definition.
 *
 * @module
 */

import type { UiDocument, UiElement } from "../dom/ui_dom.ts";
import type { IconName } from "./icon_names.g.ts";
import { iconHref } from "./icon_sprite.ts";

const SVG_NS = "http://www.w3.org/2000/svg";

/**
 * The shape of every icon name (lowercase kebab-case). A `name` attribute of another shape cannot
 * be a sprite symbol, so it renders nothing and never reaches the `<use href>`.
 */
const ICON_NAME_SHAPE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** The element's tag name. */
export const TOY_ICON_TAG = "toy-icon";

/**
 * Renders `<toy-icon>` content into `element`: the `<svg><use></svg>` of `name` and the
 * accessibility attributes for `label`; an empty or missing name, or one that is not lowercase
 * kebab-case, leaves the element empty. Whether `name` is in the sprite is checked by
 * {@link checkToyIcon}.
 */
export function renderToyIcon(
  element: UiElement,
  document: UiDocument,
  name: string | null,
  label: string | null,
): void {
  if (label !== null && label !== "") {
    element.setAttribute("role", "img");
    element.setAttribute("aria-label", label);
    element.removeAttribute("aria-hidden");
  } else {
    element.removeAttribute("role");
    element.removeAttribute("aria-label");
    element.setAttribute("aria-hidden", "true");
  }
  if (name === null || !ICON_NAME_SHAPE.test(name)) {
    element.replaceChildren();
    return;
  }
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  const use = document.createElementNS(SVG_NS, "use");
  use.setAttribute("href", iconHref(name as IconName)); // checked later by checkToyIcon
  svg.append(use);
  element.replaceChildren(svg);
}

/**
 * Loads the name check and, when `name` is not an icon of the sprite, empties `element` (if it
 * still shows `name`) and logs TAE2027 once per name. Resolves to whether the name is known.
 */
export async function checkToyIcon(element: UiElement, name: string): Promise<boolean> {
  const { isIconName, reportUnknownIcon } = await import("./icon_check.ts");
  if (isIconName(name)) return true;
  if (element.getAttribute("name") === name) element.replaceChildren();
  reportUnknownIcon(name);
  return false;
}

/** {@link checkToyIcon} without waiting (a failed load of the check only skips the warning). */
function checkLater(element: UiElement, name: string | null): void {
  if (name === null || name === "") return;
  checkToyIcon(element, name).catch(() => {});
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
  renderToyIcon(element, document, name, options?.label ?? null);
  checkLater(element, name);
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
      const element = this as unknown as UiElement;
      renderToyIcon(
        element,
        this.ownerDocument as unknown as UiDocument,
        name,
        this.getAttribute("label"),
      );
      checkLater(element, name);
    }
  }
  registry.define(TOY_ICON_TAG, ToyIconElement);
}
